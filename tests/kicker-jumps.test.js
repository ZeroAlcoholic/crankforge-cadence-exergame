import test from 'node:test';
import assert from 'node:assert/strict';

import { STAGES, buildStageCourse } from '../src/web/game/stages.js';
import { ParkourEngine } from '../src/web/game/parkour-physics.js';
import { CRUISE_WORLD_SPEED, targetWorldSpeed } from '../src/web/game/effort-model.js';
import { blockedIntervals } from '../src/web/game/ride-events.js';
import {
  planKickers, kickerTier, KickerRun, KICKER_RAMP_M, KICKER_LIP_Y, KICKER_SPACING_M, hoopLeadM,
} from '../src/web/game/kicker-jumps.js';
import { recoveryIntervals } from '../src/web/game/course-plan.js';
import { makeHeadlessGame, rideStage, RIDERS } from './support/headless-race.js';

const DT = 1 / 60;

function planFor(stage) {
  const { game } = makeHeadlessGame(stage, 74);
  return {
    game,
    kickers: game.kickers.kickers,
    blocked: blockedIntervals({
      hazards: stage.parkourHazards, gateDistances: game.cadenceGates.map((g) => g.distanceM),
      recovery: recoveryIntervals(stage), lapLen: game.course.totalLength, laps: 1,
    }),
  };
}

for (const stage of STAGES) {
  test(`${stage.id}: kickers fill the free road and never touch obstacles, gates or pads`, () => {
    const { game, kickers, blocked } = planFor(stage);
    // No stretch longer than ~23 s at cruise without a jump, obstacle or gate (each such
    // stretch ends in an obstacle's run-up, which is itself a cue to speed up), except the
    // recovery stretches, which are empty on purpose.
    const L = game.course.totalLength;
    const marks = [
      ...kickers.map((k) => k.lipM), ...game.cadenceGates.map((g) => g.distanceM),
      ...stage.parkourHazards.filter((h) => !h.lowerOnly).flatMap((h) => [h.startM, h.endM ?? h.startM]), L,
    ].sort((a, b) => a - b);
    let prev = 0;
    const rest = (a, b) => recoveryIntervals(stage).reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
    for (const m of marks) {
      assert.ok(m - prev - rest(prev, m) <= 460, `${stage.id}: ${Math.round(m - prev)} m without a parkour moment before ${Math.round(m)}`);
      prev = m;
    }
    for (const k of kickers) {
      for (const [a, b] of blocked) {
        // ramp start .. flight end must stay outside every blocked stretch
        assert.ok(k.lipM + 45 <= a || k.lipM - KICKER_RAMP_M - 7 >= b, `${k.id} at ${k.lipM} hits [${a}, ${b}]`);
      }
      for (const p of game.boostPads) assert.ok(Math.abs(p.distanceM - k.lipM) >= 45 + KICKER_RAMP_M);
    }
    for (let i = 1; i < kickers.length; i++) assert.ok(kickers[i].lipM - kickers[i - 1].lipM >= KICKER_SPACING_M - 1);
  });
}

test('tier follows effort: easy spin hops, baseline flies, a push flies high', () => {
  assert.equal(kickerTier(0.85), 'hop');
  assert.equal(kickerTier(0.9), 'air');
  assert.equal(kickerTier(1.0), 'air');
  assert.equal(kickerTier(1.14), 'air');
  assert.equal(kickerTier(1.15), 'big');
  assert.throws(() => kickerTier(NaN));
});

/** Ride straight over one kicker at a fixed speed; return events and peak height. */
function rideOver(effortU, { worldSpeed = targetWorldSpeed(effortU), rewindAt = null } = {}) {
  const lapLen = 1000;
  const run = new KickerRun([{ id: 'k0', lipM: 200 }]);
  const pk = new ParkourEngine([], { baseWorldSpeedMs: CRUISE_WORLD_SPEED });
  let d = 150;
  let peak = 0;
  const events = [];
  let rampSeen = 0;
  let yAtHoop = null;
  const heightAt = new Map(); // lap distance (0.5 m bins) -> car height, for counterexamples
  for (let i = 0; i < 60 * 6; i++) {
    const prev = d;
    const res = pk.step({ distanceM: d, worldSpeedMs: worldSpeed, dt: DT });
    d = res.distanceM + worldSpeed * DT * res.timeScale;
    if (rewindAt !== null && prev < rewindAt && d >= rewindAt) d = 60; // teleport back
    const ev = run.step({ prevLapM: prev, lapM: d, lapLen, effortU, dt: DT, worldSpeedMs: worldSpeed, parkour: pk });
    if (ev.some((e) => e.type === 'kicker_hoop')) yAtHoop = pk.yOffset;
    events.push(...ev);
    heightAt.set(Math.round(d * 2) / 2, pk.yOffset);
    if (d > 192 && d < 200 && !pk.airborne) rampSeen = Math.max(rampSeen, pk.yOffset);
    peak = Math.max(peak, pk.yOffset);
  }
  return { events, peak, rampSeen, endY: pk.yOffset, airborne: pk.airborne, yAtHoop, heightAt };
}

test('crossing a lip launches, the car lands back on the road and the landing pays the launch tier', () => {
  const big = rideOver(1.3);
  assert.deepEqual(big.events.map((e) => `${e.type}:${e.tier}`), ['kicker_launch:big', 'kicker_hoop:big', 'kicker_land:big']);
  assert.ok(big.peak > KICKER_LIP_Y + 2.5, `big peak ${big.peak}`);
  assert.ok(big.rampSeen > KICKER_LIP_Y * 0.7, 'car climbs the ramp before the lip');
  assert.equal(big.endY, 0);
  assert.equal(big.airborne, false);

  const hop = rideOver(0.6);
  assert.deepEqual(hop.events.map((e) => e.tier), ['hop', 'hop']);
  assert.ok(hop.peak < big.peak / 2);
});

test('speed does not buy a higher tier: boost, draft or FEVER speed with easy effort still hops', () => {
  const r = rideOver(0.8, { worldSpeed: targetWorldSpeed(1.4) });
  assert.equal(r.events[0].tier, 'hop');
});

test('one jittery packet over the AIR effort does not buy a jump; the run-up average decides', () => {
  const run = new KickerRun([{ id: 'k0', lipM: 200 }]);
  const pk = new ParkourEngine([]);
  for (let i = 0; i < 120; i++) run.step({ prevLapM: 100, lapM: 100, lapLen: 1000, effortU: 0.85, dt: DT, worldSpeedMs: 20, parkour: pk });
  const ev = run.step({ prevLapM: 199, lapM: 201, lapLen: 1000, effortU: 1.3, dt: DT, worldSpeedMs: 20, parkour: pk });
  assert.equal(ev[0].tier, 'hop');
  // Held effort does count: a sustained push reaches BIG within a second or two.
  const run2 = new KickerRun([{ id: 'k0', lipM: 200 }]);
  for (let i = 0; i < 120; i++) run2.step({ prevLapM: 100, lapM: 100, lapLen: 1000, effortU: 1.3, dt: DT, worldSpeedMs: 20, parkour: pk });
  const pk2 = new ParkourEngine([]);
  assert.equal(run2.step({ prevLapM: 199, lapM: 201, lapLen: 1000, effortU: 1.3, dt: DT, worldSpeedMs: 20, parkour: pk2 })[0].tier, 'big');
});

test('a lip just past the lap line launches when the lap wraps', () => {
  const run = new KickerRun([{ id: 'k0', lipM: 3 }]);
  const pk = new ParkourEngine([]);
  const ev = run.step({ prevLapM: 998, lapM: 4, lapLen: 1000, effortU: 1.0, dt: DT, worldSpeedMs: 20, parkour: pk });
  assert.deepEqual(ev.map((e) => e.type), ['kicker_launch']);
  assert.equal(pk.airborne, true);
});

test('a rewind or teleport over a lip does not launch', () => {
  const run = new KickerRun([{ id: 'k0', lipM: 200 }]);
  const pk = new ParkourEngine([]);
  const ev = run.step({ prevLapM: 260, lapM: 120, lapLen: 1000, effortU: 1.5, dt: DT, worldSpeedMs: 20, parkour: pk });
  assert.deepEqual(ev, []);
  assert.equal(pk.airborne, false);
});

test('kickers never flatten a gap ramp the parkour engine is lifting the car on', () => {
  const run = new KickerRun([{ id: 'k0', lipM: 600 }]);
  const pk = new ParkourEngine([{ id: 'g', type: 'gap', startM: 300, endM: 330, rampLengthM: 18, rampHeightM: 2.5 }]);
  pk.step({ distanceM: 295, worldSpeedMs: 20, dt: DT });
  const lifted = pk.yOffset;
  assert.ok(lifted > 1.5);
  run.step({ prevLapM: 294, lapM: 295, lapLen: 1000, effortU: 1.0, dt: DT, worldSpeedMs: 20, parkour: pk });
  assert.equal(pk.yOffset, lifted);
});

test('real race loop: a baseline rider flies kickers and scores for them', () => {
  const r = rideStage(STAGES[0], RIDERS.steadyBase(), { maxSec: 75 });
  assert.ok(r.cues.includes('land_air'), r.cues.join());
  assert.ok(r.maxCombo >= 1);
});

test('real race loop: a rider at 85 % of baseline never earns a flying jump, on any stage', () => {
  for (const stage of STAGES) {
    const res = rideStage(stage, RIDERS.easy85(), { maxSec: 240 });
    const flies = res.cues.filter((c) => c === 'land_air' || c === 'land_big');
    assert.ok(res.cues.includes('hop'), `${stage.id}: no hop, nothing was tested`);
    assert.deepEqual(flies, [], `${stage.id}: ${flies.join(' | ')}`);
    assert.equal(res.toasts.filter((m) => m.includes('跳更高')).length, 1, `${stage.id}: hop hint once`);
  }
});

// The gold hoop hangs at the big jump's peak for the rider's own speed. It used to be placed
// for a fixed 23 m/s, so on a slow stage the car was already falling when it reached it.
test('the hoop is passed at the peak of a big jump at any speed, and only a big jump takes it', () => {
  for (const speed of [14, 18, 23, 28]) {
    const r = rideOver(1.3, { worldSpeed: speed });
    assert.ok(r.yAtHoop !== null, `${speed} m/s: hoop not taken`);
    assert.ok(r.peak - r.yAtHoop < 0.15, `${speed} m/s: car ${r.yAtHoop.toFixed(2)} m at the hoop, peak ${r.peak.toFixed(2)} m`);
  }
  for (const effort of [0.6, 1.0]) {
    assert.ok(!rideOver(effort).events.some((e) => e.type === 'kicker_hoop'), `effort ${effort} must not take the hoop`);
  }
  // Counterexample: the old fixed placement at a slow speed meets the car well below its peak.
  const slow = rideOver(1.3, { worldSpeed: 14 });
  const oldHoopM = 200 + hoopLeadM(23);
  const yOld = slow.heightAt.get(Math.round(oldHoopM * 2) / 2);
  assert.ok(slow.peak - yOld > 0.5, `old placement only ${(slow.peak - yOld).toFixed(2)} m below the peak`);
});

test('the next kicker reports where its hoop hangs for the current speed', () => {
  const run = new KickerRun([{ id: 'k0', lipM: 200 }]);
  const pk = new ParkourEngine([], { baseWorldSpeedMs: CRUISE_WORLD_SPEED });
  run.step({ prevLapM: 100, lapM: 100.3, lapLen: 1000, effortU: 1.3, dt: DT, worldSpeedMs: 16, parkour: pk });
  assert.equal(run.ahead(100.3, 1000).hoopM, 200 + hoopLeadM(16));
  assert.throws(() => hoopLeadM(NaN));
});

test('a stop or a rewind (speed 0) does not pull the next hoop back onto the lip', () => {
  const run = new KickerRun([{ id: 'k0', lipM: 200 }]);
  const pk = new ParkourEngine([], { baseWorldSpeedMs: CRUISE_WORLD_SPEED });
  run.step({ prevLapM: 100, lapM: 100.3, lapLen: 1000, effortU: 1.3, dt: DT, worldSpeedMs: 20, parkour: pk });
  run.step({ prevLapM: 100.3, lapM: 100.3, lapLen: 1000, effortU: 0, dt: DT, worldSpeedMs: 0, parkour: pk });
  assert.equal(run.ahead(100.3, 1000).hoopM, 200 + hoopLeadM(20));
});
