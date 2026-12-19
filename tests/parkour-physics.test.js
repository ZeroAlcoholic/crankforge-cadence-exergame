import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeJumpArc,
  stepMudSpeed,
  ASSIST_AFTER_FAILS,
  MUD_CARRY_RATIO,
  calibrateRequiredSpeed,
  ParkourEngine,
} from '../src/web/game/parkour-physics.js';

test('Kyle Pittman jump arc satisfies exact peak height and faster descent than ascent', () => {
  const arc = computeJumpArc(5.0, 0.55, 1.8);
  assert.ok(arc.gDown > arc.gUp * 1.79);
  assert.ok(arc.timeToLand < arc.timeToPeak);
  // Kinematic check: vy0^2 / (2 * gUp) == peakHeight
  const derivedPeak = (arc.vy0 * arc.vy0) / (2 * arc.gUp);
  assert.ok(Math.abs(derivedPeak - 5.0) < 1e-6);
});

test('Mud speed decays toward a share of effort speed, and more effort always lifts it', () => {
  // Entry momentum fades but never below the carry share of the current effort speed.
  let v = 26;
  for (let i = 0; i < 600; i++) v = stepMudSpeed(v, 20, 3.4, 1 / 60);
  assert.ok(Math.abs(v - 20 * MUD_CARRY_RATIO) < 1e-6, `settles at carry share, got ${v}`);
  // A rider who slowed down in the mud recovers by pedalling harder (no runaway bogging).
  let slow = 5;
  for (let i = 0; i < 180; i++) slow = stepMudSpeed(slow, 24, 3.4, 1 / 60);
  assert.ok(slow > 5 + 10, `pedalling harder must raise mud speed, got ${slow}`);
});

test('Anti-frustration: -8 % per fail (cap -24 %) and assist after repeated fails', () => {
  const base = calibrateRequiredSpeed(20, 1.0, 0);
  assert.equal(base, 20);
  assert.ok(Math.abs(calibrateRequiredSpeed(20, 1.0, 1) - 18.4) < 1e-9);
  assert.ok(Math.abs(calibrateRequiredSpeed(20, 1.0, 2) - 16.8) < 1e-9);
  assert.equal(calibrateRequiredSpeed(20, 1.0, ASSIST_AFTER_FAILS), 0);
  assert.equal(calibrateRequiredSpeed(20, 1.0, ASSIST_AFTER_FAILS - 1) > 0, true);
});

test('Gap jump succeeds at >= threshold speed and fails + rewinds at low speed', () => {
  const gap = { id: 'g1', type: 'gap', startM: 200, endM: 232, speedMult: 1.15 };

  // 1. Fast rider clears gap cleanly
  const engFast = new ParkourEngine([gap], { baseWorldSpeedMs: 20 });
  let dist = 195;
  let speed = 25.0; // > 20 * 1.15 = 23.0
  let cleared = false;
  for (let i = 0; i < 180; i++) {
    const dt = 1 / 60;
    dist += speed * dt;
    const res = engFast.step({ distanceM: dist, worldSpeedMs: speed, dt });
    dist = res.distanceM;
    speed = res.worldSpeedMs;
    if (res.events.some((e) => e.type === 'gap_clear')) cleared = true;
  }
  assert.equal(cleared, true);
  assert.equal(engFast.state, 'running');

  // 2. Slow rider falls into gap and triggers automatic 1.5s checkpoint rewind
  const engSlow = new ParkourEngine([gap], { baseWorldSpeedMs: 20 });
  dist = 195;
  speed = 14.0; // Way below 23.0
  let fell = false;
  let rewound = false;
  for (let i = 0; i < 240; i++) {
    const dt = 1 / 60;
    if (engSlow.state === 'running') dist += speed * dt;
    const res = engSlow.step({ distanceM: dist, worldSpeedMs: speed, dt });
    dist = res.distanceM;
    if (res.events.some((e) => e.type === 'fail' && e.reason === 'fell_in_gap')) fell = true;
    if (res.events.some((e) => e.type === 'rewind_done')) rewound = true;
  }
  assert.equal(fell, true);
  assert.equal(rewound, true);
  assert.ok(dist < 100, `Expected rewind back to ~65m checkpoint, got ${dist}`);
});

test('Breakable barrier smashes with 65ms hitstop when fast, crashes when slow', () => {
  const b = { id: 'b1', type: 'barrier', startM: 300, speedMult: 1.1 };

  const engFast = new ParkourEngine([b], { baseWorldSpeedMs: 20 });
  const rFast = engFast.step({ distanceM: 300, worldSpeedMs: 24, dt: 1 / 60 });
  assert.ok(rFast.events.some((e) => e.type === 'barrier_smash'));
  assert.ok(engFast.hitStopSec >= 0.06);

  const engSlow = new ParkourEngine([b], { baseWorldSpeedMs: 20 });
  const rSlow = engSlow.step({ distanceM: 300, worldSpeedMs: 16, dt: 1 / 60 });
  assert.ok(rSlow.events.some((e) => e.type === 'fail' && e.reason === 'barrier_crash'));
  assert.equal(engSlow.state, 'failing');
});

test('Mud: low effort gets stuck, baseline effort gets through', () => {
  const mud = { id: 'm1', type: 'mud', startM: 500, endM: 600, severity: 3.6 };
  const eng = new ParkourEngine([mud], { baseWorldSpeedMs: 18.2 });
  let dist = 502;
  let speed = 5.0; // Too slow entering mud
  let stuck = false;
  for (let i = 0; i < 200; i++) {
    const dt = 1 / 60;
    const res = eng.step({ distanceM: dist, worldSpeedMs: speed, dt });
    dist = res.distanceM + res.worldSpeedMs * dt;
    speed = res.worldSpeedMs;
    if (res.events.some((e) => e.type === 'fail' && e.reason === 'stuck_in_mud')) {
      stuck = true;
      break;
    }
  }
  assert.equal(stuck, true, 'Expected slow mud entry to stall and trigger stuck_in_mud');

  // Rider at baseline effort speed (= baseWorldSpeedMs) crosses the same pit.
  const eng2 = new ParkourEngine([{ ...mud }], { baseWorldSpeedMs: 18.2 });
  let d2 = 495;
  let cleared = false;
  for (let i = 0; i < 1200 && !cleared; i++) {
    const dt = 1 / 60;
    const res = eng2.step({ distanceM: d2, worldSpeedMs: 18.2, dt });
    assert.ok(!res.events.some((e) => e.type === 'fail'), 'baseline effort must not get stuck');
    d2 = res.distanceM + res.worldSpeedMs * dt;
    if (res.events.some((e) => e.type === 'mud_clear')) cleared = true;
  }
  assert.equal(cleared, true);
});

test('High-speed launch onto Sonic High-Track gap lands cleanly on elevated skybridge', () => {
  const gap = {
    id: 'g_high', type: 'gap', startM: 1150, endM: 1182,
    rampLengthM: 18, rampHeightM: 2.4,
    speedMult: 1.10, highMult: 1.24, hasHighTrack: true, highTrackY: 4.5, highTrackEndM: 1360,
  };
  const eng = new ParkourEngine([gap], { baseWorldSpeedMs: 18.2 });
  let dist = 1140;
  let speed = 24.5; // > 18.2 * 1.24 = 22.57
  let highCleared = false;
  for (let i = 0; i < 200; i++) {
    const dt = 1 / 60;
    const res = eng.step({ distanceM: dist, worldSpeedMs: speed, dt });
    dist = res.distanceM + res.worldSpeedMs * dt * res.timeScale;
    speed = res.worldSpeedMs;
    if (res.events.some((e) => e.type === 'gap_high_clear')) {
      highCleared = true;
      break;
    }
  }
  assert.equal(highCleared, true);
  assert.equal(eng.onHighTrack, true);
  assert.equal(eng.yOffset, 4.5);
});

test('Uphill slope compensation relaxes required speed fairly on steep climbs', () => {
  const flatReq = calibrateRequiredSpeed(18.2, 1.15, 0, 0);
  const uphillReq = calibrateRequiredSpeed(18.2, 1.15, 0, 0.07);
  assert.ok(uphillReq < flatReq && uphillReq >= flatReq * 0.9);
});

// --- Jump feel: the landing point follows the actual launch speed ---
import { highTrackDeckY, LANDING_MARGIN_M, HIGH_APEX_CLEARANCE_M } from '../src/web/game/parkour-physics.js';

function flyGap(gap, speed, { base = 20, maxSteps = 900 } = {}) {
  const eng = new ParkourEngine([gap], { baseWorldSpeedMs: base });
  let d = gap.startM - 25;
  const track = [];
  let landedAt = null, landedHigh = false, failed = false, maxY = 0;
  for (let i = 0; i < maxSteps; i++) {
    const dt = 1 / 60;
    const res = eng.step({ distanceM: d, worldSpeedMs: speed, dt });
    if (res.events.some((e) => e.type === 'fail')) { failed = true; break; }
    const ev = res.events.find((e) => e.type === 'gap_clear' || e.type === 'gap_high_clear');
    if (ev && landedAt === null) { landedAt = res.distanceM; landedHigh = ev.type === 'gap_high_clear'; }
    if (res.airborne) maxY = Math.max(maxY, res.yOffset);
    track.push([res.distanceM, res.yOffset]);
    d = res.distanceM + speed * dt * res.timeScale;
  }
  return { landedAt, landedHigh, failed, maxY, track };
}

test('Fast clearing jump lands just past the far edge, not far beyond it', () => {
  const gap = { id: 'g', type: 'gap', startM: 300, endM: 338, rampLengthM: 20, rampHeightM: 2.8, speedMult: 1.0 };
  for (const speed of [21, 26, 32]) {
    const r = flyGap(gap, speed);
    assert.equal(r.failed, false, `speed ${speed} should clear`);
    assert.ok(r.landedAt >= gap.endM - 1.5 && r.landedAt <= gap.endM + LANDING_MARGIN_M + 2,
      `speed ${speed}: landed at ${r.landedAt?.toFixed(1)}`);
  }
  // Too slow still comes down inside the gap.
  assert.equal(flyGap(gap, 15).failed, true);
});

test('High route: hop onto the deck, ride it, then roll down a ramp onto the road', () => {
  const gap = {
    id: 'gh', type: 'gap', startM: 920, endM: 958, rampLengthM: 20, rampHeightM: 2.8,
    speedMult: 1.0, highMult: 1.14, hasHighTrack: true, highTrackY: 4.8, highTrackEndM: 1140,
  };
  const r = flyGap(gap, 30, { maxSteps: 1200 });
  assert.equal(r.landedHigh, true);
  assert.ok(r.landedAt <= gap.endM + LANDING_MARGIN_M + 2, `landed at ${r.landedAt}`);
  assert.ok(r.maxY <= gap.highTrackY + HIGH_APEX_CLEARANCE_M + 0.2, `apex ${r.maxY.toFixed(2)} flies over the deck`);
  // After landing: height equals the drawn deck profile and never drops abruptly.
  const after = r.track.filter(([d]) => d > r.landedAt + 0.5 && d < gap.highTrackEndM + 20);
  let maxStep = 0;
  for (let i = 1; i < after.length; i++) {
    const [d, y] = after[i];
    assert.ok(Math.abs(y - highTrackDeckY(gap, d)) < 1e-6 || d >= gap.highTrackEndM, `off-deck at ${d}`);
    maxStep = Math.max(maxStep, Math.abs(y - after[i - 1][1]) / Math.max(1e-6, d - after[i - 1][0]));
  }
  assert.ok(maxStep < 0.2, `descent too steep: ${maxStep.toFixed(2)} m/m`);
  assert.equal(after[after.length - 1][1], 0, 'back on the road');
  // Not fast enough for the high route -> normal landing on the road.
  const low = flyGap(gap, 21);
  assert.equal(low.landedHigh, false);
  assert.equal(low.failed, false);
});

test('Assist after repeated fails never hands out the high route', () => {
  const gap = {
    id: 'ga', type: 'gap', startM: 300, endM: 338, rampLengthM: 20, rampHeightM: 2.8,
    speedMult: 1.0, highMult: 1.14, hasHighTrack: true, highTrackY: 4.8, highTrackEndM: 500,
  };
  const eng = new ParkourEngine([gap], { baseWorldSpeedMs: 20 });
  eng.hazards[0].failedCount = 5; // assist active
  let d = 270, high = false, cleared = false;
  for (let i = 0; i < 600 && !cleared; i++) {
    const res = eng.step({ distanceM: d, worldSpeedMs: 12, dt: 1 / 60 });
    if (res.events.some((e) => e.type === 'gap_high_clear')) high = true;
    if (res.events.some((e) => e.type === 'gap_clear' || e.type === 'gap_high_clear')) cleared = true;
    d = res.distanceM + 12 * (1 / 60) * res.timeScale;
  }
  assert.equal(cleared, true, 'assist lets the rider across');
  assert.equal(high, false, 'but only on the normal route');
});

// --- High-route state must not leak across a failure, and skipped lower hazards give nothing ---
function highGapWithMud() {
  return [
    { id: 'gh', type: 'gap', startM: 300, endM: 338, rampLengthM: 20, rampHeightM: 2.8, speedMult: 1.0,
      highMult: 1.14, hasHighTrack: true, highTrackY: 4.8, highTrackEndM: 520 },
    { id: 'mu', type: 'mud', startM: 400, endM: 440, speedMult: 0.9, lowerOnly: true },
  ];
}

function drive(eng, startD, speedFn, steps) {
  let d = startD;
  const evs = [];
  const ys = [];
  for (let i = 0; i < steps; i++) {
    const v = speedFn(d, i);
    const r = eng.step({ distanceM: d, worldSpeedMs: v, dt: 1 / 60 });
    for (const e of r.events) evs.push({ ...e, d: r.distanceM });
    ys.push([r.distanceM, r.yOffset, r.onHighTrack]);
    d = r.distanceM + v * (1 / 60) * r.timeScale;
  }
  return { evs, ys, d };
}

test('High route: skipped lower-road mud gives no clear event; deck has no dip at the landing edge', () => {
  const eng = new ParkourEngine(highGapWithMud(), { baseWorldSpeedMs: 20 });
  const { evs, ys } = drive(eng, 270, () => 30, 900);
  assert.ok(evs.some((e) => e.type === 'gap_high_clear'));
  assert.equal(evs.filter((e) => e.type === 'mud_clear').length, 0, 'mud under the bridge was skipped, not beaten');
  assert.equal(eng.hazards[1].cleared, true, 'and it is settled, so it never fires later');
  const landIdx = ys.findIndex(([, , high], i) => i > 0 && high && ys[i - 1][1] !== ys[i][1] && ys[i][1] === 4.8);
  const after = ys.slice(Math.max(0, landIdx), landIdx + 30);
  assert.ok(after.every(([, y]) => y > 4), 'no one-frame drop to the road right after landing');
});

test('High route chosen, then rider stops mid-air: fail resets the route; retry on the low road scores a low clear', () => {
  const eng = new ParkourEngine(highGapWithMud(), { baseWorldSpeedMs: 20 });
  // Fast to the lip, then nearly stop in the air -> falls into the gap.
  const first = drive(eng, 270, (d) => (d < 306 ? 30 : 2), 400);
  assert.ok(first.evs.some((e) => e.type === 'jump_launch' && e.high), 'high route was chosen at launch');
  assert.ok(first.evs.some((e) => e.type === 'fail' && e.reason === 'fell_in_gap'), 'falls in');
  assert.equal(eng.onHighTrack, false);
  // Wait out the rewind, then retry at a speed that clears only the low route.
  const second = drive(eng, first.d, () => 21, 900);
  assert.ok(second.evs.some((e) => e.type === 'gap_clear'), 'low clear on retry');
  assert.equal(second.evs.filter((e) => e.type === 'gap_high_clear').length, 0, 'never pulled onto the deck');
});

// An obstacle prompt is a promise: green must still hold when the rider gets there.
test('obstacle prompt: a boost that ends before the obstacle does not make it ready', async () => {
  const { speedOnArrival, boostMultiplier } = await import('../src/web/game/boost-speed.js');
  const base = 20;
  const boosted = base * boostMultiplier(1.0, 0);
  // 60 m at ~23 m/s is ~2.6 s away: a 1 s boost is gone by then.
  assert.equal(speedOnArrival(boosted, 60, 1.0, 0), base);
  // 10 m is ~0.4 s away: the boost still counts.
  assert.equal(speedOnArrival(boosted, 10, 1.0, 0), boosted);
  assert.equal(speedOnArrival(base * boostMultiplier(0, 6), 60, 0, 6), base * boostMultiplier(0, 6), 'long nitro counts');
  assert.equal(speedOnArrival(0, 60, 1, 1), 0);

  const pk = new ParkourEngine([{ id: 'b', type: 'barrier', startM: 300, endM: 304, speedMult: 1.12 }], { baseWorldSpeedMs: base });
  const now = pk.getTelegraph(240, boosted, 0);
  const honest = pk.getTelegraph(240, boosted, 0, (a) => speedOnArrival(boosted, a, 1.0, 0));
  assert.equal(now.isReady, true, 'counterexample: judged on the speed of now it looks ready');
  assert.equal(honest.isReady, false, 'judged on arrival speed it is not');
  assert.throws(() => pk.getTelegraph(240, boosted, 0, () => NaN));
});
