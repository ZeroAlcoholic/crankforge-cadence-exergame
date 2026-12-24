import test from 'node:test';
import assert from 'node:assert/strict';
import { PromptChannel, HOLD_SEC, BEAT_REST_SEC, PEAK_MAX_WAIT_SEC, notify } from '../src/web/game/prompt-channel.js';
import { rideStage, STAGES, RIDERS } from './support/headless-race.js';

function channel() {
  const shown = [];
  let t = 0;
  const ch = new PromptChannel((text) => shown.push([t, text]));
  return { ch, shown, run: (sec) => { for (let i = 0; i < sec * 60; i++) { t += 1 / 60; ch.step(1 / 60); } } };
}

test('a shown line keeps its full time: a peak waits, a beat is dropped', () => {
  const { ch, shown, run } = channel();
  ch.say('a', 'beat');
  run(0.5);
  assert.equal(ch.say('small', 'beat'), false);
  ch.say('big', 'peak');
  assert.deepEqual(shown.map((s) => s[1]), ['a'], 'the first line is not covered');
  run(HOLD_SEC);
  assert.deepEqual(shown.map((s) => s[1]), ['a', 'big']);
  assert.ok(shown[1][0] - shown[0][0] >= HOLD_SEC - 0.02);
});

test('a beat needs a rest after the last line; a peak needs only the line to be free', () => {
  const { ch, shown, run } = channel();
  ch.say('a', 'peak');
  run(HOLD_SEC + BEAT_REST_SEC - 0.1);
  assert.equal(ch.say('early', 'beat'), false);
  run(0.2);
  assert.equal(ch.say('ok', 'beat'), true);
  run(HOLD_SEC + 0.1);
  assert.equal(ch.say('peak', 'peak'), true);
  assert.deepEqual(shown.map((s) => s[1]), ['a', 'ok', 'peak']);
});

test('the newest waiting peak wins; clear() forgets it; a bad level throws', () => {
  const { ch, shown, run } = channel();
  ch.say('a', 'peak');
  ch.say('b', 'peak');
  ch.say('c', 'peak');
  run(PEAK_MAX_WAIT_SEC);
  assert.deepEqual(shown.map((s) => s[1]), ['a', 'c']);
  ch.say('d', 'peak');
  ch.say('e', 'peak');
  ch.clear();
  run(5);
  assert.equal(shown.some((s) => s[1] === 'e'), false);
  assert.throws(() => ch.say('x', 'loud'));
});

test('a system message takes its turn in a ride and shows at once elsewhere', () => {
  const out = [];
  const game = { phase: 'playing', prompts: { say: (t, l) => out.push(`line:${l}:${t}`) }, ui: { showToast: (t) => out.push(`now:${t}`) } };
  notify(game, 'a');
  game.phase = 'title';
  notify(game, 'b');
  assert.deepEqual(out, ['line:peak:a', 'now:b']);
});

// Nobody reads a sentence while pedalling hard.
test('every line shown during a ride can be read at a glance', () => {
  const MAX_CHARS = 12;
  for (const stage of STAGES) {
    for (const rider of ['attentive', 'easy85']) {
      const { toasts } = rideStage(stage, RIDERS[rider]());
      assert.ok(toasts.length > 5, `${stage.id}/${rider}: too few lines to judge`);
      for (const line of toasts) {
        const chars = [...line.replace(/\p{Extended_Pictographic}|\uFE0F|\s/gu, '')].length;
        assert.ok(chars <= MAX_CHARS, `${stage.id}: "${line}" is ${chars} characters`);
      }
    }
  }
});
