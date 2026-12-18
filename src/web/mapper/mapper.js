/**
 * Signal-to-Gameplay Mapper (Roadmap v3 D14, D15, D17).
 * Pure JS, zero DOM dependencies.
 *
 * Converts stabilized cadence (rpmCtrl, rpmHud, steadiness) into:
 *  - u: normalized effort relative to persisted EWMA RPM_base (+ silent daily offset)
 *  - altitudeY (0..1): 60Hz SmoothDamp flight height via Precision Plateau curve
 *  - zone: Schmitt-trigger hysteresis state (IDLE / LOW / SWEET / OVERDRIVE)
 *  - coyote: 1.5s grace window against unfair combo drops
 *  - visualSpeed: pure-cadence virtual momentum physics with slope coupling
 */

import { smoothDamp } from '../signal/pipeline.js';

export const ZONES = Object.freeze({
  IDLE: 'IDLE',
  LOW: 'LOW',
  SWEET: 'SWEET',
  OVERDRIVE: 'OVERDRIVE',
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Normalize RPM against personal RPM_base with deadzone rescaling.
 */
export function normalizeRpm(rpm, rpmBase, rpmDead = 15) {
  const denom = Math.max(10, rpmBase - rpmDead);
  return Math.max(0, rpm - rpmDead) / denom;
}

/**
 * Logarithmic knee protection soft cap above uSoftCap (default 1.38).
 */
function applySoftCap(u, uSoftCap = 1.38, maxOut = 1.52) {
  if (u <= uSoftCap) return u;
  const excess = u - uSoftCap;
  return uSoftCap + (maxOut - uSoftCap) * Math.tanh(excess / 0.35);
}

/**
 * Curve B: Precision Plateau (default for 2.5D Slipstream altitude control).
 * Widens the 0.85..1.12 sweet spot (lower slope) so steady riding feels rock-solid,
 * while keeping crisp takeoff and knee-safe soft cap at high cadence.
 * Output mapped cleanly to altitude [0..1].
 */
export function precisionPlateauCurve(u) {
  const uc = applySoftCap(Math.max(0, u), 1.38, 1.52);
  let y;
  if (uc <= 0.5) {
    // Fast ease-out launch from ground
    y = 0.28 * Math.pow(uc / 0.5, 0.72);
  } else if (uc <= 0.85) {
    // Smooth climb into sweet spot
    const t = (uc - 0.5) / 0.35;
    y = 0.28 + 0.17 * t;
  } else if (uc <= 1.12) {
    // Precision plateau: gentler slope inside sweet spot [0.45 .. 0.59]
    const t = (uc - 0.85) / 0.27;
    y = 0.45 + 0.14 * t;
  } else {
    // Climb into Overdrive Jetstream [0.59 .. 1.0]
    const t = clamp((uc - 1.12) / 0.4, 0, 1);
    y = 0.59 + 0.41 * Math.pow(t, 0.9);
  }
  return clamp(y, 0, 1);
}

/**
 * Curve A: Arcade S-Curve + Soft Cap.
 */
export function arcadeSCurve(u) {
  const uc = applySoftCap(Math.max(0, u), 1.35, 1.5);
  if (uc <= 0.5) {
    return clamp(0.38 * Math.pow(uc / 0.5, 0.7), 0, 1);
  }
  if (uc <= 1.15) {
    return clamp(0.38 + ((uc - 0.5) / 0.65) * 0.4, 0, 1);
  }
  const t = clamp((uc - 1.15) / 0.35, 0, 1);
  return clamp(0.78 + 0.22 * t, 0, 1);
}

/**
 * Update persisted rolling EWMA baseline after a completed ride.
 * @param {number} oldBase
 * @param {number} sessionCruiseMedian
 * @param {number} [alpha=0.15]
 */
export function updateEwmaBaseline(oldBase, sessionCruiseMedian, alpha = 0.15) {
  if (!Number.isFinite(sessionCruiseMedian) || sessionCruiseMedian < 35 || sessionCruiseMedian > 130) {
    return oldBase;
  }
  return oldBase * (1 - alpha) + sessionCruiseMedian * alpha;
}

export class GameplayMapper {
  /**
   * @param {{
   *   rpmBase?: number,
   *   rpmDead?: number,
   *   curvePreset?: 'precision'|'arcade',
   *   coyoteWindowSec?: number,
   *   altitudeSmoothUp?: number,
   *   altitudeSmoothDown?: number
   * }} [opts]
   */
  constructor({
    rpmBase = 72,
    rpmDead = 15,
    curvePreset = 'precision',
    coyoteWindowSec = 1.5,
    altitudeSmoothUp = 0.2,
    altitudeSmoothDown = 0.42,
  } = {}) {
    this.rpmBaseSaved = rpmBase;
    this.dailyOffsetRatio = 0; // clamped [-0.08, +0.08]
    this.rpmDead = rpmDead;
    this.curvePreset = curvePreset;
    this.coyoteWindowSec = coyoteWindowSec;
    this.altitudeSmoothUp = altitudeSmoothUp;
    this.altitudeSmoothDown = altitudeSmoothDown;
    this.reset();
  }

  get effectiveRpmBase() {
    return this.rpmBaseSaved * (1 + this.dailyOffsetRatio);
  }

  setDailyOffset(ratio) {
    this.dailyOffsetRatio = clamp(ratio, -0.08, 0.08);
  }

  reset() {
    this.u = 0;
    this.targetAltitudeY = 0;
    this.altitudeY = 0;
    this.altitudeVel = { v: 0 };
    this.zone = ZONES.IDLE;

    // Coyote grace state
    this.coyoteRemaining = 0;
    this.inTargetBandRaw = false;
    this.inTargetBandEffective = false;

    // Virtual momentum physics (Track D, Phase 1b pure cadence)
    // Equilibrium at u=1.0, slope=0 => v_base ≈ 1.0 (normalized world speed units)
    this.visualSpeed = 0;
  }

  _updateZoneHysteresis(rpm, u) {
    switch (this.zone) {
      case ZONES.IDLE:
        if (rpm >= 20) {
          this.zone = u >= 1.18 ? ZONES.OVERDRIVE : u >= 0.88 ? ZONES.SWEET : ZONES.LOW;
        }
        break;
      case ZONES.LOW:
        if (rpm < 12) this.zone = ZONES.IDLE;
        else if (u >= 1.18) this.zone = ZONES.OVERDRIVE;
        else if (u >= 0.88) this.zone = ZONES.SWEET;
        break;
      case ZONES.SWEET:
        if (rpm < 12) this.zone = ZONES.IDLE;
        else if (u >= 1.18) this.zone = ZONES.OVERDRIVE;
        else if (u < 0.82) this.zone = ZONES.LOW;
        break;
      case ZONES.OVERDRIVE:
        if (rpm < 12) this.zone = ZONES.IDLE;
        else if (u < 0.82) this.zone = ZONES.LOW;
        else if (u < 1.08) this.zone = ZONES.SWEET;
        break;
    }
    return this.zone;
  }

  /**
   * Step 60Hz mapper & virtual momentum physics.
   * @param {{
   *   rpmCtrl: number,
   *   dt: number,
   *   targetBand?: [number, number],
   *   slopeSin?: number
   * }} input
   */
  step({ rpmCtrl, dt, targetBand = [0.85, 1.12], slopeSin = 0 }) {
    const safeDt = clamp(dt, 1 / 240, 0.05);
    this.u = normalizeRpm(rpmCtrl, this.effectiveRpmBase, this.rpmDead);

    // 1. Response curve -> target altitude
    const curveFn =
      this.curvePreset === 'arcade' ? arcadeSCurve : precisionPlateauCurve;
    this.targetAltitudeY = curveFn(this.u);

    // Asymmetric attack/release SmoothDamp (fast climb, smooth glide)
    const smoothTime =
      this.targetAltitudeY >= this.altitudeY
        ? this.altitudeSmoothUp
        : this.altitudeSmoothDown;
    this.altitudeY = clamp(
      smoothDamp(this.altitudeY, this.targetAltitudeY, this.altitudeVel, smoothTime, safeDt),
      0,
      1
    );

    // 2. Schmitt-trigger hysteresis zone
    this._updateZoneHysteresis(rpmCtrl, this.u);

    // 3. Exergame Coyote Time (1.5s grace window)
    const [bandLo, bandHi] = targetBand;
    this.inTargetBandRaw = this.u >= bandLo && this.u <= bandHi;
    if (this.inTargetBandRaw) {
      this.coyoteRemaining = this.coyoteWindowSec;
      this.inTargetBandEffective = true;
    } else if (this.coyoteRemaining > 0) {
      this.coyoteRemaining = Math.max(0, this.coyoteRemaining - safeDt);
      this.inTargetBandEffective = this.coyoteRemaining > 0;
    } else {
      this.inTargetBandEffective = false;
    }

    // 4. Pure-cadence virtual momentum physics (Phase 1b Track D)
    // dv/dt = kp * u^1.4 - kd * v^2 - kg * sin(theta) - kr
    const kp = 0.95;
    const kd = 0.72;
    const kg = 1.6;
    const kr = 0.23;
    const uClamped = Math.min(this.u, 1.5);
    const drive = kp * Math.pow(uClamped, 1.4);
    const drag = kd * this.visualSpeed * this.visualSpeed;
    const rolling = this.visualSpeed > 0.01 ? kr : 0;
    const accel = drive - drag - kg * slopeSin - rolling;
    this.visualSpeed = clamp(this.visualSpeed + accel * safeDt, 0, 2.2);

    return {
      u: this.u,
      targetAltitudeY: this.targetAltitudeY,
      altitudeY: this.altitudeY,
      zone: this.zone,
      inTargetBandRaw: this.inTargetBandRaw,
      inTargetBandEffective: this.inTargetBandEffective,
      coyoteRemaining: this.coyoteRemaining,
      visualSpeed: this.visualSpeed,
    };
  }
}
