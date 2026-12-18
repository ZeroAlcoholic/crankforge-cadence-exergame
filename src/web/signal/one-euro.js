/**
 * One Euro Filter (Casiez, Roussel & Vogel, CHI 2012).
 * Adaptive first-order low-pass filter: heavy smoothing at steady cadence,
 * near-zero lag during rapid acceleration or deceleration.
 */

export class OneEuroFilter {
  /**
   * @param {{ minCutoff?: number, beta?: number, dCutoff?: number }} [opts]
   */
  constructor({ minCutoff = 0.55, beta = 0.045, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
  }

  reset(initialValue = null) {
    this.xPrev = initialValue;
    this.dxPrev = 0;
  }

  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /**
   * @param {number} value
   * @param {number} dt seconds (> 0)
   * @returns {number}
   */
  filter(value, dt) {
    if (this.xPrev === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      return value;
    }
    const safeDt = Math.max(dt, 1e-4);
    const dx = (value - this.xPrev) / safeDt;
    const aD = OneEuroFilter.alpha(this.dCutoff, safeDt);
    const edx = aD * dx + (1 - aD) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const aX = OneEuroFilter.alpha(cutoff, safeDt);
    const x = aX * value + (1 - aX) * this.xPrev;

    this.xPrev = x;
    this.dxPrev = edx;
    return x;
  }
}
