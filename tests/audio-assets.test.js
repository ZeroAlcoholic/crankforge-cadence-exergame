import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { STAGE_MUSIC, MENU_MUSIC, SAMPLES, musicUrl, sampleUrl, stageMusic } from '../src/web/audio/music-tracks.js';
import { FEEDBACK } from '../src/web/game/feedback-catalog.js';
import { STAGES } from '../src/web/game/stages.js';

const onDisk = (url) => `src/web/${url.replace(/^\.\//, '')}`;

test('every stage has a main and a final-stretch track, and every file is there and small enough for a phone', () => {
  for (const s of STAGES) assert.ok(STAGE_MUSIC[s.id], `${s.id} has no music`);
  assert.throws(() => stageMusic('no_such_stage'));
  const names = [MENU_MUSIC, ...Object.values(STAGE_MUSIC).flatMap((m) => [m.main, m.final])];
  for (const n of names) {
    const f = onDisk(musicUrl(n));
    assert.ok(existsSync(f), `${f} missing`);
    assert.ok(statSync(f).size < 2.5e6, `${f} too large for mobile`);
  }
  for (const n of SAMPLES) {
    const f = onDisk(sampleUrl(n));
    assert.ok(existsSync(f), `${f} missing`);
    assert.ok(statSync(f).size < 120e3, `${f} too large for a clip`);
  }
  assert.throws(() => sampleUrl('no_such_clip'));
});

test('every clip the feedback catalog names exists; every clip is used', () => {
  const used = new Set();
  for (const [key, f] of Object.entries(FEEDBACK)) {
    if (f.sample === undefined) continue;
    assert.ok(SAMPLES.includes(f.sample), `${key}: clip "${f.sample}" is not in SAMPLES`);
    used.add(f.sample);
  }
  for (const s of SAMPLES) assert.ok(used.has(s), `clip "${s}" is never played`);
});

test('every audio source and licence is written down', () => {
  const doc = readFileSync('src/web/assets/audio/SOURCES.md', 'utf8');
  const names = [MENU_MUSIC, ...Object.values(STAGE_MUSIC).flatMap((m) => [m.main, m.final]), ...SAMPLES];
  for (const n of names) assert.ok(doc.includes(`${n}.mp3`), `${n}.mp3 has no source line`);
});

