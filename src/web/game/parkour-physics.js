/**
 * Pure-logic parkour hazards: gaps (with optional high track), barriers, mud, collapse chase.
 *
 * Thresholds are multiples of the world speed at the rider's own baseline cadence
 * (CRUISE_WORLD_SPEED, see effort-model.js), so speedMult 1.0 means "your normal pace".
 * Every hazard is judged on world speed, which is already smoothed by EffortSpeed, so a
 * single late DA1605 packet cannot decide a pass or a fail.
 */

import { CRUISE_WORLD_SPEED, gradeSpeedFactor } from './effort-model.js';

/** Fails on the same hazard before the assist lets the rider through. */
export const TELEGRAPH_RANGE_M = 175;
export const ASSIST_AFTER_FAILS = 3;
/** Distance (m) the rewind puts the rider before the failed hazard. */
export const REWIND_RUNUP_M = 120;
/** In mud the rider keeps this share of their effort speed. */
export const MUD_CARRY_RATIO = 0.7;
/** Stuck when mud speed stays below this share of the hazard requirement. */
export const MUD_STUCK_RATIO = 0.62;
export const MUD_STUCK_SEC = 1.6;
/** A clearing jump lands this far past the far edge, whatever the launch speed. */
export const LANDING_MARGIN_M = 3;
/** High-route jump apex sits this far above the bridge deck: a hop onto it, not a fly-over. */
export const HIGH_APEX_CLEARANCE_M = 1.0;
/** Length of the slope that brings the high bridge back down to the road. */
export const HIGH_TRACK_DESCENT_M = 48;

/**
 * Height of the high-route bridge deck above the road at distance s. Physics and renderer
 * both use this, so the car always sits on the drawn deck. The end eases down to the road
 * (a ramp, not a ledge).
 */
export function highTrackDeckY(h, s) {
  const deck = h.highTrackY || 4.5;
  const end = h.highTrackEndM || h.endM + 140;
  if (s < h.endM || s > end) return 0;
  const descStart = Math.max(h.endM, end - HIGH_TRACK_DESCENT_M);
  if (s <= descStart) return deck;
  const t = (s - descStart) / (end - descStart);
  return deck * (1 - t * t * (3 - 2 * t));
}

/**
 * Kyle Pittman (GDC 2016) asymmetric jump parabola accounting for ramp launch height.
 * @param {number} launchY - Ramp top height above road deck (m)
 * @param {number} riseAboveRamp - Extra apex height gained after leaving ramp (m)
 * @param {number} timeToPeakSec - Rise time from ramp lip to apex (s)
 * @param {number} [fallGravityMult=1.8] - Rapid fall multiplier to remove floatiness
 */
export function computeJumpArc(riseAboveRamp, timeToPeakSec, fallGravityMult = 1.8, launchY = 0) {
  const dh = Math.max(0.5, riseAboveRamp);
  const th = Math.max(0.15, timeToPeakSec);
  const vy0 = (2 * dh) / th;
  const gUp = (2 * dh) / (th * th);
  const gDown = gUp * fallGravityMult;
  const apexY = launchY + dh;
  const timeToLand = Math.sqrt((2 * apexY) / gDown);
  const totalAirTime = th + timeToLand;
  return { vy0, gUp, gDown, apexY, launchY, timeToPeak: th, timeToLand, totalAirTime };
}

/**
 * Solve exact rise time `th` so total air time from `launchY` to `y=0` equals `targetAirTime`.
 */
export function solveJumpArcForAirTime(launchY, riseAboveRamp, targetAirTime, fallGravityMult = 1.8) {
  // Air time = th * (1 + sqrt((launchY + dh) / (dh * fallGravityMult)))
  const dh = Math.max(0.8, riseAboveRamp);
  const ratio = 1 + Math.sqrt((launchY + dh) / (dh * fallGravityMult));
  const th = Math.max(0.18, targetAirTime / ratio);
  return computeJumpArc(dh, th, fallGravityMult, launchY);
}

/**
 * Mud speed step. Drag that grows as speed falls is a trap: once slowed, no cadence can
 * recover and the rider fails regardless of effort. Here mud only pulls speed toward
 * MUD_CARRY_RATIO of the rider's current effort speed: entry momentum fades at `severity`
 * m/s^2, and pedalling harder always raises the mud speed again.
 */
export function stepMudSpeed(mudSpeed, effortSpeed, severity, dt) {
  const target = effortSpeed * MUD_CARRY_RATIO;
  if (mudSpeed > target) return Math.max(target, mudSpeed - severity * dt);
  return Math.min(target, mudSpeed + 6 * dt);
}

/**
 * Required world speed for a hazard.
 * - Slope: scaled by the same factor the effort model applies to speed, so a climb never
 *   turns the rider's own baseline into a fail.
 * - Anti-frustration: the requirement drops with each fail on this hazard; from
 *   ASSIST_AFTER_FAILS on it is 0, so a rider can never loop on one obstacle.
 */
export function calibrateRequiredSpeed(baseWorldSpeedMs, multiplier, consecutiveFails = 0, grade = 0) {
  if (consecutiveFails >= ASSIST_AFTER_FAILS) return 0;
  const ddaDiscount = Math.min(0.24, consecutiveFails * 0.08);
  return baseWorldSpeedMs * multiplier * gradeSpeedFactor(grade) * (1 - ddaDiscount);
}

export class ParkourEngine {
  constructor(hazards = [], { baseWorldSpeedMs = CRUISE_WORLD_SPEED } = {}) {
    this.baseWorldSpeedMs = baseWorldSpeedMs;
    /** Share of each obstacle's speed asked of a tired rider (fatigue-assist.js). */
    this.effortEase = 1;
    this.setHazards(hazards);
  }

  /** What obstacle demands are a multiple of. The high route is a reward and is never eased. */
  get easedBaseMs() {
    return this.baseWorldSpeedMs * this.effortEase;
  }

  setHazards(hazards) {
    this.hazards = hazards.map((h) => ({
      ...h,
      cleared: false,
      broken: false,
      failedCount: 0,
      collapseFrontM: h.startM - 22,
    }));
    this.resetMotionState();
  }

  resetMotionState() {
    this.airborne = false;
    this.yOffset = 0;
    this.vy = 0;
    this.activeJumpArc = null;
    this.activeGap = null;
    this.onHighTrack = false;
    this.highTrackEndM = 0;
    this.highGap = null;

    this.inMud = false;
    this.mudSpeed = 0;
    this.mudHazardId = null;
    this.mudStuckSec = 0;
    this.activeCollapse = null;

    this.state = 'running'; // 'running' | 'failing' | 'rewinding'
    this.failReason = null;
    this.stateTimer = 0;
    this.rewindFromM = 0;
    this.rewindToM = 0;
    this.failedHazard = null;

    this.hitStopSec = 0;
    this.slowMoSec = 0;
  }

  /**
   * Upcoming-obstacle telegraph, far enough ahead for the rider to ramp up through a sparse sensor.
   * @param {(aheadM: number) => number} [arrivalSpeed] speed the rider will have on reaching
   *   the hazard (timed boosts that end first do not count); defaults to the speed of now
   */
  getTelegraph(distanceM, worldSpeedMs, grade = 0, arrivalSpeed = null) {
    let nearest = null;
    let bestDist = Infinity;

    for (const h of this.hazards) {
      if (h.cleared || h.broken) continue;
      if (this.onHighTrack && h.lowerOnly) continue;

      const d = h.startM - distanceM;
      if (d > -5 && d < TELEGRAPH_RANGE_M && d < bestDist) {
        bestDist = d;
        nearest = h;
      }
    }

    if (!nearest) return null;

    const reqSpeed = calibrateRequiredSpeed(
      this.easedBaseMs,
      nearest.speedMult || 1.12,
      nearest.failedCount,
      grade
    );
    const highSpeed = nearest.highMult
      ? calibrateRequiredSpeed(this.baseWorldSpeedMs, nearest.highMult, 0, grade)
      : null;

    const v = arrivalSpeed ? arrivalSpeed(Math.max(0, bestDist)) : worldSpeedMs;
    if (!Number.isFinite(v)) throw new Error(`telegraph: arrival speed must be a number, got ${v}`);
    return {
      hazard: nearest,
      distAheadM: Math.max(0, bestDist),
      reqSpeedMs: reqSpeed,
      highSpeedMs: highSpeed,
      readyRatio: Math.min(1.4, v / Math.max(1, reqSpeed)),
      isReady: v >= reqSpeed,
      isHighReady: highSpeed !== null && v >= highSpeed,
    };
  }

  /** True when nothing else owns the car's height: running, on the road, not in the air. */
  get groundFree() {
    return this.state === 'running' && !this.airborne && !this.onHighTrack && !this.inMud;
  }

  /** Lift the car onto a ramp that is not a hazard (a kicker). Ignored unless groundFree. */
  setRampHeight(y) {
    if (this.groundFree) this.yOffset = Math.max(0, y);
  }

  /**
   * Leave a kicker lip on `arc` (computeJumpArc with launchY = lip height). No gap is under
   * it, so the airborne step lands the car back on the road and nothing can fail.
   */
  launchFree(arc, slowMoSec = 0) {
    if (!this.groundFree) return false;
    this.activeJumpArc = arc;
    this.activeGap = null;
    this.yOffset = arc.launchY;
    this.vy = arc.vy0;
    this.airborne = true;
    this.slowMoSec = Math.max(this.slowMoSec, slowMoSec);
    return true;
  }

  _triggerFail(reason, hazard, currentDistM) {
    this.state = 'failing';
    this.failReason = reason;
    this.stateTimer = 0;
    this.failedHazard = hazard;
    if (hazard) hazard.failedCount++;
    this.rewindFromM = currentDistM;
    this.rewindToM = Math.max(0, (hazard ? hazard.startM : currentDistM) - REWIND_RUNUP_M);
    this.inMud = false;
    this.mudHazardId = null;
    this.mudStuckSec = 0;
    this.activeCollapse = null;
    this.onHighTrack = false;
    this.highGap = null;
    this.highTrackEndM = 0;
  }

  step({ distanceM, worldSpeedMs, grade = 0, dt }) {
    const events = [];

    // 1. Hit-stop freeze frame (65ms)
    if (this.hitStopSec > 0) {
      this.hitStopSec = Math.max(0, this.hitStopSec - dt);
      return {
        distanceM, worldSpeedMs, yOffset: this.yOffset, airborne: this.airborne,
        onHighTrack: this.onHighTrack, inMud: this.inMud, activeCollapse: this.activeCollapse,
        state: this.state, failReason: this.failReason, hitStopped: true, timeScale: 0, events,
      };
    }

    const timeScale = this.slowMoSec > 0 ? 0.65 : 1.0;
    if (this.slowMoSec > 0) this.slowMoSec = Math.max(0, this.slowMoSec - dt);
    const effDt = dt * timeScale;

    // 2. Fail animation (0.65s) -> Instant Checkpoint Rewind (0.85s)
    if (this.state === 'failing') {
      this.stateTimer += dt;
      if (this.failReason === 'fell_in_gap' || this.failReason === 'caught_by_collapse') {
        this.vy -= 30 * dt;
        this.yOffset = Math.max(-18, this.yOffset + this.vy * dt);
      } else if (this.failReason === 'barrier_crash') {
        distanceM = Math.max(0, distanceM - 9 * dt);
      }
      if (this.stateTimer >= 0.65) {
        this.state = 'rewinding';
        this.stateTimer = 0;
        events.push({ type: 'rewind_start', toM: this.rewindToM });
      }
      return {
        distanceM, worldSpeedMs: 0, yOffset: this.yOffset, airborne: true,
        onHighTrack: false, inMud: false, activeCollapse: null,
        state: this.state, failReason: this.failReason, hitStopped: false, timeScale: 1, events,
      };
    }

    if (this.state === 'rewinding') {
      this.stateTimer += dt;
      const t = Math.min(1, this.stateTimer / 0.85);
      const ease = t * t * (3 - 2 * t);
      const nextDist = this.rewindFromM + (this.rewindToM - this.rewindFromM) * ease;
      this.yOffset = this.yOffset * (1 - ease);
      if (t >= 1) {
        this.state = 'running';
        this.failReason = null;
        this.airborne = false;
        this.yOffset = 0;
        this.vy = 0;
        this.activeGap = null;
        if (this.failedHazard) {
          this.failedHazard.cleared = false;
          this.failedHazard.broken = false;
          this.failedHazard.collapseFrontM = this.failedHazard.startM - 22;
        }
        events.push({ type: 'rewind_done', distanceM: this.rewindToM });
        return {
          distanceM: this.rewindToM, worldSpeedMs: this.baseWorldSpeedMs * 0.78,
          yOffset: 0, airborne: false, onHighTrack: false, inMud: false, activeCollapse: null,
          state: 'running', failReason: null, hitStopped: false, timeScale: 1, events,
        };
      }
      return {
        distanceM: nextDist, worldSpeedMs: 0, yOffset: this.yOffset, airborne: false,
        onHighTrack: false, inMud: false, activeCollapse: null,
        state: 'rewinding', failReason: this.failReason, hitStopped: false, timeScale: 1, events,
      };
    }

    // 3. Ride the high bridge deck (including its descent ramp) back onto the road
    if (this.onHighTrack && !this.airborne && this.highGap) {
      if (distanceM >= this.highTrackEndM) {
        // Lower-road hazards under the bridge were skipped, not beaten: close them without
        // a clear event, so they give no points, toast or buzz.
        for (const lh of this.hazards) {
          if (lh.lowerOnly && lh.startM >= this.highGap.endM && lh.endM <= this.highTrackEndM) lh.cleared = true;
        }
        this.onHighTrack = false;
        this.highGap = null;
        this.yOffset = 0;
        events.push({ type: 'high_track_exit' });
      } else {
        this.yOffset = highTrackDeckY(this.highGap, Math.max(distanceM, this.highGap.endM));
      }
    }

    // 4. Airborne Integration
    if (this.airborne) {
      const arc = this.activeJumpArc || computeJumpArc(3.5, 0.5, 1.8, 2.0);
      const g = this.vy >= 0 ? arc.gUp : arc.gDown;
      this.vy -= g * effDt;
      this.yOffset += this.vy * effDt;

      if (this.activeGap) {
        const gap = this.activeGap;
        const deckY = gap.hasHighTrack && this.onHighTrack ? gap.highTrackY || 4.5 : 0;

        // Fell below road deck before reaching opposite cliff edge -> FALL FAIL!
        if (this.yOffset <= -0.35 && distanceM < gap.endM - 1.5) {
          this._triggerFail('fell_in_gap', gap, distanceM);
          events.push({ type: 'fail', reason: 'fell_in_gap', hazard: gap });
          return {
            distanceM, worldSpeedMs: 0, yOffset: this.yOffset, airborne: true,
            onHighTrack: false, inMud: false, activeCollapse: null,
            state: this.state, failReason: this.failReason, hitStopped: false, timeScale: 1, events,
          };
        }

        // Clean landing on High-Track or Main Road
        // The car must still be near deck height: one that has dropped well below it falls on
        // and is judged by the fall check instead of being pulled back up.
        const canSnapHigh = this.onHighTrack && distanceM >= gap.endM - 1.0 && this.vy <= 0 &&
          this.yOffset <= deckY + 0.7 && this.yOffset >= deckY - 0.5;
        const canSnapMain = !this.onHighTrack && distanceM >= gap.endM - 1.5 && this.yOffset <= 0;
        if (canSnapHigh || canSnapMain) {
          this.yOffset = deckY;
          this.vy = 0;
          this.airborne = false;
          gap.cleared = true;
          this.activeGap = null;
          worldSpeedMs += 3.2;
          events.push({
            type: this.onHighTrack ? 'gap_high_clear' : 'gap_clear',
            hazard: gap,
          });
        }
      } else if (this.yOffset <= 0) {
        this.yOffset = 0;
        this.vy = 0;
        this.airborne = false;
      }
    }

    // 5. Evaluate Active Ground Hazards
    this.inMud = false;
    this.activeCollapse = null;

    for (const h of this.hazards) {
      if (h.cleared || h.broken) continue;
      if (this.onHighTrack && h.lowerOnly) continue;

      if (h.type === 'gap' && !this.airborne) {
        const rampLen = h.rampLengthM || 18;
        const rampH = h.rampHeightM || 2.5;
        const rampStart = h.startM - rampLen;
        if (distanceM >= rampStart && distanceM < h.startM) {
          const frac = (distanceM - rampStart) / rampLen;
          this.yOffset = frac * rampH;
        } else if (distanceM >= h.startM && distanceM < h.endM) {
          const gapW = h.endM - h.startM;
          const reqSpeed = calibrateRequiredSpeed(this.easedBaseMs, h.speedMult || 1.12, h.failedCount, grade);
          // The high route is a reward for effort: fail easing and the assist never apply.
          const highSpeed = h.highMult
            ? calibrateRequiredSpeed(this.baseWorldSpeedMs, h.highMult, 0, grade)
            : Infinity;

          const willClear = worldSpeedMs >= reqSpeed;
          const goHigh = willClear && h.hasHighTrack && worldSpeedMs >= highSpeed;
          // Air time from the ACTUAL launch speed, so a clearing car lands just past the far
          // edge. Timing it from the required speed made fast riders sail far past the edge
          // and hover above the high deck. A car below the requirement keeps the required
          // timing, so it comes down short of the far edge.
          const targetAirTime = willClear
            ? (gapW + LANDING_MARGIN_M) / Math.max(8, worldSpeedMs)
            : gapW / Math.max(8, reqSpeed);
          if (goHigh) {
            // Land on the deck: solve the arc relative to deck height.
            const deck = h.highTrackY || 4.5;
            this.activeJumpArc = solveJumpArcForAirTime(
              rampH - deck, deck - rampH + HIGH_APEX_CLEARANCE_M, targetAirTime, 1.8
            );
            this.onHighTrack = true;
            this.highGap = h;
            this.highTrackEndM = h.highTrackEndM || h.endM + 140;
          } else {
            this.onHighTrack = false;
            this.highGap = null;
            this.activeJumpArc = solveJumpArcForAirTime(rampH, 3.2, targetAirTime, 1.8);
          }
          this.yOffset = rampH;
          this.vy = this.activeJumpArc.vy0;
          this.airborne = true;
          this.activeGap = h;
          if (willClear) this.slowMoSec = 0.28;
          events.push({ type: 'jump_launch', hazard: h, willClear, high: goHigh });
        }
      }

      if (h.type === 'barrier' && !this.airborne) {
        if (Math.abs(distanceM - h.startM) < 3.4) {
          const reqSpeed = calibrateRequiredSpeed(this.easedBaseMs, h.speedMult || 1.08, h.failedCount, grade);
          if (worldSpeedMs >= reqSpeed) {
            h.broken = true;
            h.cleared = true;
            this.hitStopSec = 0.065;
            worldSpeedMs += 2.8;
            events.push({ type: 'barrier_smash', hazard: h });
          } else {
            this._triggerFail('barrier_crash', h, distanceM);
            events.push({ type: 'fail', reason: 'barrier_crash', hazard: h });
            return {
              distanceM, worldSpeedMs: 0, yOffset: this.yOffset, airborne: false,
              onHighTrack: false, inMud: false, activeCollapse: null,
              state: this.state, failReason: this.failReason, hitStopped: false, timeScale: 1, events,
            };
          }
        }
      }

      if (h.type === 'mud' && !this.airborne) {
        if (distanceM >= h.startM && distanceM <= h.endM) {
          if (this.mudHazardId !== h.id) {
            this.mudHazardId = h.id; // first frame in this pit: keep entry momentum
            this.mudSpeed = worldSpeedMs;
          }
          this.inMud = true;
          this.mudSpeed = stepMudSpeed(this.mudSpeed, worldSpeedMs, h.severity || 3.4, effDt);
          worldSpeedMs = Math.max(0.4, this.mudSpeed);
          const reqSpeed = calibrateRequiredSpeed(this.easedBaseMs, h.speedMult || 1.0, h.failedCount, grade);
          if (worldSpeedMs < reqSpeed * MUD_STUCK_RATIO) {
            this.mudStuckSec += effDt;
            if (this.mudStuckSec >= MUD_STUCK_SEC) {
              this._triggerFail('stuck_in_mud', h, distanceM);
              events.push({ type: 'fail', reason: 'stuck_in_mud', hazard: h });
              return {
                distanceM, worldSpeedMs: 0, yOffset: 0, airborne: false,
                onHighTrack: false, inMud: true, activeCollapse: null,
                state: this.state, failReason: this.failReason, hitStopped: false, timeScale: 1, events,
              };
            }
          } else {
            this.mudStuckSec = Math.max(0, this.mudStuckSec - effDt * 2);
          }
        } else if (distanceM > h.endM) {
          h.cleared = true;
          events.push({ type: 'mud_clear', hazard: h });
        }
      }

      if (h.type === 'collapse') {
        if (distanceM >= h.startM && distanceM <= h.endM) {
          this.activeCollapse = h;
          const chaseSpeed =
            calibrateRequiredSpeed(this.easedBaseMs, h.speedMult || 1.14, h.failedCount, grade) * 0.94;
          h.collapseFrontM += chaseSpeed * effDt;
          if (h.collapseFrontM >= distanceM - 1.0) {
            this._triggerFail('caught_by_collapse', h, distanceM);
            events.push({ type: 'fail', reason: 'caught_by_collapse', hazard: h });
            return {
              distanceM, worldSpeedMs: 0, yOffset: 0, airborne: true,
              onHighTrack: false, inMud: false, activeCollapse: null,
              state: this.state, failReason: this.failReason, hitStopped: false, timeScale: 1, events,
            };
          }
        } else if (distanceM > h.endM) {
          h.cleared = true;
          events.push({ type: 'collapse_escape', hazard: h });
        }
      }
    }

    return {
      distanceM,
      worldSpeedMs,
      yOffset: this.yOffset,
      airborne: this.airborne,
      onHighTrack: this.onHighTrack,
      inMud: this.inMud,
      activeCollapse: this.activeCollapse,
      state: this.state,
      failReason: null,
      hitStopped: false,
      timeScale,
      events,
    };
  }
}
