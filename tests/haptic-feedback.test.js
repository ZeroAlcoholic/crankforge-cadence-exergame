import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HapticFeedback, hapticPatternFor, HAPTIC_PATTERNS } from '../src/web/game/haptic-feedback.js';
import { readFileSync, readdirSync } from 'node:fs';
import { FEEDBACK, INTERNAL_EVENTS } from '../src/web/game/feedback-catalog.js';

test('Known events vibrate; unknown events and missing API do not', () => {
  const calls = [];
  const h = new HapticFeedback({ vibrate: (p) => { calls.push(p); return true; } });
  assert.equal(h.pulse('barrier_smash'), true);
  assert.deepEqual(calls[0], HAPTIC_PATTERNS.barrier_smash);
  assert.equal(h.pulse('no_such_event'), false, 'no pattern defined -> no buzz');
  assert.equal(hapticPatternFor('toString'), null, 'prototype keys are not patterns');
  assert.equal(calls.length, 1);

  assert.equal(new HapticFeedback(undefined).pulse('fail'), false);
  assert.equal(new HapticFeedback({}).pulse('fail'), false);
  assert.equal(new HapticFeedback({ vibrate: () => false }).pulse('fail'), false, 'blocked by browser');
});

test('Failure feels different from success', () => {
  const total = (p) => p.reduce((a, b) => a + b, 0);
  assert.ok(total(HAPTIC_PATTERNS.fail) > total(HAPTIC_PATTERNS.gap_clear) * 3);
});

// Every parkour event type the physics engine can emit must have a deliberate haptic decision:
// either a pattern, or listing here as intentionally silent.
test('Every parkour event type is covered', () => {
  const src = readFileSync('src/web/game/parkour-physics.js', 'utf8');
  const types = new Set([...src.matchAll(/type:\s*'([a-z_]+)'/g)].map((m) => m[1]));
  for (const t of types) {
    assert.ok(hapticPatternFor(t) || INTERNAL_EVENTS.has(t) || FEEDBACK[t]?.level === 'ambient', `parkour event '${t}' has no haptic decision`);
  }
});

// A pulse name with no pattern would silently do nothing on the bike: both the literal
// pulse('name') calls and every haptic the feedback catalog names.
test('Every haptic name the game uses has a pattern', () => {
  const dir = 'src/web/game';
  const names = new Set();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(/haptics\.pulse\('([a-z_]+)'\)/g)) names.add(m[1]);
  }
  for (const f of Object.values(FEEDBACK)) if (f.level !== 'ambient') names.add(f.haptic);
  assert.ok(names.has('chase_caught') && names.has('pickup_collect'), 'scan found no ride-event pulses');
  for (const n of names) assert.ok(hapticPatternFor(n), `pulse('${n}') has no pattern`);
});
