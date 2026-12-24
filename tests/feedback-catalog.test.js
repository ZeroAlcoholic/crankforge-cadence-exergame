import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { FEEDBACK, INTERNAL_EVENTS, playFeedback, feedbackForEvent } from '../src/web/game/feedback-catalog.js';
import { SFX_CUES, cueSteps } from '../src/web/audio/sfx-cues.js';
import { hapticPatternFor } from '../src/web/game/haptic-feedback.js';
import { KICKER_TIERS } from '../src/web/game/kicker-jumps.js';
import { PICKUP_POWER } from '../src/web/game/power-ups.js';

const ENGINES = ['parkour-physics', 'ride-events', 'kicker-jumps'];

/** Every event name an engine can emit: each quoted name in a `type:` field, ternaries too. */
function emittedTypes(file) {
  const src = readFileSync(`src/web/game/${file}.js`, 'utf8');
  const out = new Set();
  for (const m of src.matchAll(/type:\s*([^,}\n]+)/g)) {
    for (const q of m[1].matchAll(/'([a-z_]+)'/g)) out.add(q[1]);
  }
  return out;
}

// Events whose handler picks a catalog key from the event's data. Built from the game's own
// tables (tiers, pickup kinds), so a new tier or pickup kind needs a catalog entry too.
const EXPANDS = {
  kicker_launch: Object.keys(KICKER_TIERS).map((t) => `kicker_launch_${t}`),
  // A hop landing has no moment of its own: the hop cue played at takeoff and a hint follows.
  kicker_land: Object.keys(KICKER_TIERS).filter((t) => t !== 'hop').map((t) => `kicker_land_${t}`),
  pickup_collect: Object.values(PICKUP_POWER).map((p) => `pickup_${p}`),
  chase_shielded: ['shield_block'],
  chase_end: ['chase_escape', 'chase_survived'],
};

test('every event the engines emit is in the catalog', () => {
  let seen = 0;
  for (const file of ENGINES) {
    const types = emittedTypes(file);
    assert.ok(types.size > 2, `${file}: scan found too few events`);
    for (const type of types) {
      seen++;
      if (INTERNAL_EVENTS.has(type)) continue;
      for (const key of EXPANDS[type] ?? [type]) {
        assert.ok(FEEDBACK[key], `${file} emits "${type}" but the catalog has no "${key}"`);
      }
    }
  }
  assert.ok(emittedTypes('parkour-physics').has('gap_high_clear'), 'scan must read ternary event names');
  assert.ok(seen > 15);
});

test('each catalog entry has a level, a real cue and something to see; only ambient ones do not vibrate', () => {
  for (const [key, f] of Object.entries(FEEDBACK)) {
    assert.ok(SFX_CUES[f.cue], `${key}: cue "${f.cue}" is not in SFX_CUES`);
    assert.ok(['ambient', 'beat', 'peak'].includes(f.level), `${key}: level "${f.level}"`);
    if (f.level === 'ambient') assert.equal(f.haptic, undefined, `${key}: a background event must not vibrate`);
    else assert.ok(hapticPatternFor(f.haptic), `${key}: haptic "${f.haptic}" has no pattern`);
    assert.ok(f.shake > 0 || f.burst > 0 || typeof f.visual === 'string', `${key}: nothing to see`);
  }
});

test('every playFeedback name written in the game is in the catalog', () => {
  const names = new Set();
  for (const dir of ['src/web/game']) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
      for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(/playFeedback\(\w+, '([a-z_]+)'/g)) names.add(m[1]);
    }
  }
  assert.ok(names.has('nitro') && names.has('boost_pad'), 'scan found no feedback calls');
  for (const n of names) assert.ok(FEEDBACK[n], `playFeedback('${n}') has no catalog entry`);
});

test('the old shared arpeggio no longer stands in for game events', () => {
  // One arpeggio used to play for about fourteen events; events now go through playCue.
  for (const f of readdirSync('src/web/game').filter((n) => n.endsWith('.js') && n !== 'slice-game.js')) {
    const src = readFileSync(`src/web/game/${f}`, 'utf8');
    assert.ok(!/playFeverTrigger|playBarrierSmash|playSprintWarning/.test(src), `${f} still calls a shared sound directly`);
  }
});

test('cue steps use only the engine voices, and an unknown cue throws', () => {
  for (const [name, steps] of Object.entries(SFX_CUES)) {
    assert.ok(steps.length > 0, name);
    for (const st of steps) {
      assert.ok(['sfx', 'kick', 'pad', 'whoosh'].includes(st.v), `${name}: voice ${st.v}`);
      assert.ok(st.t >= 0 && st.g > 0 && st.g <= 1, `${name}: timing or gain`);
      if (st.v !== 'whoosh') assert.ok(st.n, `${name}: note missing`);
    }
  }
  assert.throws(() => cueSteps('no_such_cue'));
});

function fakeGame() {
  const calls = [];
  return {
    calls,
    audio: { playCue: (c) => calls.push(`cue:${c}`) },
    haptics: { pulse: (h) => calls.push(`buzz:${h}`) },
    prompts: { say: (text, level) => calls.push(`say:${level}:${text}`) },
    renderer: {
      triggerShake: (s) => calls.push(`shake:${s}`),
      spawnBurstAtPlayer: (n) => calls.push(`burst:${n}`),
    },
  };
}

test('playFeedback plays all parts of an entry; unknown keys throw; internal events stay quiet', () => {
  const g = fakeGame();
  playFeedback(g, 'nitro');
  assert.deepEqual(g.calls, ['cue:nitro', `shake:${FEEDBACK.nitro.shake}`, `burst:${FEEDBACK.nitro.burst}`, 'buzz:nitro']);
  assert.throws(() => playFeedback(g, 'no_such_event'), /no entry/);
  const q = fakeGame();
  feedbackForEvent(q, 'rewind_start');
  assert.deepEqual(q.calls, []);
  feedbackForEvent(q, 'fail');
  assert.ok(q.calls.includes('cue:fail'));
});

test('text goes to the prompt line at the level of its event; a background event may not speak or buzz', () => {
  const g = fakeGame();
  playFeedback(g, 'nitro', 'go');
  assert.ok(g.calls.includes('say:peak:go'));
  const a = fakeGame();
  playFeedback(a, 'gate_miss');
  assert.ok(!a.calls.some((c) => c.startsWith('buzz') || c.startsWith('say')), a.calls.join());
  assert.throws(() => playFeedback(a, 'gate_miss', 'x'), /ambient/);
});
