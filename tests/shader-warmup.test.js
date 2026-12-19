import test from 'node:test';
import assert from 'node:assert/strict';
import { warmUpShaders } from '../src/web/render/shader-warmup.js';

function fakeRenderer(onCompile = () => {}) {
  const r = { target: 'screen-before', compiledFor: [] };
  r.getRenderTarget = () => r.target;
  r.setRenderTarget = (t) => { r.target = t; };
  r.compile = () => { r.compiledFor.push(r.target); onCompile(); };
  return r;
}

test('shaders are compiled for the buffer the frame is drawn into', () => {
  const r = fakeRenderer();
  warmUpShaders(r, {}, {}, 'bloom-buffer');
  warmUpShaders(r, {}, {}, null);
  assert.deepEqual(r.compiledFor, ['bloom-buffer', null]);
  assert.equal(r.target, 'screen-before', 'the renderer is left drawing where it was');
});

test('the render target is restored even when the compile fails', () => {
  const r = fakeRenderer(() => { throw new Error('context lost'); });
  assert.throws(() => warmUpShaders(r, {}, {}, 'bloom-buffer'), /context lost/);
  assert.equal(r.target, 'screen-before');
});
