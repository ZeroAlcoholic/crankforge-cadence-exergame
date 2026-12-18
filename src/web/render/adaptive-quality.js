/**
 * Drops render cost on devices that cannot hold a smooth frame rate. On a bike the screen is
 * the only feedback channel; a stuttering frame rate makes the car's response to pedalling
 * feel late, which reads as "the game does not react to me".
 *
 * Only downgrades within a page session: stepping back up would oscillate on a device that
 * is just at the edge (heat throttling makes this common on phones).
 */
export const QUALITY_TIERS = Object.freeze([
  Object.freeze({ name: 'high', pixelRatioCap: 1.5, bloom: true }),
  Object.freeze({ name: 'medium', pixelRatioCap: 1.25, bloom: true }),
  Object.freeze({ name: 'low', pixelRatioCap: 1.0, bloom: false }),
  Object.freeze({ name: 'minimum', pixelRatioCap: 0.8, bloom: false }),
]);

export class AdaptiveQuality {
  /**
   * @param {{lowFps?: number, sustainSamples?: number}} opts
   *   lowFps: a one-second FPS sample below this counts as slow.
   *   sustainSamples: consecutive slow samples needed before a downgrade, so a single
   *   hitch (stage load, shader compile) never costs quality.
   */
  constructor({ lowFps = 40, sustainSamples = 3 } = {}) {
    this.lowFps = lowFps;
    this.sustainSamples = sustainSamples;
    this.tierIndex = 0;
    this._slowRun = 0;
  }

  /** Forget the slow streak (stage start, resume): stalls from loading or a pause must not add up. */
  resetRun() {
    this._slowRun = 0;
  }

  get tier() {
    return QUALITY_TIERS[this.tierIndex];
  }

  /** Feed one FPS sample per second of active riding. Returns the new tier when it changes, else null. */
  sample(fps) {
    if (!Number.isFinite(fps)) throw new Error(`AdaptiveQuality.sample: fps must be finite, got ${fps}`);
    if (fps >= this.lowFps) {
      this._slowRun = 0;
      return null;
    }
    this._slowRun += 1;
    if (this._slowRun < this.sustainSamples || this.tierIndex >= QUALITY_TIERS.length - 1) return null;
    this._slowRun = 0;
    this.tierIndex += 1;
    return this.tier;
  }
}
