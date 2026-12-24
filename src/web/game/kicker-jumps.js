/**
 * Kicker ramps: small jumps on the free road between obstacles, so the ride has a parkour
 * beat every 10-odd seconds instead of plain cruising between rare obstacles.
 *
 * A kicker cannot be failed. It reads the rider's effort at the lip and turns it into air:
 * below the AIR effort a short hop, from AIR a real jump, from BIG a high jump with slow
 * motion and a boost. Only cadence decides the tier (D9: score from measured signals only):
 * the tier is judged on effort u = cadence / baseline over the run-up (RUNUP_TAU_SEC
 * average: one jittery packet on the fast control track must not decide it). Judging it on speed let
 * game state buy air (drafting, FEVER and boost multiply speed) and let speed carried from
 * the flat into a climb beat the climb's lower threshold.
 *
 * Kickers sit only on road that no obstacle, gate or start/finish uses, so a jump never
 * lands in an obstacle's run-up or hides a cadence-gate cue. Pure logic: no DOM or rendering.
 */
import { computeJumpArc } from './parkour-physics.js';
import { blockedIntervals, freeWindows } from './ride-events.js';

/** Candidate spacing; between two boost pads as many jumps are tried as fit at this spacing. */
export const KICKER_SPACING_M = 205;
export const KICKER_RAMP_M = 8;
export const KICKER_LIP_Y = 0.9;
/** Road kept free before a lip (ramp, plus a little to see it) and after it (the flight). */
const KICKER_LEAD_M = 15;
const KICKER_TAIL_M = 45;
/** Averaging time of the run-up effort (about 16 m of road at cruise). */
export const RUNUP_TAU_SEC = 0.8;
/** The next kicker's lip shows its tier from this far ahead. */
export const KICKER_SHOW_M = 140;

/**
 * Where the gold hoop of a kicker hangs: at the big jump's peak, which is the lip plus the
 * rise time at the rider's world speed. A fixed typical speed put the hoop past the peak on
 * slow stages, where the car was already falling under it.
 */
export function hoopLeadM(worldSpeedMs) {
  if (!Number.isFinite(worldSpeedMs)) throw new Error(`kicker: speed must be a number, got ${worldSpeedMs}`);
  return kickerArc('big').timeToPeak * Math.max(0, worldSpeedMs);
}

/** True when the move prevM -> curM (one lap, may wrap) passes point p. */
function crossed(prevM, curM, p) {
  return prevM <= curM ? prevM < p && p <= curM : prevM < p || p <= curM;
}

/** Effort u (cadence / baseline) each tier needs at the lip; rise above the lip; rise time. */
export const KICKER_TIERS = Object.freeze({
  hop: Object.freeze({ effort: 0, riseM: 0.45, riseSec: 0.2, slowMoSec: 0 }),
  air: Object.freeze({ effort: 0.9, riseM: 1.7, riseSec: 0.36, slowMoSec: 0 }),
  big: Object.freeze({ effort: 1.15, riseM: 3.2, riseSec: 0.5, slowMoSec: 0.22 }),
});

/** @param {number} effortU cadence / baseline cadence at the lip */
export function kickerTier(effortU) {
  if (!Number.isFinite(effortU)) throw new Error(`kicker: effort must be a number, got ${effortU}`);
  if (effortU >= KICKER_TIERS.big.effort) return 'big';
  if (effortU >= KICKER_TIERS.air.effort) return 'air';
  return 'hop';
}

export function kickerArc(tier) {
  const t = KICKER_TIERS[tier];
  if (!t) throw new Error(`kicker: unknown tier "${tier}"`);
  return computeJumpArc(t.riseM, t.riseSec, 1.8, KICKER_LIP_Y);
}

/**
 * Lip positions (m along one lap). Candidates sit spread between boost pads, so a pad
 * never lands on a ramp. Without pads the candidates are every KICKER_SPACING_M. A candidate is kept
 * only if its ramp and flight lie on road no obstacle, gate, recovery stretch or start/finish uses.
 * @param {{ hazards?: object[], gateDistances?: number[], recovery?: number[][], padDistances?: number[], lapLen: number }} p
 */
export function planKickers({ hazards = [], gateDistances = [], recovery = [], padDistances = [], lapLen }) {
  if (!(lapLen > 0)) throw new Error(`kicker plan: bad lap length ${lapLen}`);
  const pads = [...padDistances].sort((a, b) => a - b);
  const candidates = [];
  if (pads.length >= 2) {
    for (let i = 1; i < pads.length; i++) {
      const gap = pads[i] - pads[i - 1];
      const n = Math.max(1, Math.round(gap / KICKER_SPACING_M));
      for (let j = 0; j < n; j++) candidates.push(pads[i - 1] + (gap * (j + 0.5)) / n);
    }
    for (let s = pads[pads.length - 1] + KICKER_SPACING_M / 2; s < lapLen; s += KICKER_SPACING_M) candidates.push(s);
  } else {
    for (let s = KICKER_SPACING_M; s < lapLen; s += KICKER_SPACING_M) candidates.push(s);
  }
  const free = freeWindows(blockedIntervals({ hazards, gateDistances, recovery, lapLen, laps: 1 }), 0, lapLen);
  const lips = candidates.filter((s) => free.some(([a, b]) => s - KICKER_LEAD_M >= a && s + KICKER_TAIL_M <= b));
  return lips.map((s, i) => ({ id: `k${i}`, lipM: s }));
}

/** Height of the ramp surface at lap distance d, or 0 off every ramp. */
export function rampHeightAt(kickers, d) {
  for (const k of kickers) {
    const into = d - (k.lipM - KICKER_RAMP_M);
    if (into >= 0 && into < KICKER_RAMP_M) return (into / KICKER_RAMP_M) * KICKER_LIP_Y;
  }
  return 0;
}

/**
 * Runs the kickers for one ride. step() is called every frame with the lap distance before
 * and after the move; crossing a lip launches the car through parkour.launchFree, and the
 * landing reports the tier that was earned at the lip.
 */
export class KickerRun {
  constructor(kickers) {
    this.kickers = kickers;
    this.flight = null; // { kicker, tier, hoopM, hoopTaken } while airborne from a kicker
    this.speedMs = 0;
    this.onRamp = false;
    this.runupU = null; // run-up effort: u averaged over RUNUP_TAU_SEC
  }

  /** Feed this frame's effort; returns the run-up average the tier is judged on. */
  _trackRunup(effortU, dt) {
    if (!Number.isFinite(effortU)) throw new Error(`kicker: effort must be a number, got ${effortU}`);
    if (this.runupU === null) this.runupU = effortU;
    else this.runupU += (effortU - this.runupU) * (1 - Math.exp(-Math.max(0, dt) / RUNUP_TAU_SEC));
    return this.runupU;
  }

  /** Next lip ahead within KICKER_SHOW_M, with the tier the rider's effort earns right now. */
  ahead(lapDistM, lapLen) {
    let best = null;
    for (const k of this.kickers) {
      let d = k.lipM - lapDistM;
      if (d < 0) d += lapLen;
      if (d <= KICKER_SHOW_M && (!best || d < best.distAheadM)) best = { kicker: k, distAheadM: d };
    }
    if (!best) return null;
    const hoopM = (best.kicker.lipM + hoopLeadM(this.speedMs)) % lapLen;
    return { ...best, tier: kickerTier(this.runupU ?? 0), hoopM };
  }

  /**
   * @param {{ prevLapM: number, lapM: number, lapLen: number, effortU: number, dt: number,
   *   worldSpeedMs: number, parkour: object }} p world speed: distance per (slowed) game second
   * @returns {{ type: 'kicker_launch'|'kicker_land'|'kicker_hoop', tier: string, kicker: object }[]}
   */
  step({ prevLapM, lapM, lapLen, effortU, dt, worldSpeedMs, parkour }) {
    const events = [];
    const runupU = this._trackRunup(effortU, dt);
    if (!Number.isFinite(worldSpeedMs)) throw new Error(`kicker: speed must be a number, got ${worldSpeedMs}`);
    // A stop or a rewind (speed 0) must not pull the next hoop back onto the lip.
    if (parkour.state === 'running' && worldSpeedMs > 0) this.speedMs = worldSpeedMs;
    if (this.flight && !parkour.airborne) {
      // Landed, or the flight was cut short by a fail/rewind; only a real landing pays.
      if (parkour.state === 'running') events.push({ type: 'kicker_land', ...this.flight });
      this.flight = null;
    }
    if (parkour.state !== 'running') return events;

    // Only a kicker ramp (or leaving one) sets the height: elsewhere the parkour engine owns it
    // (gap ramps, bridge decks), and writing 0 there would flatten them.
    const rampY = rampHeightAt(this.kickers, lapM);
    if (rampY > 0 || this.onRamp) parkour.setRampHeight(rampY);
    this.onRamp = rampY > 0;
    const moved = lapM >= prevLapM ? lapM - prevLapM : lapM + lapLen - prevLapM;
    if (moved <= 0 || moved > 50) return events; // standing, or a rewind/teleport: no launch
    const f = this.flight;
    if (f && f.tier === 'big' && !f.hoopTaken && crossed(prevLapM, lapM, f.hoopM)) {
      f.hoopTaken = true;
      events.push({ type: 'kicker_hoop', tier: f.tier, kicker: f.kicker });
    }
    for (const k of this.kickers) {
      if (!crossed(prevLapM, lapM, k.lipM)) continue;
      const tier = kickerTier(runupU);
      if (parkour.launchFree(kickerArc(tier), KICKER_TIERS[tier].slowMoSec)) {
        // The hoop is fixed at takeoff: it hangs where this jump will peak.
        this.flight = { kicker: k, tier, hoopM: (k.lipM + hoopLeadM(worldSpeedMs)) % lapLen, hoopTaken: false };
        events.push({ type: 'kicker_launch', tier, kicker: k });
      }
    }
    return events;
  }
}
