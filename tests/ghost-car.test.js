import test from 'node:test';
import assert from 'node:assert/strict';
import { ghostOpacity } from '../src/web/render/ghost-car.js';

test('the ghost fades when it is beside the player and is clear when apart', () => {
  assert.ok(ghostOpacity(0) < 0.1, 'beside the player it nearly vanishes');
  assert.ok(ghostOpacity(-1) < 0.1, 'just behind (next to the camera) too');
  assert.ok(ghostOpacity(30) > 0.4 && ghostOpacity(-30) > 0.4, 'apart it is clear');
  assert.ok(ghostOpacity(8) > ghostOpacity(4));
  assert.ok(ghostOpacity(30) <= 0.5, 'never solid: it must not read as a real car');
  assert.throws(() => ghostOpacity(NaN));
});
