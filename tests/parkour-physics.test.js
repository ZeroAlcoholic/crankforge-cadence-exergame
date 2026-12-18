import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeJumpArc,
  computeMudDragAccel,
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

test('Mud drag is nonlinearly stickier at low speed than high entry speed', () => {
  const slowDrag = computeMudDragAccel(3.0, 3.2);
  const fastDrag = computeMudDragAccel(24.0, 3.2);
  assert.ok(slowDrag > fastDrag * 2.0, `Expected slowDrag (${slowDrag}) > 2x fastDrag (${fastDrag})`);
});

test('Anti-frustration DDA discounts threshold after 2 consecutive fails, capped at 15%', () => {
  const base = calibrateRequiredSpeed(20, 1.2, 0);
  const fail1 = calibrateRequiredSpeed(20, 1.2, 1);
  const fail2 = calibrateRequiredSpeed(20, 1.2, 2);
  const fail10 = calibrateRequiredSpeed(20, 1.2, 10);
  assert.equal(base, fail1);
  assert.ok(Math.abs(fail2 - base * 0.95) < 1e-6);
  assert.ok(Math.abs(fail10 - base * 0.85) < 1e-6);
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

test('Slow entry into mud pit truly bogs down to stuck_in_mud fail and rewinds', () => {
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
  assert.ok(uphillReq < flatReq && uphillReq >= flatReq * 0.82);
});
