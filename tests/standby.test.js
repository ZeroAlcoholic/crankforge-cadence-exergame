import test from 'node:test';
import assert from 'node:assert/strict';
import { Standby, STANDBY_AFTER_SEC } from '../src/web/game/standby.js';
import { FramePacer, STANDBY_FPS } from '../src/web/game/frame-pacer.js';
import { ScreenWake } from '../src/web/ui/screen-wake.js';

const S = 1000;

test('an idle screen goes to standby after the wait; just before it does not', () => {
  for (const phase of ['title', 'ready', 'paused', 'finished']) {
    const sb = new Standby();
    sb.check(0, phase);
    assert.equal(sb.check(STANDBY_AFTER_SEC * S - 1, phase), null, phase);
    assert.equal(sb.active, false);
    assert.equal(sb.check(STANDBY_AFTER_SEC * S, phase), 'sleep', phase);
    assert.equal(sb.active, true);
  }
});

test('riding never goes to standby, however long', () => {
  const sb = new Standby();
  for (let t = 0; t <= 30 * 60 * S; t += S) assert.equal(sb.check(t, 'playing'), null);
  assert.equal(sb.active, false);
});

test('pedalling, a tap or a new screen restarts the wait', () => {
  const sb = new Standby({ afterSec: 10 });
  sb.check(0, 'finished');
  sb.activity(9 * S);
  assert.equal(sb.check(15 * S, 'finished'), null, 'activity at 9 s: still awake at 15 s');
  assert.equal(sb.check(16 * S, 'title'), null, 'new screen at 16 s');
  assert.equal(sb.check(25 * S, 'title'), null);
  assert.equal(sb.check(26 * S, 'title'), 'sleep');
});

test('activity wakes from standby; activity while awake is not a wake', () => {
  const sb = new Standby({ afterSec: 1 });
  assert.equal(sb.activity(0), null);
  sb.check(0, 'title');
  sb.check(2 * S, 'title');
  assert.equal(sb.active, true);
  assert.equal(sb.activity(3 * S), 'wake');
  assert.equal(sb.active, false);
  assert.equal(sb.check(3.5 * S, 'title'), null, 'the wait starts again after waking');
  assert.throws(() => sb.check(NaN, 'title'));
  assert.throws(() => new Standby({ afterSec: 0 }));
});

test('standby runs the loop only a couple of times a second', () => {
  const p = new FramePacer();
  let n = 0;
  for (let i = 0; i < 120; i++) if (p.frameDue(i * (1000 / 60), 'standby')) n++;
  assert.equal(n, STANDBY_FPS * 2);
});

function fakeEnv() {
  const listeners = {};
  const doc = { visibilityState: 'visible', addEventListener: (t, f) => { listeners[t] = f; } };
  const held = [];
  const nav = { wakeLock: { request: async () => { const s = { released: false, ls: {}, addEventListener(t, f) { this.ls[t] = f; }, async release() { this.released = true; this.ls.release?.(); } }; held.push(s); return s; } } };
  return { doc, nav, held, listeners };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

test('the screen lock is held while wanted and released when not', async () => {
  const { doc, nav, held } = fakeEnv();
  const w = new ScreenWake({ nav, doc });
  w.set(true); await flush();
  assert.equal(held.length, 1);
  w.set(true); await flush();
  assert.equal(held.length, 1, 'no second lock while one is held');
  w.set(false); await flush();
  assert.equal(held[0].released, true, 'standby lets the screen turn off');
});

test('after the page comes back the lock is taken again only if still wanted', async () => {
  const { doc, nav, held, listeners } = fakeEnv();
  const w = new ScreenWake({ nav, doc });
  w.set(true); await flush();
  await held[0].release(); // the system drops it when the page is hidden
  listeners.visibilitychange(); await flush();
  assert.equal(held.length, 2);
  w.set(false); await flush();
  listeners.visibilitychange(); await flush();
  assert.equal(held.length, 2, 'not wanted: not taken again');
});

test('a lock granted after it stopped being wanted is released at once', async () => {
  const { doc, nav, held } = fakeEnv();
  const w = new ScreenWake({ nav, doc });
  w.set(true);
  w.set(false);
  await flush(); await flush();
  assert.equal(held[0].released, true);
});

test('a screen change during standby wakes it; the same screen stays asleep', () => {
  const sb = new Standby({ afterSec: 1 });
  sb.check(0, 'ready');
  assert.equal(sb.check(2 * S, 'ready'), 'sleep');
  assert.equal(sb.check(3 * S, 'ready'), null, 'still the same screen: stays in standby');
  assert.equal(sb.check(4 * S, 'warmup'), 'wake', 'a ride started: wake');
  assert.equal(sb.active, false);
});

import { stepStandby, noteActivity } from '../src/web/game/standby-control.js';

function fakeGame(phase) {
  const calls = [];
  return {
    calls,
    phase,
    standby: new Standby({ afterSec: 1 }),
    audio: { sleep: () => calls.push('sleep'), wake: () => calls.push('wake'), playMenuMusic: () => calls.push('menu') },
    ui: { onStandby: (on) => calls.push(on ? 'overlay on' : 'overlay off') },
  };
}

test('standby silences audio and shows the black screen; waking undoes it', () => {
  for (const [phase, music] of [['title', true], ['finished', true], ['paused', false], ['ready', true]]) {
    const g = fakeGame(phase);
    stepStandby(g, 0);
    assert.equal(stepStandby(g, 2000), true, 'frame skipped in standby');
    assert.deepEqual(g.calls, ['sleep', 'overlay on']);
    noteActivity(g, 3000, true);
    assert.deepEqual(g.calls.slice(2), music ? ['wake', 'menu', 'overlay off'] : ['wake', 'overlay off'], phase);
  }
});

test('with the screen off a turned crank does not wake the game; screen on again does', () => {
  const g = fakeGame('paused');
  stepStandby(g, 0);
  stepStandby(g, 2000);
  noteActivity(g, 3000, false);
  assert.equal(g.standby.active, true, 'hidden page: stays in standby');
  noteActivity(g, 4000, true);
  assert.equal(g.standby.active, false);
});

test('a phone without the wake lock API, or one that refuses it, keeps working', async () => {
  const doc = { visibilityState: 'visible', addEventListener() {} };
  const none = new ScreenWake({ nav: {}, doc });
  none.set(true); none.set(false);
  const warn = console.warn; const seen = []; console.warn = (...a) => seen.push(a.join(' '));
  try {
    const refused = new ScreenWake({ nav: { wakeLock: { request: async () => { throw new Error('battery saver'); } } }, doc });
    refused.set(true); await flush();
    assert.equal(refused.sentinel, null);
    assert.ok(seen.some((m) => m.includes('battery saver')), 'the refusal is reported, not swallowed');
  } finally { console.warn = warn; }
});

import { onPageHidden, onPageVisible } from '../src/web/game/standby-control.js';

test('leaving the app mid-ride pauses it and stops sound; coming back keeps it paused', () => {
  const g = fakeGame('playing');
  g.ui.onPhaseChange = (p) => g.calls.push(`phase ${p}`);
  g.audio.start = () => g.calls.push('start');
  onPageHidden(g);
  assert.equal(g.phase, 'paused');
  assert.deepEqual(g.calls, ['phase paused', 'sleep']);
  onPageVisible(g, 1000);
  assert.deepEqual(g.calls.slice(2), ['wake'], 'paused ride: no music until pedalling');
});

test('leaving the app on a menu or in the warm-up: the screen stays, its sound comes back', () => {
  for (const [phase, back] of [['title', ['wake', 'menu']], ['warmup', ['wake', 'start']], ['ready', ['wake', 'menu']]]) {
    const g = fakeGame(phase);
    g.audio.start = () => g.calls.push('start');
    onPageHidden(g);
    assert.equal(g.phase, phase, 'only a running ride is paused');
    onPageVisible(g, 1000);
    assert.deepEqual(g.calls, ['sleep', ...back], phase);
  }
});
