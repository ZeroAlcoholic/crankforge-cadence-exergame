import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PowerUps, doubleScoreStep, powerForPickup, PICKUP_POWER, DOUBLE_SEC, NITRO_GAUGE_GAIN,
} from '../src/web/game/power-ups.js';
import { PICKUP_KINDS } from '../src/web/game/ride-events.js';
import { makeHeadlessGame, STAGES } from './support/headless-race.js';

const DT = 1 / 60;

test('every pickup kind grants a power; an unknown kind throws', () => {
  for (const kind of Object.keys(PICKUP_KINDS)) assert.ok(powerForPickup(kind), kind);
  assert.deepEqual(Object.keys(PICKUP_POWER).sort(), Object.keys(PICKUP_KINDS).sort());
  assert.throws(() => powerForPickup('coin'));
  assert.throws(() => new PowerUps().grant('nitro'), /not a timed power/);
});

test('a timed power runs out once, a refill restarts it, a used shield is gone', () => {
  const p = new PowerUps();
  p.grant('double');
  let ended = [];
  for (let t = 0; t < DOUBLE_SEC - 1; t += 1) ended.push(...p.step(1));
  assert.deepEqual(ended, []);
  p.grant('double'); // refill
  for (let i = 0; i < DOUBLE_SEC - 1; i++) ended.push(...p.step(1)); // 1 s left
  assert.deepEqual(ended, [], 'refill restarted the timer');
  ended.push(...p.step(1));
  assert.deepEqual(ended, ['double']);
  assert.equal(p.has('double'), false);

  p.grant('shield');
  assert.equal(p.consume('shield'), true);
  assert.equal(p.consume('shield'), false, 'a shield blocks only once');
});

test('double score adds each frame\'s gain once more, only while active, never a loss', () => {
  assert.equal(doubleScoreStep(1300, 1000, true), 1600);
  assert.equal(doubleScoreStep(1300, 1000, false), 1300);
  assert.equal(doubleScoreStep(900, 1000, true), 900, 'a loss is not doubled');
});

/** A started headless race with its pickup handlers reachable. */
function race() {
  const { game, toasts } = makeHeadlessGame(STAGES[0], 74);
  return { game, toasts };
}

test('a shield takes a chase catch inside the engine: no catch counted, the escape still counts', async () => {
  const { RideEvents, CHASE_MAX_CATCHES } = await import('../src/web/game/ride-events.js');
  for (const shielded of [true, false]) {
    const ev = new RideEvents({ pickups: [], chases: [{ id: 'c', kind: 'x', name: 'x', warnM: 0, startM: 10, endM: 5000 }] });
    const c = ev.chases[0];
    c.state = 'active';
    c.catches = CHASE_MAX_CATCHES - 1; // the next catch would end the chase
    c.gapM = 0.01;
    let shield = shielded;
    const out = ev.step({ distanceM: 100, worldSpeedMs: 0, dt: 0.1, running: true, useShield: () => { const s = shield; shield = false; return s; } });
    const types = out.map((e) => e.type);
    if (shielded) {
      assert.deepEqual(types, ['chase_shielded']);
      assert.equal(c.catches, CHASE_MAX_CATCHES - 1);
      assert.equal(c.state, 'active', 'a shielded hit cannot end the chase');
    } else {
      assert.deepEqual(types, ['chase_caught', 'chase_end']);
      assert.equal(c.state, 'done');
    }
  }
});

test('in the game: a shielded catch keeps FEVER and uses the shield; an unshielded one drops FEVER', async () => {
  const { stepRideEvents } = await import('../src/web/game/ride-events-feedback.js');
  for (const shielded of [true, false]) {
    const { game, toasts } = race();
    const c = game.rideEvents.chases[0];
    if (shielded) game.powerUps.grant('shield');
    game.feverTier = 3;
    c.state = 'active';
    c.gapM = 0.001;
    game.worldSpeedMs = 0;
    stepRideEvents(game, DT, 0);
    assert.equal(game.feverTier, shielded ? 3 : 1);
    assert.equal(game.powerUps.has('shield'), false);
    assert.equal(toasts.some((m) => m.includes('護盾擋下')), shielded);
  }
});

/** Run one race frame with an obstacle fail injected into the parkour result. */
function failOnce(game) {
  const real = game.parkour.step.bind(game.parkour);
  game.parkour.step = (a) => {
    game.parkour.step = real;
    const r = real(a);
    return { ...r, events: [...r.events, { type: 'fail', reason: 'barrier_crash', hazard: { id: 'h', name: 'h', style: 'rock' } }] };
  };
  game._stepRace(DT, game.pipeline.tick(0));
}

test('an obstacle fail with a shield keeps FEVER and the combo; without one it costs both', () => {
  for (const shielded of [true, false]) {
    const { game, toasts } = race();
    if (shielded) game.powerUps.grant('shield');
    game.feverTier = 3;
    game.combo = 5;
    failOnce(game);
    assert.equal(game.feverTier, shielded ? 3 : 2, `shielded=${shielded}`);
    assert.equal(game.combo, shielded ? 5 : 0, `shielded=${shielded}`);
    assert.equal(game.parkourFails, 1, 'the fail still counts and rewinds');
    assert.equal(toasts.some((m) => m.includes('撞上路障')), !shielded, 'one toast, the one that says what happened');
  }
});

test('medal doubles points for its time; paint pickup fills the nitro gauge', async () => {
  const { stepPowerUps } = await import('../src/web/game/power-up-feedback.js');
  const { stepRideEvents } = await import('../src/web/game/ride-events-feedback.js');
  const { game } = race();
  game.powerUps.grant('double');
  game._scoreMark = game.score;
  game.score += 500;
  stepPowerUps(game, DT);
  assert.equal(game.score, 1000);
  for (let t = 0; t < DOUBLE_SEC + 1; t += 1) stepPowerUps(game, 1);
  game.score += 500;
  stepPowerUps(game, DT);
  assert.equal(game.score, 1500, 'no doubling after it ran out');

  game.nitroGauge = 0.2;
  const before = game.nitroGauge;
  game.rideEvents.step = () => [{ type: 'pickup_collect', pickup: { kind: 'paint', atM: 0 } }];
  stepRideEvents(game, DT, 0);
  assert.ok(Math.abs(game.nitroGauge - Math.min(1, before + NITRO_GAUGE_GAIN)) < 1e-9, `gauge ${game.nitroGauge}`);
});

test('final stretch: once, at 70 % of the race; not before', async () => {
  const { inFinalStretch, stepFinalStretch } = await import('../src/web/game/final-stretch.js');
  assert.equal(inFinalStretch(690, 1000), false);
  assert.equal(inFinalStretch(700, 1000), true);
  assert.throws(() => inFinalStretch(1, 0));
  const { game, toasts } = race();
  const len = game.course.totalLength * game.currentStage.laps;
  game.totalDistanceM = len * 0.5;
  stepFinalStretch(game);
  assert.equal(toasts.filter((m) => m.includes('最後衝刺')).length, 0);
  game.totalDistanceM = len * 0.75;
  stepFinalStretch(game);
  stepFinalStretch(game);
  assert.equal(toasts.filter((m) => m.includes('最後衝刺')).length, 1);
});
