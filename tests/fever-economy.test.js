import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeadlessGame, STAGES } from './support/headless-race.js';
import { startFever, stepFever, raiseFever, restFever, PEAK_SEC, FILL_SEC, STEADY_EFFORT, MAX_TIER } from '../src/web/game/fever-economy.js';

function ride(game, sec, { inBand, u, running = true }) {
  const tiers = [];
  game.inTargetBand = inBand;
  for (let i = 0; i < sec * 10; i++) {
    stepFever(game, { dt: 0.1, rpm: u * 74, effortU: u, running });
    tiers.push(game.feverTier);
  }
  return tiers;
}
const fresh = () => { const { game } = makeHeadlessGame(STAGES[0], 74); startFever(game); return game; };

test('holding the band climbs to 4x, which ends by itself and must be earned again', () => {
  const g = fresh();
  const climb = FILL_SEC[1] + FILL_SEC[2] + FILL_SEC[3];
  const tiers = ride(g, climb + PEAK_SEC * 2, { inBand: true, u: 1 });
  const at4 = tiers.filter((t) => t === MAX_TIER).length / 10;
  assert.ok(Math.abs(at4 - PEAK_SEC) < 0.5, `4x lasted ${at4} s`);
  assert.equal(tiers.at(-1), 3, 'falls back to 3x, not to nothing');
});

test('steady pedalling under the band reaches and holds 2x, no more; below that it earns nothing', () => {
  const g = fresh();
  const tiers = ride(g, 120, { inBand: false, u: STEADY_EFFORT + 0.05 });
  assert.equal(Math.max(...tiers), 2);
  assert.equal(tiers.at(-1), 2);
  const lazy = fresh();
  assert.equal(Math.max(...ride(lazy, 120, { inBand: false, u: STEADY_EFFORT - 0.05 })), 1);
});

test('out of the band 3x drops to 2x; a stopped rider drops to 1x; nothing fills during a rewind', () => {
  const g = fresh();
  raiseFever(g); raiseFever(g);
  assert.equal(ride(g, 20, { inBand: false, u: 0.8 }).at(-1), 2);
  assert.equal(ride(g, 20, { inBand: false, u: 0.4 }).at(-1), 1);
  assert.equal(ride(g, 60, { inBand: true, u: 1, running: false }).at(-1), 1);
});

test('a gate at 4x does not extend the peak; a recovery stretch ends it', () => {
  const g = fresh();
  while (raiseFever(g));
  g.feverCharge = 0.4;
  assert.equal(raiseFever(g), false);
  assert.equal(g.feverCharge, 0.4);
  restFever(g);
  assert.equal(g.feverTier, 3);
});
