/**
 * Session warm-up that also measures the rider's baseline cadence.
 *
 * Every goal in the game (target band, pickups, chases, sprints, obstacle speeds) is a multiple
 * of the baseline. A stored baseline that does not match the rider makes the whole session too
 * hard or too easy, and a slow per-session update leaves it wrong for many sessions. So each
 * session starts with an easy ride at the rider's own comfortable pace, and the baseline for
 * that session is the median cadence of its second part.
 *
 * Time only counts while the rider pedals, so a stop does not eat the warm-up. Samples are
 * taken once per second, matching the sensor's notification rate, so a long stretch of frames
 * between two packets cannot outweigh the rest.
 */
export const WARMUP_SEC = 90;
/** The first part is for getting going; its cadence is not sampled. */
export const WARMUP_SETTLE_SEC = 30;
export const WARMUP_MIN_SAMPLES = 30;
export const WARMUP_PEDAL_RPM = 25;
/** Riders with fewer rides than this have no trustworthy stored baseline yet. */
export const NEW_RIDER_RIDES = 3;
export const BASE_LIMITS = Object.freeze([45, 115]);
/** A returning rider's session baseline stays within this fraction of the stored one. */
export const RETURNING_SWING = 0.15;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export class WarmupCalibration {
  constructor({ durationSec = WARMUP_SEC, settleSec = WARMUP_SETTLE_SEC } = {}) {
    this.durationSec = durationSec;
    this.settleSec = settleSec;
    this.pedalSec = 0;
    this.samples = [];
    this._sinceSample = 0;
  }

  get done() {
    return this.pedalSec >= this.durationSec;
  }

  /** @returns {{pedaling:boolean, progress:number, remainingSec:number, done:boolean}} */
  step({ rpm, dt }) {
    if (!Number.isFinite(rpm) || !Number.isFinite(dt)) {
      throw new Error(`WarmupCalibration.step: non-finite input rpm=${rpm} dt=${dt}`);
    }
    const pedaling = rpm >= WARMUP_PEDAL_RPM;
    if (pedaling && !this.done) {
      this.pedalSec += dt;
      if (this.pedalSec > this.settleSec) {
        this._sinceSample += dt;
        if (this._sinceSample >= 1) {
          this._sinceSample -= 1;
          this.samples.push(rpm);
        }
      }
    }
    return {
      pedaling,
      progress: Math.min(1, this.pedalSec / this.durationSec),
      remainingSec: Math.max(0, this.durationSec - this.pedalSec),
      done: this.done,
    };
  }

  /**
   * Session baseline from the warm-up.
   * @returns {{base:number, measured:number|null, reason:'calibrated'|'limited'|'insufficient'}}
   */
  result({ storedBase, totalRides = 0 }) {
    if (this.samples.length < WARMUP_MIN_SAMPLES) return { base: storedBase, measured: null, reason: 'insufficient' };
    const measured = median(this.samples);
    const [lo, hi] =
      totalRides < NEW_RIDER_RIDES
        ? BASE_LIMITS
        : [
            Math.max(BASE_LIMITS[0], storedBase * (1 - RETURNING_SWING)),
            Math.min(BASE_LIMITS[1], storedBase * (1 + RETURNING_SWING)),
          ];
    const base = Math.round(clamp(measured, lo, hi) * 10) / 10;
    return { base, measured, reason: base === Math.round(measured * 10) / 10 ? 'calibrated' : 'limited' };
  }
}
