/**
 * Ghost pace: the distance-over-time of a reference ride (the rider's own best, or the gold
 * medal pace), sampled on race time. Race time stops during auto-pause, so a ghost compares
 * riding against riding. Stored compactly: one distance per sample step, in decimetres.
 */
export const GHOST_STEP_SEC = 0.5;

export class GhostRecorder {
  constructor() {
    this.d = [0];
    this._nextT = GHOST_STEP_SEC;
    this._prevT = 0;
    this._prevD = 0;
  }

  /** @param t race time (s), @param distanceM distance covered (m) */
  sample(t, rawDistanceM) {
    // A failed obstacle rewinds the car; the ghost keeps the furthest point reached, so the
    // time lost shows as standing still and distance-to-time lookups stay one-to-one.
    const distanceM = Math.max(rawDistanceM, this._prevD);
    // Frames do not land on the sample times: interpolate between this frame and the last.
    while (t >= this._nextT) {
      const span = t - this._prevT;
      const f = span > 0 ? (this._nextT - this._prevT) / span : 1;
      this.d.push(Math.round((this._prevD + (distanceM - this._prevD) * f) * 10));
      this._nextT += GHOST_STEP_SEC;
    }
    this._prevT = t;
    this._prevD = distanceM;
  }

  finish(t, rawDistanceM) {
    const distanceM = Math.max(rawDistanceM, this._prevD);
    // The finish is its own sample unless a regular sample already sits on it.
    const lastT = (this.d.length - 1) * GHOST_STEP_SEC;
    const d = t > lastT ? [...this.d, Math.round(distanceM * 10)] : [...this.d];
    return { step: GHOST_STEP_SEC, d, endSec: Math.max(t, lastT) };
  }
}

export class GhostPlayback {
  /** @param {{step:number, d:number[], endSec:number}} trace */
  constructor(trace) {
    if (!trace || !Array.isArray(trace.d) || trace.d.length < 2 || !(trace.step > 0)) {
      throw new Error('GhostPlayback: malformed trace');
    }
    this.step = trace.step;
    this.d = trace.d.map((x) => x / 10);
    this.endSec = trace.endSec ?? (this.d.length - 1) * this.step;
    // Sample times: regular steps, the last one at the recorded finish.
    this.t = this.d.map((_, i) => (i === this.d.length - 1 ? this.endSec : i * this.step));
  }

  get finishM() {
    return this.d[this.d.length - 1];
  }

  distanceAt(t) {
    if (t <= 0) return this.d[0];
    if (t >= this.endSec) return this.finishM;
    const i = Math.min(this.d.length - 2, Math.floor(t / this.step));
    const f = (t - this.t[i]) / (this.t[i + 1] - this.t[i]);
    return this.d[i] + (this.d[i + 1] - this.d[i]) * f;
  }

  /** Race time at which the ghost reached distance m (it never goes backwards). */
  timeAt(m) {
    if (m <= this.d[0]) return 0;
    if (m >= this.finishM) return this.endSec;
    let lo = 0;
    let hi = this.d.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.d[mid] < m) lo = mid;
      else hi = mid;
    }
    const span = this.d[hi] - this.d[lo];
    const f = span > 0 ? (m - this.d[lo]) / span : 0;
    return this.t[lo] + (this.t[hi] - this.t[lo]) * f;
  }

  /** Seconds the rider is behind the ghost at this point (negative = ahead). */
  deltaSec(raceSec, distanceM) {
    return raceSec - this.timeAt(distanceM);
  }
}
