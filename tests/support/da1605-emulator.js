/**
 * DA1605 sensor emulator for offline tests.
 *
 * Reproduces the traits seen in real captures (tests/fixtures/da1605_real_rf_burst.jsonl):
 *  - one CSC notification every ~997 ms carrying the cumulative crank count and the
 *    1/1024 s timestamp of the LAST crank event (not of the notification);
 *  - per-revolution period jitter (human pedalling + accelerometer phase error);
 *  - RF bursts: 2-3 s with no notification, then the queued packets arrive together.
 *
 * Deterministic: all randomness comes from a seeded PRNG so failures are reproducible.
 */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Da1605Emulator {
  /**
   * @param {{ seed?: number, revJitter?: number, notifyMs?: number,
   *           burstEverySec?: [number, number], burstLenSec?: [number, number] }} [opts]
   * revJitter: relative std-dev-like spread of each crank period (0.06 = +/-6 %).
   * burstEverySec: null disables RF bursts.
   */
  constructor({
    seed = 1,
    revJitter = 0.06,
    notifyMs = 997,
    burstEverySec = [18, 40],
    burstLenSec = [2.0, 3.0],
  } = {}) {
    this.rand = mulberry32(seed);
    this.revJitter = revJitter;
    this.notifyMs = notifyMs;
    this.burstEverySec = burstEverySec;
    this.burstLenSec = burstLenSec;
    this.revs = 100;
    this.lastEventMs = 0;
    this.phase = 0; // fraction of the current revolution completed
    this.curPeriodScale = 1;
    this.nextNotifyMs = 0;
    this.queue = [];
    this.nextBurstMs = burstEverySec ? this._uniform(...burstEverySec) * 1000 : Infinity;
    this.burstEndMs = -1;
  }

  _uniform(lo, hi) {
    return lo + (hi - lo) * this.rand();
  }

  /**
   * Advance the crank by dtSec at the given true cadence and return the packets the
   * phone receives during this step (possibly several after an RF burst, or none).
   */
  step(nowMs, dtSec, rpm) {
    if (rpm > 0) {
      this.phase += ((rpm / 60) * dtSec) / this.curPeriodScale;
      while (this.phase >= 1) {
        this.phase -= 1;
        this.revs += 1;
        this.lastEventMs = nowMs - this.phase * this.curPeriodScale * (60 / rpm) * 1000;
        this.curPeriodScale = 1 + (this.rand() * 2 - 1) * this.revJitter;
      }
    }

    const out = [];
    if (nowMs >= this.nextNotifyMs) {
      this.nextNotifyMs = nowMs + this.notifyMs;
      this.queue.push({
        crankRevs: this.revs & 0xffff,
        crankTime1024: Math.round(this.lastEventMs * 1.024) & 0xffff,
      });
    }

    if (nowMs >= this.nextBurstMs && this.burstEndMs < nowMs) {
      this.burstEndMs = nowMs + this._uniform(...this.burstLenSec) * 1000;
      this.nextBurstMs = this.burstEndMs + this._uniform(...this.burstEverySec) * 1000;
    }
    if (nowMs < this.burstEndMs) return out; // RF silence: packets stay queued

    for (const p of this.queue) out.push({ ...p, hostMs: nowMs });
    this.queue.length = 0;
    return out;
  }
}
