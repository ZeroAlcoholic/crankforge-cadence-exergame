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
