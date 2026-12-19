import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { castsCarShadow, ghostKeepsPart, ghostDepthPart } from '../src/web/render/car-parts.js';
import { FramePacer, IDLE_FPS } from '../src/web/game/frame-pacer.js';

test('car shadow comes from the body, glass and tyres, never the cabin', () => {
  for (const n of ['body', 'glass', 'tire', 'tire_1', 'tire_3']) assert.equal(castsCarShadow(n), true, n);
  for (const n of ['interior_light', 'leather', 'steering_leather', 'brakes', 'brake_2', 'chrome', '', undefined]) assert.equal(castsCarShadow(n), false, n);
});

test('ghost keeps the outer shape; depth comes from the shell', () => {
  for (const n of ['body', 'glass', 'tire_2', 'rim_fl', 'rim_rr']) assert.equal(ghostKeepsPart(n), true, n);
  for (const n of ['interior_dark', 'carpet', 'brakes', 'wheel_1', 'steering_carbon', 'rim_xx', '']) assert.equal(ghostKeepsPart(n), false, n);
  assert.equal(ghostDepthPart('body'), true);
  assert.equal(ghostDepthPart('tire'), false);
});

/** Frames the loop runs in `sec` of a 60 Hz screen. */
function framesRun(phase, sec = 2) {
  const p = new FramePacer();
  let n = 0;
  for (let i = 0; i < 60 * sec; i++) if (p.frameDue(i * (1000 / 60), phase)) n++;
  return n;
}

test('riding runs every frame; title, pause and summary run at the idle rate', () => {
  assert.equal(framesRun('playing'), 120);
  assert.equal(framesRun('warmup'), 120);
  for (const phase of ['title', 'paused', 'finished']) {
    assert.equal(framesRun(phase), IDLE_FPS * 2, phase);
  }
  assert.throws(() => new FramePacer().frameDue(NaN, 'title'));
});

test('HUD is rewritten 15 times a second on a 60 Hz screen, not every frame', () => {
  const p = new FramePacer();
  let n = 0;
  for (let i = 0; i < 60; i++) if (p.hudDue(i * (1000 / 60))) n++;
  assert.equal(n, 15);
});

test('unknown phases fail loudly; idle frames may step 75 ms, riding frames 50 ms', () => {
  const p = new FramePacer();
  assert.throws(() => p.frameDue(0, 'countdown'), /unknown game phase/);
  assert.throws(() => p.maxDtSec('countdown'), /unknown game phase/);
  assert.equal(p.maxDtSec('playing'), 0.05);
  assert.ok(p.maxDtSec('finished') > 1 / IDLE_FPS, 'an idle frame on time is not cut short');
});

/**
 * Mesh names as GLTFLoader gives them, read from the model file itself: node names of nodes
 * that carry a mesh, with the loader's `_N` suffix on repeats.
 */
function carMeshNames() {
  const buf = fs.readFileSync(new URL('../src/web/assets/models/hero_supercar.glb', import.meta.url));
  assert.equal(buf.toString('ascii', 0, 4), 'glTF');
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const seen = new Map();
  const names = [];
  for (const n of gltf.nodes) {
    if (n.mesh === undefined) continue;
    const base = (n.name || '').replace(/[[\]\.:\/]/g, '').replace(/\s/g, '_');
    const k = seen.get(base) || 0;
    seen.set(base, k + 1);
    names.push(k ? `${base}_${k}` : base);
  }
  return names;
}

test('the rules pick the right parts of the real car model', () => {
  const names = carMeshNames();
  const shadow = names.filter(castsCarShadow);
  assert.ok(shadow.includes('body'), `body casts a shadow: ${shadow}`);
  assert.equal(shadow.filter((n) => n.startsWith('tire')).length, 4, `four tyres cast a shadow: ${shadow}`);
  const ghost = names.filter(ghostKeepsPart);
  assert.ok(ghost.includes('body') && ghost.includes('glass'), `ghost has a shell: ${ghost}`);
  assert.equal(ghost.filter((n) => n.startsWith('rim_')).length, 4);
  for (const n of names.filter((x) => /interior|leather|steering|carpet|brake/.test(x))) {
    assert.equal(castsCarShadow(n) || ghostKeepsPart(n), false, `cabin part ${n} stays out of the extra passes`);
  }
  assert.ok(names.length > shadow.length * 4, 'most of the model is left out of the shadow pass');
});
