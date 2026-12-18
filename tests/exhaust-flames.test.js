import test from 'node:test';
import assert from 'node:assert/strict';
import { ExhaustDriver } from '../src/web/render/exhaust-flames.js';

const DT = 1 / 60;
function run(driver, input, sec) {
  const out = [];
  for (let t = 0; t < sec; t += DT) out.push(driver.step({ ...input, dt: DT }).intensity);
  return out;
}

test('no flame while cruising', () => {
  assert.ok(run(new ExhaustDriver(), {}, 5).every((x) => x === 0));
});

test('boost lights the pipes with a kick burst, nitro burns hotter and blue', () => {
  const d = new ExhaustDriver();
  const on = run(d, { boost: true }, 2);
  assert.ok(Math.max(...on.slice(0, 20)) > on[on.length - 1], 'no burst at kick-in');
  assert.ok(on[on.length - 1] > 0.6);
  const n = new ExhaustDriver();
  const nit = run(n, { nitro: true }, 2);
  assert.ok(nit[nit.length - 1] > on[on.length - 1]);
  assert.equal(n.step({ nitro: true, dt: DT }).nitro, true);
  assert.equal(d.step({ boost: true, dt: DT }).nitro, false);
});

test('ending a boost gives backfire pops, then the flame goes out', () => {
  const d = new ExhaustDriver();
  run(d, { boost: true }, 2);
  const after = run(d, {}, 2);
  let rises = 0;
  for (let i = 1; i < after.length; i++) if (after[i] > after[i - 1] + 0.05) rises++;
  assert.equal(rises, 2, 'expected two pops');
  assert.equal(after[after.length - 1], 0);
  assert.throws(() => d.step({ dt: NaN }), /non-finite/);
});
