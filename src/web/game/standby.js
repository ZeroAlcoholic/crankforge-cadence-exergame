/**
 * Standby: when nobody has pedalled or touched the screen for a while on a screen that is not
 * a ride (title, waiting to start, pause, summary), the game stops drawing, silences audio and
 * lets the phone turn its screen off. Pedalling or a tap brings it straight back.
 *
 * A ride itself never goes to standby: when the rider stops pedalling the ride auto-pauses
 * first, and the pause screen then counts toward standby like any other idle screen.
 */
export const STANDBY_AFTER_SEC = 120;
const RIDING_PHASES = new Set(['playing', 'warmup']);

export class Standby {
  constructor({ afterSec = STANDBY_AFTER_SEC } = {}) {
    if (!(afterSec > 0)) throw new Error(`Standby: afterSec must be > 0, got ${afterSec}`);
    this.afterMs = afterSec * 1000;
    this.active = false;
    this._lastActivityMs = null;
    this._lastPhase = null;
  }

  /** Someone pedalled or touched the screen. Returns 'wake' if that ended standby. */
  activity(nowMs) {
    this._lastActivityMs = nowMs;
    if (!this.active) return null;
    this.active = false;
    return 'wake';
  }

  /**
   * Call once per frame. Returns 'sleep' on the frame standby starts, 'wake' if the game moved
   * to another screen while in standby (a ride must never run behind the black screen).
   */
  check(nowMs, phase) {
    if (!Number.isFinite(nowMs)) throw new Error(`Standby: time must be a number, got ${nowMs}`);
    if (this.active) {
      if (phase === this._lastPhase) return null;
      this.active = false;
      this._lastPhase = phase;
      this._lastActivityMs = nowMs;
      return 'wake';
    }
    // A new screen (ride finished, paused, back to title) starts the wait afresh.
    if (phase !== this._lastPhase || this._lastActivityMs === null || RIDING_PHASES.has(phase)) {
      this._lastPhase = phase;
      this._lastActivityMs = nowMs;
      return null;
    }
    if (nowMs - this._lastActivityMs < this.afterMs) return null;
    this.active = true;
    return 'sleep';
  }
}
