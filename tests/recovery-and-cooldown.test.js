import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeadlessGame, STAGES } from './support/headless-race.js';
import { buildStageCourse } from '../src/web/game/stages.js';
import { recoveryIntervals, recoveryDriveRpm } from '../src/web/game/course-plan.js';
import { CRUISE_WORLD_SPEED } from '../src/web/game/effort-model.js';
import { COOLDOWN_SEC, cooldownDue, startCooldown, stepCooldown, finishCooldown, nextStepLabel } from '../src/web/game/cooldown.js';
import { easeFor, EASE_FLOOR, startFatigueAssist, stepFatigueAssist } from '../src/web/game/fatigue-assist.js';
import { ParkourEngine } from '../src/web/game/parkour-physics.js';
import { stepFinalStretch } from '../src/web/game/final-stretch.js';

const DT = 1 / 60;

for (const stage of STAGES) {
  test(`${stage.id}: two recovery stretches with nothing on them`, () => {
    const { game } = makeHeadlessGame(stage, 74);
    const rests = recoveryIntervals(stage);
    assert.ok(rests.length >= 2);
    for (const [a, b] of rests) {
      assert.ok((b - a) / CRUISE_WORLD_SPEED >= 20, 'long enough at cruise speed');
      const on = (m) => m >= a && m < b;
      const things = [
        ...game.boostPads, ...game.energyRings, ...game.cadenceGates,
      ].map((e) => e.distanceM).concat(
        game.kickers.kickers.map((k) => k.lipM), stage.parkourHazards.map((h) => h.startM), stage.sprintsM,
        game.rideEvents.pickups.flatMap((p) => [p.spawnAtM, p.atM]), game.rideEvents.chases.flatMap((c) => [c.startM, c.endM]),
      );
      for (const m of things) assert.ok(!on(m), `something at ${m} m on the rest [${a}, ${b}]`);
      const seg = buildStageCourse(stage).sampleAtDistance((a + b) / 2).segment;
      assert.equal(seg.recovery, true);
      assert.ok(seg.targetBand[1] < 1, 'asks for less than the baseline');
    }
  });
}

test('the final-stretch call waits until the rider is off the recovery stretch', () => {
  const { game } = makeHeadlessGame(STAGES[0], 74);
  game.totalDistanceM = game.course.totalLength * 0.75;
  game.recovery = true;
  stepFinalStretch(game);
  assert.equal(game._finalStretch, false);
  game.recovery = false;
  stepFinalStretch(game);
  assert.equal(game._finalStretch, true);
});

test('resting costs no time: any spinning cadence drives the car near the baseline, a stop does not', () => {
  assert.ok(recoveryDriveRpm(45, 74) > 74 * 0.9);
  assert.equal(recoveryDriveRpm(110, 74), recoveryDriveRpm(45, 74), 'and pushing there gains nothing');
  assert.equal(recoveryDriveRpm(0, 74), 0);
});

function finishedOn(stage) {
  const { game } = makeHeadlessGame(stage, 74);
  game.stageId = stage.id;
  game.phase = 'finished';
  game.session.armAutoContinue();
  return game;
}

test('after the last stage auto-continue leads into the cool-down, and from there into stage 1', async () => {
  const game = finishedOn(STAGES.at(-1));
  assert.match(nextStepLabel(game), /收操/);
  let fired = false;
  for (let i = 0; i < 60 * 20 && !fired; i++) fired = game.session.tickSummary({ rpm: 60, dt: DT }).fire;
  assert.ok(fired);
  await game.advanceToNextStageAndPlay();
  assert.equal(game.phase, 'cooldown');
  const snap = { rpmCtrl: 50, rpmHud: 50 };
  for (let i = 0; i < 60 * 5; i++) stepCooldown(game, DT, { rpmCtrl: 0, rpmHud: 0 });
  assert.ok(Math.abs(game.cooldownLeftSec - COOLDOWN_SEC) < 1e-9, 'a stop holds the clock');
  for (let i = 0; i < 60 * (COOLDOWN_SEC + 1) && game.phase === 'cooldown'; i++) stepCooldown(game, DT, snap);
  assert.equal(game.phase, 'finished');
  assert.equal(cooldownDue(game), false, 'one cool-down per tour');
  assert.ok(game.session.countdown > 0, 'auto-continue is armed again');
  assert.equal(nextStepLabel(game), STAGES[0].name);
  await game.advanceToNextStageAndPlay();
  assert.equal(game.phase, 'playing');
  assert.equal(game.stageId, STAGES[0].id);
});

test('no cool-down after the earlier stages; skipping one goes back to the summary', () => {
  assert.equal(cooldownDue(finishedOn(STAGES[0])), false);
  const game = finishedOn(STAGES.at(-1));
  startCooldown(game);
  game.skipWarmup();
  assert.equal(game.phase, 'finished');
  finishCooldown(game); // outside a cool-down it does nothing
  assert.equal(game.phase, 'finished');
});

test('fatigue eases demands, never below the floor, and answers only a lasting drop', () => {
  assert.equal(easeFor(1), 1);
  assert.equal(easeFor(0.3), EASE_FLOOR);
  assert.throws(() => easeFor(NaN));
  const { game } = makeHeadlessGame(STAGES[0], 74);
  startFatigueAssist(game);
  const run = (sec, u) => { for (let i = 0; i < sec * 60; i++) stepFatigueAssist(game, DT, u); };
  run(5, 0.8);
  assert.ok(game.effortEase > 0.97, `five easy seconds gave ${game.effortEase}`);
  run(120, 0.8);
  assert.ok(game.effortEase < 0.9);
  assert.equal(game.profile.rpmBase, 74, 'the baseline is not touched');
  const held = game.effortEase;
  game.recovery = true;
  run(60, 0.6);
  assert.equal(game.effortEase, held, 'resting where the game asks for rest is not tiredness');
  game.recovery = false;
  run(200, 1);
  assert.equal(game.effortEase, 1, 'a rider who recovers gets the full course back');
});

test('the assist lowers the normal obstacle demand but not the high route', () => {
  const pk = new ParkourEngine([{ id: 'g', type: 'gap', startM: 100, endM: 130, speedMult: 1, highMult: 1.1 }]);
  const full = pk.getTelegraph(20, 20);
  pk.effortEase = 0.85;
  const eased = pk.getTelegraph(20, 20);
  assert.ok(Math.abs(eased.reqSpeedMs - full.reqSpeedMs * 0.85) < 1e-9);
  assert.equal(eased.highSpeedMs, full.highSpeedMs);
});

test('following the recovery call does not lower the measured cruise cadence; a sprint is over before the rest', () => {
  for (const stage of STAGES) {
    const { game } = makeHeadlessGame(stage, 74);
    let overlap = 0;
    for (let i = 0; i < 60 * 400 && game.phase === 'playing'; i++) {
      const rpm = game.recovery ? 50 : game.rehitActive ? 111 : 74;
      game._stepRace(DT, { rpmCtrl: rpm, rpmHud: rpm });
      if (game.recovery && game.rehitActive) overlap += 1;
    }
    assert.ok(game._cruiseRpmSamples > 0);
    const mean = game._cruiseRpmSum / game._cruiseRpmSamples;
    assert.ok(mean > 73.5, `${stage.id}: cruise mean ${mean.toFixed(1)}`);
    assert.equal(overlap, 0);
  }
});

test('the cool-down panel is told when the sensor is lost', () => {
  const game = finishedOn(STAGES.at(-1));
  startCooldown(game);
  let shown = null;
  game.ui = { onCooldown: (c) => { shown = c; } };
  game.adapter = { mode: 'ble', bleConnected: false, reconnecting: false };
  stepCooldown(game, DT, { rpmCtrl: 0, rpmHud: 0 });
  assert.deepEqual([shown.mode, shown.bleConnected, shown.bleReconnecting], ['ble', false, false]);
});
