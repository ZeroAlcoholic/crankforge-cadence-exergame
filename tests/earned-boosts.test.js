import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeadlessGame, rideStage, STAGES, RIDERS } from './support/headless-race.js';
import { stepBoostPads, stepNitro, nitroPromptRpm, PAD_EFFORT, NITRO_FIRE_EFFORT, NITRO_FILL_SEC } from '../src/web/game/earned-boosts.js';

const DT = 1 / 60;

test('a boost pad lights only for a rider who pushes', () => {
  const { game } = makeHeadlessGame(STAGES[0], 74);
  const pad = game.boostPads[0];
  stepBoostPads(game, DT, pad.distanceM, PAD_EFFORT - 0.05);
  assert.equal(game.boostTimer, 0);
  pad.cooldown = 0;
  stepBoostPads(game, DT, pad.distanceM, PAD_EFFORT + 0.01);
  assert.ok(game.boostTimer > 0);
});

test('nitro fills only in the band, waits when full, and fires on a push', () => {
  const { game } = makeHeadlessGame(STAGES[0], 74);
  game.inTargetBand = false;
  for (let i = 0; i < 60; i++) stepNitro(game, 1, 1);
  assert.equal(game.nitroGauge, 0, 'out of the band nothing fills');
  game.inTargetBand = true;
  for (let i = 0; i < NITRO_FILL_SEC + 5; i++) stepNitro(game, 1, 1);
  assert.equal(game.nitroGauge, 1);
  assert.equal(game.nitroTimer, 0, 'a full gauge does not fire by itself');
  assert.ok(Math.abs(nitroPromptRpm(game) - 74 * NITRO_FIRE_EFFORT) < 1e-9);
  stepNitro(game, DT, NITRO_FIRE_EFFORT + 0.01);
  assert.ok(game.nitroTimer > 0);
  assert.equal(game.nitroGauge, 0);
  assert.equal(nitroPromptRpm(game), null);
});

test('on every stage a rider who follows the cues earns boosts, and a boost stays the exception', () => {
  for (const stage of STAGES) {
    const { cues } = rideStage(stage, RIDERS.attentive());
    assert.ok(cues.includes('boost_pad') && cues.includes('nitro'), `${stage.id}: ${new Set(cues).size} cue kinds`);
    const easy = rideStage(stage, RIDERS.steadyBase()).cues.filter((c) => c === 'boost_pad').length;
    assert.equal(easy, 0, `${stage.id}: baseline effort lit ${easy} pads`);
  }
});
