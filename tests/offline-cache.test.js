import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, assetPath, storedAssetIsCurrent, parseRange, MANIFEST_FILE } from '../src/web/offline/cache-policy.js';
import { buildAssetManifest } from '../scripts/asset-manifest-build.mjs';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/web');
const SCOPE = 'https://x.github.io/game/';

test('the committed fingerprint list matches the asset files (run scripts/gen-asset-manifest.mjs)', () => {
  const committed = JSON.parse(fs.readFileSync(path.join(web, MANIFEST_FILE), 'utf8'));
  assert.deepEqual(committed, buildAssetManifest(web));
  assert.ok(Object.keys(committed.files).length > 50);
});

test('requests are sorted into asset, library, code and pass', () => {
  assert.equal(classify('GET', `${SCOPE}assets/env/stage1_alpine.hdr`, SCOPE), 'asset');
  assert.equal(classify('GET', `${SCOPE}assets/audio/music/alpine-main.mp3?x=1`, SCOPE), 'asset');
  assert.equal(classify('GET', `${SCOPE}crankforge-grand-tour.html`, SCOPE), 'code');
  assert.equal(classify('GET', `${SCOPE}game/race-game.js`, SCOPE), 'code');
  assert.equal(classify('GET', `${SCOPE}${MANIFEST_FILE}`, SCOPE), 'code', 'the list itself is always fetched fresh');
  assert.equal(classify('GET', 'https://esm.sh/three@0.172.0/es2022/three.mjs', SCOPE), 'library');
  assert.equal(classify('GET', 'https://esm.sh/three', SCOPE), 'pass', 'an unversioned URL may change: not kept');
  assert.equal(classify('GET', 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/draco_wasm_wrapper.js', SCOPE), 'library', 'the Draco decoder, needed for the car offline');
  assert.equal(classify('GET', 'https://www.gstatic.com/draco/v1/decoders/draco_decoder.js', SCOPE), 'pass', 'its unversioned path may change');
  assert.equal(classify('GET', 'https://example.com/x@1/a.js', SCOPE), 'pass');
  assert.equal(classify('POST', `${SCOPE}assets/env/a.hdr`, SCOPE), 'pass');
  assert.equal(assetPath(`${SCOPE}assets/a%20b.jpg?v=2`, SCOPE), 'assets/a b.jpg');
});

test('a stored asset is served only while its fingerprint is current', () => {
  const m = { files: { 'assets/a.jpg': 'abc' } };
  assert.equal(storedAssetIsCurrent('abc', m, 'assets/a.jpg'), true);
  assert.equal(storedAssetIsCurrent('old', m, 'assets/a.jpg'), false, 'changed file: download again');
  assert.equal(storedAssetIsCurrent('abc', m, 'assets/gone.jpg'), false, 'unknown file: ask the network');
  assert.equal(storedAssetIsCurrent('old', null, 'assets/a.jpg'), true, 'no list (offline): the stored copy');
});

test('byte ranges for audio streaming', () => {
  assert.deepEqual(parseRange('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange('bytes=90-200', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.equal(parseRange('bytes=100-', 100), null);
  assert.equal(parseRange('bytes=5-2', 100), null);
  assert.equal(parseRange('items=0-1', 100), null);
  assert.equal(parseRange('bytes=-', 100), null);
});
