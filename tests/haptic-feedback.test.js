import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HapticFeedback, hapticPatternFor, HAPTIC_PATTERNS } from '../src/web/game/haptic-feedback.js';
import { readFileSync } from 'node:fs';

test('Known events vibrate; unknown events and missing API do not', () => {
  const calls = [];
  const h = new HapticFeedback({ vibrate: (p) => { calls.push(p); return true; } });
  assert.equal(h.pulse('barrier_smash'), true);
  assert.deepEqual(calls[0], HAPTIC_PATTERNS.barrier_smash);
  assert.equal(h.pulse('rewind_done'), false, 'no pattern defined -> no buzz');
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
  const silent = new Set(['rewind_start', 'rewind_done', 'high_track_exit']);
  for (const t of types) {
    assert.ok(hapticPatternFor(t) || silent.has(t), `parkour event '${t}' has no haptic decision`);
  }
});
