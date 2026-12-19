/**
 * A cache whose entries live as long as the stage that uses them.
 *
 * Textures and skies were cached for the whole session, so every stage visited stayed in GPU
 * memory (a 2K sky alone is about 16 MB decoded). Here each stage marks what it uses; once the
 * stage is fully built, whatever the previous stages used and this one does not is released.
 * Going back to a stage loads it again, from the phone's cache rather than the network.
 */
export class StageScopedCache {
  constructor(dispose) {
    if (typeof dispose !== 'function') throw new Error('StageScopedCache: dispose must be a function');
    this._dispose = dispose;
    this._map = new Map();
    this._used = new Set();
  }

  /** A new stage starts: nothing is in use until it asks for it. */
  beginStage() {
    this._used.clear();
  }

  has(key) {
    return this._map.has(key);
  }

  /** The cached value (marking it in use), or undefined. */
  get(key) {
    if (!this._map.has(key)) return undefined;
    this._used.add(key);
    return this._map.get(key);
  }

  set(key, value) {
    this._map.set(key, value);
    this._used.add(key);
    return value;
  }

  /** Release every entry the current stage did not ask for. Returns the released keys. */
  releaseUnused() {
    const released = [];
    for (const [key, value] of this._map) {
      if (this._used.has(key)) continue;
      this._map.delete(key);
      this._dispose(value, key);
      released.push(key);
    }
    return released;
  }

  get size() {
    return this._map.size;
  }
}
