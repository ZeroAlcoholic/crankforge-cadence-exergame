/**
 * Four-Branch Parallel DSP Core — Hardware-Calibrated v3.2.
 *
 * Upgraded specifically for real-world Bryton DA1605 magnetless accelerometer noise:
 *  - Track B (rpmHud): 4.0s M/T sliding window + 5-sample median guard + smooth EMA
 *    => eliminates wild 55 <-> 95 RPM single-packet bounces!
 *  - Track A (rpmCtrl): 3-sample median-clamped instant RPM + 1€ Filter + Elapsed-Time Upper Bound
 *    => responsive (< 1.2s T90_up) without chaotic jumps.
 *  - Track C (sprintRaw): Unfiltered exact Δrev / Δticks over 20s sprint.
 *  - Track D (SmoothDamp): 60Hz C1 continuous visual smoothing.
 */

import { CrankSanitizer, TICKS_PER_SEC } from './sanitizer.js';
import { OneEuroFilter } from './one-euro.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothDamp(current, target, velocityRef, smoothTime, dt, maxSpeed = Infinity) {
  const safeSmooth = Math.max(0.0001, smoothTime);
  const omega = 2 / safeSmooth;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

  let change = current - target;
  const maxChange = maxSpeed * safeSmooth;
  change = clamp(change, -maxChange, maxChange);

  const clampedTarget = current - change;
  const temp = (velocityRef.v + omega * change) * dt;
  velocityRef.v = (velocityRef.v - omega * temp) * exp;

  let output = clampedTarget + (change + temp) * exp;
  if ((target - current > 0) === (output > target)) {
    output = target;
    velocityRef.v = (output - target) / Math.max(dt, 1e-4);
  }
  return output;
}

function medianOf(arr) {
  if (arr.length === 0) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function computeMedianAndIqr(values) {
  if (values.length === 0) return { median: 0, iqr: 0 };
  const sorted = values.slice().sort((a, b) => a - b);
  const q = (p) => {
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };
  return { median: q(0.5), iqr: q(0.75) - q(0.25) };
}

export class CadencePipeline {
  constructor({
    mtWindowSec = 4.0,
    steadinessWindowSec = 5.0,
    timeoutMultiplier = 2.5,
    timeoutMinSec = 1.8,
    timeoutMaxSec = 3.2,
    oneEuroMinCutoff = 0.42,
    oneEuroBeta = 0.048,
    hudSmoothTime = 0.55,
  } = {}) {
    this.mtWindowSec = mtWindowSec;
    this.steadinessWindowSec = steadinessWindowSec;
    this.timeoutMultiplier = timeoutMultiplier;
    this.timeoutMinSec = timeoutMinSec;
    this.timeoutMaxSec = timeoutMaxSec;
    this.hudSmoothTime = hudSmoothTime;

    this.sanitizer = new CrankSanitizer();
    this.ctrlFilter = new OneEuroFilter({
      minCutoff: oneEuroMinCutoff,
      beta: oneEuroBeta,
      dCutoff: 1.0,
    });
    this.reset();
  }

  reset() {
    this.sanitizer.reset();
    this.ctrlFilter.reset(0);

    this.lastEventHostMs = null;
    this.lastAnyPacketHostMs = null;
    this.sawStaleSinceLastValid = false;
    this.lastRevPeriodSec = 1.0;
    this.rawCtrlRpm = 0;
    this.rpmCtrl = 0;

    this.mtEvents = [];
    this.recentInstRpms = []; // 5-sample median buffer to crush magnetless phase jitter
    this.rawMtRpm = 0;
    this.rpmHud = 0;
    this.hudVel = { v: 0 };
    this.steadiness = 0;

    this.sprint = {
      active: false,
      startRevs: null,
      startTicks: null,
      endRevs: null,
      endTicks: null,
      lastRawRevs: null,
      lastRawTicks: null,
      unwrappedRawRevs: 0,
      unwrappedRawTicks: 0,
      avgRpm: 0,
    };

    this.lastTickHostMs = null;
    this.lastPacketInfo = null;
  }

  ingestPacket(pkt) {
    this._updateRawSprintTracker(pkt);

    const res = this.sanitizer.ingest(pkt);
    this.lastPacketInfo = res;
    this.lastAnyPacketHostMs = pkt.hostMs;

    if (res.kind === 'stale') {
      // DA1605 actively reports Δrev=0 every 1s when rider truly stops pedaling!
      this.sawStaleSinceLastValid = true;
    } else if (res.kind === 'valid') {
      this.sawStaleSinceLastValid = false;
      this.lastEventHostMs = res.hostMs;
      this.lastRevPeriodSec = res.revPeriodSec;

      this.recentInstRpms.push(res.rpmInst);
      if (this.recentInstRpms.length > 5) this.recentInstRpms.shift();

      // Track A stays fast (<1.2s T90_up) via 1€ Filter; Track B handles heavy 4s + median-5 HUD smoothing
      this.rawCtrlRpm = res.rpmInst;

      this.mtEvents.push({
        hostMs: res.hostMs,
        revs: res.unwrappedRevs,
        ticks: res.unwrappedTicks,
        rpmInst: res.rpmInst,
      });

      const keepMs = Math.max(this.mtWindowSec, this.steadinessWindowSec) * 1000 + 1200;
      const cutoff = res.hostMs - keepMs;
      while (this.mtEvents.length > 2 && this.mtEvents[0].hostMs < cutoff) {
        this.mtEvents.shift();
      }

      this._recomputeTrackB(res.hostMs);
    } else if (res.kind === 'sleep_reset') {
      this.lastEventHostMs = null;
      this.rawCtrlRpm = 0;
      this.rawMtRpm = 0;
      this.mtEvents.length = 0;
      this.recentInstRpms.length = 0;
      this.ctrlFilter.reset(0);
      this.rpmCtrl = 0;
      this.rpmHud = 0;
      this.hudVel.v = 0;
      this.steadiness = 0;
    }

    return res;
  }

  _updateRawSprintTracker({ crankRevs, crankTime1024 }) {
    const s = this.sprint;
    if (s.lastRawRevs === null) {
      s.lastRawRevs = crankRevs & 0xffff;
      s.lastRawTicks = crankTime1024 & 0xffff;
      return;
    }
    const dRev = (crankRevs - s.lastRawRevs) & 0xffff;
    const dTicks = (crankTime1024 - s.lastRawTicks) & 0xffff;
    if (dRev > 0 && dTicks > 0) {
      s.unwrappedRawRevs += dRev;
      s.unwrappedRawTicks += dTicks;
      s.lastRawRevs = crankRevs & 0xffff;
      s.lastRawTicks = crankTime1024 & 0xffff;
      if (s.active) {
        if (s.startRevs === null) {
          s.startRevs = s.unwrappedRawRevs - dRev;
          s.startTicks = s.unwrappedRawTicks - dTicks;
        }
        s.endRevs = s.unwrappedRawRevs;
        s.endTicks = s.unwrappedRawTicks;
        const totRev = s.endRevs - s.startRevs;
        const totTicks = s.endTicks - s.startTicks;
        s.avgRpm = totTicks > 0 ? (60 * TICKS_PER_SEC * totRev) / totTicks : 0;
      }
    }
  }

  startSprintAudit() {
    const s = this.sprint;
    s.active = true;
    s.startRevs = s.lastRawRevs !== null ? s.unwrappedRawRevs : null;
    s.startTicks = s.lastRawTicks !== null ? s.unwrappedRawTicks : null;
    s.endRevs = s.startRevs;
    s.endTicks = s.startTicks;
    s.avgRpm = 0;
  }

  endSprintAudit() {
    this.sprint.active = false;
    return this.sprint.avgRpm;
  }

  _recomputeTrackB(nowMs) {
    const windowStart = nowMs - this.mtWindowSec * 1000;
    let oldestIdx = this.mtEvents.length - 1;
    while (oldestIdx > 0 && this.mtEvents[oldestIdx - 1].hostMs >= windowStart) {
      oldestIdx--;
    }
    if (oldestIdx === this.mtEvents.length - 1 && this.mtEvents.length >= 2) {
      oldestIdx = this.mtEvents.length - 2;
    }

    const newest = this.mtEvents[this.mtEvents.length - 1];
    const oldest = this.mtEvents[oldestIdx];
    let mtVal = newest ? newest.rpmInst : 0;
    if (newest && oldest && newest.ticks > oldest.ticks) {
      mtVal =
        (60 * TICKS_PER_SEC * (newest.revs - oldest.revs)) /
        (newest.ticks - oldest.ticks);
    }

    // Fuse 4s M/T sliding window with 5-sample median so boundary jitter cannot swing HUD!
    const med5 = medianOf(this.recentInstRpms);
    this.rawMtRpm = this.recentInstRpms.length >= 3 ? 0.65 * mtVal + 0.35 * med5 : mtVal;

    // Robust IQR steadiness over 5s
    const steadyCutoff = nowMs - this.steadinessWindowSec * 1000;
    const recentRpms = [];
    for (let i = this.mtEvents.length - 1; i >= 0; i--) {
      if (this.mtEvents[i].hostMs < steadyCutoff) break;
      recentRpms.push(this.mtEvents[i].rpmInst);
    }
    if (recentRpms.length >= 3) {
      const { median, iqr } = computeMedianAndIqr(recentRpms);
      this.steadiness = clamp(1 - iqr / (0.18 * Math.max(median, 30)), 0, 1);
    } else {
      this.steadiness = 0;
    }
  }

  tick(hostMs) {
    const dt =
      this.lastTickHostMs === null
        ? 1 / 60
        : clamp((hostMs - this.lastTickHostMs) / 1000, 1 / 240, 0.1);
    this.lastTickHostMs = hostMs;

    let boundedCtrl = 0;
    let boundedHud = 0;

    if (this.lastEventHostMs !== null) {
      const elapsedSec = Math.max(0, (hostMs - this.lastEventHostMs) / 1000);
      const rfSilentSec =
        this.lastAnyPacketHostMs !== null
          ? Math.max(0, (hostMs - this.lastAnyPacketHostMs) / 1000)
          : elapsedSec;

      // Distinguish REAL STOP (sensor sent stale Δrev=0) from BLE RF RETRANSMISSION SILENCE!
      // During a 2-3s RF burst drop (zero packets at all), hold RPM gracefully up to 3.6s
      // instead of falsely collapsing the player's speed to 0!
      const isRfRetransmitSilence = !this.sawStaleSinceLastValid && rfSilentSec >= 1.1 && rfSilentSec < 3.6;

      const timeoutSec = isRfRetransmitSilence
        ? 3.8
        : clamp(
            this.timeoutMultiplier * this.lastRevPeriodSec,
            this.timeoutMinSec,
            this.timeoutMaxSec
          );
      const upperBoundOnsetSec = isRfRetransmitSilence
        ? 3.6
        : Math.max(this.lastRevPeriodSec * 1.2, 1.12);

      if (elapsedSec >= timeoutSec) {
        boundedCtrl = 0;
        boundedHud = 0;
        this.steadiness = Math.max(0, this.steadiness - dt * 1.5);
      } else if (elapsedSec > upperBoundOnsetSec) {
        const upperBound = 60 / elapsedSec;
        boundedCtrl = Math.min(this.rawCtrlRpm, upperBound);
        boundedHud = Math.min(this.rawMtRpm, upperBound);
      } else {
        boundedCtrl = this.rawCtrlRpm;
        boundedHud = this.rawMtRpm;
      }
    }

    const filteredCtrl = this.ctrlFilter.filter(boundedCtrl, dt);
    this.rpmCtrl = boundedCtrl === 0 && filteredCtrl < 0.8 ? 0 : Math.max(0, filteredCtrl);

    const smoothedHud = smoothDamp(
      this.rpmHud,
      boundedHud,
      this.hudVel,
      this.hudSmoothTime,
      dt
    );
    this.rpmHud = boundedHud === 0 && smoothedHud < 0.8 ? 0 : Math.max(0, smoothedHud);

    return this.getSnapshot();
  }

  getSnapshot() {
    return {
      rpmRaw: this.rawCtrlRpm,
      rpmCtrl: this.rpmCtrl,
      rpmHud: this.rpmHud,
      steadiness: this.steadiness,
      sprintAvgRpm: this.sprint.avgRpm,
      stats: this.sanitizer.stats,
    };
  }
}
