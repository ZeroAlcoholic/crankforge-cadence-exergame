import test from 'node:test';
import assert from 'node:assert/strict';
import { StageScopedCache } from '../src/web/render/stage-scoped-cache.js';

test('switching stage releases what only the old stage used, keeps what both use', () => {
  const gone = [];
  const c = new StageScopedCache((v, k) => gone.push(k));
  c.beginStage();
  c.set('asphalt', 1); c.set('grass', 2); c.set('alpine-sky', 3);
  assert.deepEqual(c.releaseUnused(), [], 'nothing released while its own stage uses it');
  c.beginStage();
  assert.equal(c.get('asphalt'), 1, 'shared texture reused, not reloaded');
  c.set('canyon', 4); c.set('canyon-sky', 5);
  assert.deepEqual(c.releaseUnused().sort(), ['alpine-sky', 'grass']);
  assert.deepEqual(gone.sort(), ['alpine-sky', 'grass']);
  assert.equal(c.has('grass'), false);
  assert.equal(c.size, 3);
});

test('has() does not count as use; a bad dispose is refused', () => {
  const c = new StageScopedCache(() => {});
  c.set('x', 1);
  c.beginStage();
  assert.equal(c.has('x'), true);
  assert.deepEqual(c.releaseUnused(), ['x'], 'only get/set mark an entry in use');
  assert.throws(() => new StageScopedCache(null));
});
