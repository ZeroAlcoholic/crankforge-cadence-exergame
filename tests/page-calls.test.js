import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../src/web/${f}`, import.meta.url), 'utf8');
const page = read('crankforge-grand-tour.html');
/** Methods a class file defines (the browser-only classes cannot be loaded here). */
const methods = (f) => new Set([...read(f).matchAll(/^ {2}(?:async )?([a-zA-Z_]\w*)\([^\n]*\{$/gm)].map((m) => m[1]));

// A button that calls a method nobody wrote only fails when a rider presses it.
test('every game method the page calls exists', () => {
  const owners = { '': 'game/race-game.js', audio: 'audio/audio-engine.js', adapter: 'adapters/sensor-adapter.js' };
  const calls = [...page.matchAll(/\bgame\.(?:(\w+)\.)?(\w+)\(/g)];
  assert.ok(calls.length > 5);
  for (const [text, owner = '', name] of calls) {
    assert.ok(owners[owner], `${text}: no known owner "${owner}"`);
    assert.ok(methods(owners[owner]).has(name), `${text}: not in ${owners[owner]}`);
  }
});

test('every element the page looks up by id is in it', () => {
  for (const [, id] of page.matchAll(/\$\('(\w+)'\)/g)) assert.ok(page.includes(`id="${id}"`), `#${id}`);
});
