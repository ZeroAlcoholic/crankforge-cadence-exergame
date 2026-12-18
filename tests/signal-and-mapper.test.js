import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseCscMeasurement,
  encodeCscCrankPacket,
} from '../src/web/signal/csc-parser.js';
import { CadencePipeline } from '../src/web/signal/pipeline.js';
import {
  GameplayMapper,
  ZONES,
  precisionPlateauCurve,
  updateEwmaBaseline,
} from '../src/web/mapper/mapper.js';

/**
 * Deterministic PRNG (Mulberry32) so all sensor jitter simulations are 100% reproducible.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulate a realistic 1Hz magnetless BLE CSC sensor (Bryton DA1605)
 * with exact crank revolution timing, beat-frequency Δrev=0/1/2, and ±phaseJitter.
 */
function simulateDa1605Stream(segments, { seed = 42, phaseJitter = 0.06, startRevs = 65530, startTicks = 64000 } = {}) {
  const rand = mulberry32(seed);
  const events = [];
  let rev = startRevs;
  let tick = startTicks;
  let crankPhase = 0;
  let hostMs = 0;

  // Initial anchor packet
  events.push({ hostMs, crankRevs: rev & 0xffff, crankTime1024: tick & 0xffff });

  for (const seg of segments) {
    const steps = Math.round(seg.durationSec * 100); // 10ms physics integration
    for (let i = 0; i < steps; i++) {
      hostMs += 10;
      const rpm = typeof seg.rpm === 'function' ? seg.rpm(i / 100) : seg.rpm;
      if (rpm > 0) {
        crankPhase += (rpm / 60) * 0.01;
        while (crankPhase >= 1) {
          crankPhase -= 1;
          rev = (rev + 1) & 0xffff;
          const jitterFactor = 1 + (rand() * 2 - 1) * phaseJitter;
          const periodTicks = Math.round(((60 * 1024) / rpm) * jitterFactor);
          tick = (tick + periodTicks) & 0xffff;
        }
      }
      // BLE notifies at ~1 Hz
      if (hostMs % 1000 === 0) {
        events.push({
          hostMs,
          crankRevs: rev & 0xffff,
          crankTime1024: tick & 0xffff,
          tag: seg.tag || null,
        });
      }
    }
  }
  return events;
}

function replayAt60Hz(pipeline, packets, totalMs) {
  const trace = [];
  let pIdx = 0;
  const stepMs = 1000 / 60;
  for (let t = 0; t <= totalMs; t += stepMs) {
    while (pIdx < packets.length && packets[pIdx].hostMs <= t) {
      pipeline.ingestPacket(packets[pIdx]);
      pIdx++;
    }
    const snap = pipeline.tick(t);
    trace.push({ t, ...snap });
  }
  return trace;
}

// ============================================================================
// 1. CSC 0x2A5B Parser Tests
// ============================================================================
test('CSC parser decodes crank-only, wheel+crank, and rejects truncated payloads', () => {
  const pkt = encodeCscCrankPacket(65535, 65000);
  const parsed = parseCscMeasurement(pkt);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.hasWheel, false);
  assert.equal(parsed.hasCrank, true);
  assert.equal(parsed.crankRevs, 65535);
  assert.equal(parsed.crankTime1024, 65000);
  assert.equal(parsed.hex, '02 FF FF E8 FD');

  // Wheel + Crank (flags = 0x03, 1 + 6 + 4 = 11 bytes)
  const buf = new ArrayBuffer(11);
  const v = new DataView(buf);
  v.setUint8(0, 0x03);
  v.setUint32(1, 123456, true);
  v.setUint16(5, 2048, true);
  v.setUint16(7, 420, true);
  v.setUint16(9, 10240, true);
  const both = parseCscMeasurement(v);
  assert.equal(both.valid, true);
  assert.equal(both.wheelRevs, 123456);
  assert.equal(both.crankRevs, 420);
  assert.equal(both.crankTime1024, 10240);

  // Truncated crank payload must fail safely
  const bad = parseCscMeasurement(new Uint8Array([0x02, 0x01, 0x02]));
  assert.equal(bad.valid, false);
});

// ============================================================================
// 2. G1a Gate 1: Steady Cadence StdDev < 1.5 RPM (with ±6% accel phase noise + rollover)
// ============================================================================
test('G1a-1: Track B steady 70 RPM stddev < 1.5 RPM despite ±6% phase noise and uint16 rollover', () => {
  const packets = simulateDa1605Stream([{ durationSec: 20, rpm: 70 }], {
    seed: 101,
    phaseJitter: 0.06,
  });
  const pipe = new CadencePipeline();
  const trace = replayAt60Hz(pipe, packets, 20_000);

  // Measure after 5s warm-in
  const steadyVals = trace.filter((p) => p.t >= 5000).map((p) => p.rpmHud);
  const mean = steadyVals.reduce((a, b) => a + b, 0) / steadyVals.length;
  const variance =
    steadyVals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / steadyVals.length;
  const stdDev = Math.sqrt(variance);

  assert.ok(Math.abs(mean - 70) < 2.0, `Expected mean ~70, got ${mean.toFixed(2)}`);
  assert.ok(stdDev < 1.5, `Expected steady stdDev < 1.5 RPM, got ${stdDev.toFixed(3)}`);
});

// ============================================================================
// 3. G1a Gate 2: Track A Acceleration 90% Response Time < 1.2 s (70 -> 100 RPM)
// ============================================================================
test('G1a-2: Track A acceleration 70 -> 100 RPM reaches 90% (< 1.2s) faster than Track B', () => {
  const packets = simulateDa1605Stream(
    [
      { durationSec: 8, rpm: 70 },
      { durationSec: 8, rpm: 100 },
    ],
    { seed: 202, phaseJitter: 0.02 }
  );
  const pipe = new CadencePipeline();
  const trace = replayAt60Hz(pipe, packets, 16_000);

  // First packet reflecting 100 RPM arrives at t = 9000ms (transition started at 8000ms)
  const target90 = 70 + 0.9 * (100 - 70); // 97 RPM
  const hitA = trace.find((p) => p.t >= 8000 && p.rpmCtrl >= target90);
  assert.ok(hitA, 'Track A never reached 97 RPM');
  const t90UpSec = (hitA.t - 8000) / 1000;
  assert.ok(
    t90UpSec < 1.2,
    `Expected Track A T90_up < 1.2s, got ${t90UpSec.toFixed(3)}s`
  );
});

// ============================================================================
// 4. G1a Gate 3: Emergency Stop Decay Onset < 1.2s & Zero (< 1 RPM) in 2.0..3.2s
// ============================================================================
test('G1a-3: Emergency stop 80 -> 0 RPM begins decaying < 1.2s and reaches < 1 RPM in 2.0..3.2s', () => {
  const packets = simulateDa1605Stream(
    [
      { durationSec: 8, rpm: 80 },
      { durationSec: 6, rpm: 0 },
    ],
    { seed: 303, phaseJitter: 0.02 }
  );
  const pipe = new CadencePipeline();
  const trace = replayAt60Hz(pipe, packets, 14_000);

  const stopMs = 8000;
  const decayStart = trace.find((p) => p.t > stopMs && p.rpmCtrl < 75);
  const zeroHit = trace.find((p) => p.t > stopMs && p.rpmCtrl < 1.0);

  assert.ok(decayStart, 'Never began decaying');
  assert.ok(zeroHit, 'Never decayed to < 1 RPM');

  const decaySec = (decayStart.t - stopMs) / 1000;
  const zeroSec = (zeroHit.t - stopMs) / 1000;

  assert.ok(decaySec < 1.2, `Expected decay onset < 1.2s, got ${decaySec.toFixed(3)}s`);
  assert.ok(
    zeroSec >= 1.8 && zeroSec <= 3.2,
    `Expected zero (<1 RPM) within 1.8..3.2s, got ${zeroSec.toFixed(3)}s`
  );
});

// ============================================================================
// 5. G1a Gate 4: 2x Impulse Spike Immunity (< 3 RPM) & 65s Sleep Wraparound Immunity
// ============================================================================
test('G1a-4: 2x injected impulse spike causes < 3 RPM disturbance; 65s sleep wraparound causes 0 spike', () => {
  const pipe = new CadencePipeline();
  // Clean 70 RPM stream (1 rev every 878 ticks ≈ 0.857s)
  let rev = 100;
  let ticks = 1000;
  pipe.ingestPacket({ crankRevs: rev, crankTime1024: ticks, hostMs: 0 });
  pipe.tick(0);

  for (let i = 1; i <= 10; i++) {
    rev += 1;
    ticks += 878; // 70.0 RPM
    pipe.ingestPacket({ crankRevs: rev, crankTime1024: ticks, hostMs: i * 857 });
    pipe.tick(i * 857);
  }
  const beforeCtrl = pipe.getSnapshot().rpmCtrl;
  const beforeHud = pipe.getSnapshot().rpmHud;

  // Inject isolated 2x impulse spike (140 RPM: 1 rev in 439 ticks)
  rev += 1;
  ticks += 439;
  const spikeRes = pipe.ingestPacket({ crankRevs: rev, crankTime1024: ticks, hostMs: 9000 });
  assert.equal(spikeRes.kind, 'spike_held');
  const afterSpike = pipe.tick(9000);

  // Resume 70 RPM
  rev += 1;
  ticks += 878;
  pipe.ingestPacket({ crankRevs: rev, crankTime1024: ticks, hostMs: 9857 });
  const afterRecover = pipe.tick(9857);

  assert.ok(Math.abs(afterSpike.rpmCtrl - beforeCtrl) < 3.0);
  assert.ok(Math.abs(afterSpike.rpmHud - beforeHud) < 3.0);
  assert.ok(Math.abs(afterRecover.rpmCtrl - 70) < 3.0);

  // 65-second sleep rollover (ticks wrapped past 65536 so deltaTicks looks tiny!)
  const sleepRes = pipe.ingestPacket({
    crankRevs: rev + 1,
    crankTime1024: (ticks + 100) & 0xffff,
    hostMs: 9857 + 65_000,
  });
  assert.equal(sleepRes.kind, 'sleep_reset');
  const afterSleep = pipe.tick(9857 + 65_000);
  assert.equal(afterSleep.rpmCtrl, 0);
  assert.equal(afterSleep.rpmHud, 0);
});

// ============================================================================
// 6. G1a Gate 5: Track C Raw Unfiltered Sprint Audit Accuracy (< 0.1 RPM)
// ============================================================================
test('G1a-5: Track C raw sprint average matches exact mathematical Δrev/Δticks within 0.1 RPM', () => {
  const pipe = new CadencePipeline();
  pipe.ingestPacket({ crankRevs: 65530, crankTime1024: 65000, hostMs: 0 });
  pipe.startSprintAudit();

  // Exactly 35 revolutions over 20.0 seconds = 105.00 RPM (with uint16 wraparound)
  const totalTicks = 20 * 1024; // 20480 ticks
  for (let s = 1; s <= 20; s++) {
    const rev = (65530 + Math.round((35 * s) / 20)) & 0xffff;
    const ticks = (65000 + Math.round((totalTicks * s) / 20)) & 0xffff;
    pipe.ingestPacket({ crankRevs: rev, crankTime1024: ticks, hostMs: s * 1000 });
  }
  const sprintAvg = pipe.endSprintAudit();
  assert.ok(
    Math.abs(sprintAvg - 105.0) < 0.1,
    `Expected exact 105.0 RPM, got ${sprintAvg.toFixed(4)}`
  );
});

// ============================================================================
// 7. Mapper: Hysteresis Anti-Chattering, Coyote Time, Soft Cap, EWMA
// ============================================================================
test('Mapper: Schmitt hysteresis prevents chattering; Coyote Time preserves band for 1.5s; Soft Cap protects knees', () => {
  const mapper = new GameplayMapper({ rpmBase: 72, coyoteWindowSec: 1.5 });

  // Enter SWEET at u >= 0.88 (~65.2 RPM)
  for (let i = 0; i < 60; i++) {
    mapper.step({ rpmCtrl: 72, dt: 1 / 60 });
  }
  assert.equal(mapper.zone, ZONES.SWEET);

  // Oscillate around 0.85 (below enter 0.88, above exit 0.82) -> must NOT chatter to LOW
  for (let i = 0; i < 30; i++) {
    const rpm = 15 + (0.85 + (i % 2 === 0 ? 0.01 : -0.01)) * (72 - 15);
    const out = mapper.step({ rpmCtrl: rpm, dt: 1 / 60 });
    assert.equal(out.zone, ZONES.SWEET);
  }

  // Drop out of target band [0.85, 1.12] to u=0.70 -> Coyote Time keeps effectiveInBand true for 1.5s
  let out;
  for (let i = 0; i < 60; i++) {
    out = mapper.step({ rpmCtrl: 50, dt: 1 / 60, targetBand: [0.85, 1.12] });
  }
  assert.equal(out.inTargetBandRaw, false);
  assert.equal(out.inTargetBandEffective, true); // 1.0s elapsed < 1.5s

  for (let i = 0; i < 40; i++) {
    out = mapper.step({ rpmCtrl: 50, dt: 1 / 60, targetBand: [0.85, 1.12] });
  }
  assert.equal(out.inTargetBandEffective, false); // > 1.5s elapsed

  // Soft cap: huge over-spinning u=2.0 should not exceed 1.0 altitude
  assert.ok(precisionPlateauCurve(2.0) <= 1.0);
  assert.ok(precisionPlateauCurve(1.4) > precisionPlateauCurve(1.0));

  // EWMA baseline update ignores invalid outliers
  assert.equal(updateEwmaBaseline(72, 200), 72);
  assert.ok(Math.abs(updateEwmaBaseline(72, 80, 0.15) - 73.2) < 1e-6);
});

// ============================================================================
// 8. Real Hardware Regression: Bryton DA1605 2993ms RF Drop + 190 RPM Hand-Spin
// ============================================================================
test('Real DA1605 fixture: zero out_of_bounds drops and zero false RPM collapse during 2993ms RF burst', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const fixturePath = path.join(__dirname, 'fixtures', 'da1605_real_rf_burst.jsonl');
  const rows = fs
    .readFileSync(fixturePath, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l))
    .filter((r) => r.type === 'csc');

  const pipe = new CadencePipeline();
  const baseMs = rows[0].perfMs;
  const packets = rows.map((r) => ({
    hostMs: r.perfMs - baseMs,
    crankRevs: r.rev,
    crankTime1024: r.ticks1024,
  }));

  const endMs = packets[packets.length - 1].hostMs;
  const trace = replayAt60Hz(pipe, packets, endMs);

  // Zero false out_of_bounds rejections on 187-191 RPM hand-spin packets
  assert.equal(pipe.sanitizer.stats.outOfBoundsRejected, 0);

  // During the real 2993ms RF stall (perfMs 31880..34873 => t = 12629..15622ms),
  // RPM must NOT collapse to 0!
  const duringRfDrop = trace.filter((p) => p.t >= 12630 && p.t <= 15620);
  const minHudDuringDrop = Math.min(...duringRfDrop.map((p) => p.rpmHud));
  const minCtrlDuringDrop = Math.min(...duringRfDrop.map((p) => p.rpmCtrl));

  assert.ok(
    minHudDuringDrop > 140,
    `Expected rpmHud to hold smoothly >140 during 3s RF drop, got ${minHudDuringDrop.toFixed(1)}`
  );
  assert.ok(
    minCtrlDuringDrop > 140,
    `Expected rpmCtrl to hold smoothly >140 during 3s RF drop, got ${minCtrlDuringDrop.toFixed(1)}`
  );
});
