/**
 * Stage 1 Shared Sanitizer for BLE CSC (0x2A5B) crank events.
 * Handles:
 *  - uint16 wraparound unwrapping (64-second tick rollover & rev rollover)
 *  - Stale packet deduplication (deltaRev === 0)
 *  - >55s sleep/idle wraparound spike prevention
 *  - Physiological bounds rejection (10..185 RPM)
 *  - Zero-lag Asymmetric Impulse Spike Gate (blocks 2x isolated accelerometer spikes
 *    without adding the 1-full-second step delay of naive Median-of-3 on 1Hz BLE).
 */

export const TICKS_PER_SEC = 1024;

export class CrankSanitizer {
  /**
   * @param {{
   *   minRpm?: number,
   *   maxRpm?: number,
   *   sleepGuardMs?: number,
   *   spikeMaxJumpRpm?: number,
   *   spikeRatioThreshold?: number
   * }} [opts]
   */
  constructor({
    minRpm = 5,
    maxRpm = 360,
    sleepGuardMs = 55_000,
    spikeMaxJumpRpm = 65,
    spikeRatioThreshold = 1.75,
  } = {}) {
    this.minRpm = minRpm;
    this.maxRpm = maxRpm;
    this.sleepGuardMs = sleepGuardMs;
    this.spikeMaxJumpRpm = spikeMaxJumpRpm;
    this.spikeRatioThreshold = spikeRatioThreshold;
    this.reset();
  }

  reset() {
    this.initialized = false;
    this.prevRawRevs = 0;
    this.prevRawTicks = 0;
    this.lastValidHostMs = 0;
    this.lastPacketHostMs = 0;
    this.unwrappedRevs = 0;
    this.unwrappedTicks = 0;
    this.lastAcceptedRpm = 0;
    this.pendingSpike = null;
    this.stats = {
      totalPackets: 0,
      validEvents: 0,
      stalePackets: 0,
      sleepResets: 0,
      outOfBoundsRejected: 0,
      impulseSpikesRejected: 0,
      deltaRevHist: { 0: 0, 1: 0, 2: 0, '3+': 0 },
    };
  }

  /**
   * Process one decoded crank packet.
   * @param {{ crankRevs: number, crankTime1024: number, hostMs: number }} pkt
   */
  ingest({ crankRevs, crankTime1024, hostMs }) {
    this.stats.totalPackets++;
    const packetIntervalMs =
      this.initialized ? hostMs - this.lastPacketHostMs : 0;
    this.lastPacketHostMs = hostMs;

    if (!this.initialized) {
      this.initialized = true;
      this.prevRawRevs = crankRevs & 0xffff;
      this.prevRawTicks = crankTime1024 & 0xffff;
      this.lastValidHostMs = hostMs;
      return { kind: 'init', hostMs, packetIntervalMs };
    }

    const deltaRev = (crankRevs - this.prevRawRevs) & 0xffff;
    const deltaTicks = (crankTime1024 - this.prevRawTicks) & 0xffff;

    // Record raw deltaRev histogram for Phase 0 diagnostics
    if (deltaRev === 0) this.stats.deltaRevHist[0]++;
    else if (deltaRev === 1) this.stats.deltaRevHist[1]++;
    else if (deltaRev === 2) this.stats.deltaRevHist[2]++;
    else this.stats.deltaRevHist['3+']++;

    // Stale packet: crank has not completed a new revolution
    if (deltaRev === 0 || deltaTicks === 0) {
      this.stats.stalePackets++;
      return {
        kind: 'stale',
        deltaRev,
        deltaTicks,
        hostMs,
        packetIntervalMs,
      };
    }

    // Sleep / 64-second uint16 tick wraparound guard
    const idleMs = hostMs - this.lastValidHostMs;
    if (idleMs > this.sleepGuardMs) {
      this.stats.sleepResets++;
      this.prevRawRevs = crankRevs & 0xffff;
      this.prevRawTicks = crankTime1024 & 0xffff;
      this.lastValidHostMs = hostMs;
      this.pendingSpike = null;
      this.lastAcceptedRpm = 0;
      return {
        kind: 'sleep_reset',
        idleMs,
        deltaRev,
        deltaTicks,
        hostMs,
        packetIntervalMs,
      };
    }

    const rpmInst = (60 * TICKS_PER_SEC * deltaRev) / deltaTicks;

    // Advance raw anchors
    this.prevRawRevs = crankRevs & 0xffff;
    this.prevRawTicks = crankTime1024 & 0xffff;

    // Physiological boundary rejection
    if (rpmInst < this.minRpm || rpmInst > this.maxRpm) {
      this.stats.outOfBoundsRejected++;
      this.pendingSpike = null;
      return {
        kind: 'out_of_bounds',
        rpmInst,
        deltaRev,
        deltaTicks,
        hostMs,
        packetIntervalMs,
      };
    }

    // Zero-lag Asymmetric Impulse Spike Gate:
    // If an isolated jump is physically impossible for a single 1s crank stroke
    // (> +45 RPM AND > 1.65x previous steady cadence), hold 1 packet for confirmation.
    const isSuspiciousJump =
      this.lastAcceptedRpm >= 35 &&
      idleMs < 2000 &&
      rpmInst - this.lastAcceptedRpm > this.spikeMaxJumpRpm &&
      rpmInst > this.lastAcceptedRpm * this.spikeRatioThreshold;

    let extraRevs = 0;
    let extraTicks = 0;

    if (isSuspiciousJump) {
      if (
        this.pendingSpike &&
        hostMs - this.pendingSpike.hostMs < 1800 &&
        Math.abs(rpmInst - this.pendingSpike.rpmInst) < 25
      ) {
        // Confirmed sustained jump (2 consecutive high packets) — restore held packet's revs/ticks too!
        extraRevs = this.pendingSpike.deltaRev;
        extraTicks = this.pendingSpike.deltaTicks;
        this.pendingSpike = null;
      } else {
        // Hold first suspicious packet; do not disturb output yet
        this.pendingSpike = { rpmInst, deltaRev, deltaTicks, hostMs };
        this.stats.impulseSpikesRejected++;
        return {
          kind: 'spike_held',
          rpmInst,
          deltaRev,
          deltaTicks,
          hostMs,
          packetIntervalMs,
        };
      }
    } else if (this.pendingSpike) {
      // Next packet returned to normal — previous packet was indeed an impulse spike
      this.pendingSpike = null;
    }

    // Valid event accepted
    this.unwrappedRevs += deltaRev + extraRevs;
    this.unwrappedTicks += deltaTicks + extraTicks;
    this.lastValidHostMs = hostMs;
    this.lastAcceptedRpm = rpmInst;
    this.stats.validEvents++;

    return {
      kind: 'valid',
      rpmInst,
      deltaRev,
      deltaTicks,
      revPeriodSec: deltaTicks / (TICKS_PER_SEC * deltaRev),
      unwrappedRevs: this.unwrappedRevs,
      unwrappedTicks: this.unwrappedTicks,
      hostMs,
      packetIntervalMs,
    };
  }
}
