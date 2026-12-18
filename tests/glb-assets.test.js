import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { embedExternalImages } from '../scripts/glb-embed-textures.mjs';

const MODELS = path.resolve('src/web/assets/models');
const TMP = path.resolve('.tmp/test-glb');

function glbJson(file) {
  const buf = fs.readFileSync(file);
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

// A model that points at a file outside itself renders untextured (white buildings,
// flat-coloured props) when that file is absent from the deployed site.
test('Every shipped model is self-contained (no external image files)', () => {
  const glbs = fs.readdirSync(MODELS).filter((f) => f.endsWith('.glb'));
  assert.ok(glbs.length > 0);
  for (const f of glbs) {
    for (const img of glbJson(path.join(MODELS, f)).images || []) {
      assert.ok(!img.uri || img.uri.startsWith('data:'), `${f} references external ${img.uri}`);
    }
  }
});

function minimalGlb(uri) {
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, images: [{ uri }], buffers: [{ byteLength: 4 }], bufferViews: [],
  }).padEnd(80, ' '));
  const bin = Buffer.from([1, 2, 3, 4]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const ch = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32LE(d.length, 0); h.writeUInt32LE(t, 4); return Buffer.concat([h, d]); };
  return Buffer.concat([head, ch(0x4e4f534a, json), ch(0x004e4942, bin)]);
}

test('Embedding stores the image in the BIN chunk; a missing image fails loudly', () => {
  const texDir = path.join(TMP, 'Textures');
  fs.mkdirSync(texDir, { recursive: true });
  const png = Buffer.from('89504e470d0a1a0a0000', 'hex');
  fs.writeFileSync(path.join(texDir, 'colormap.png'), png);

  const ok = path.join(TMP, 'ok.glb');
  fs.writeFileSync(ok, minimalGlb('Textures/colormap.png'));
  assert.equal(embedExternalImages(ok, texDir), 1);
  const j = glbJson(ok);
  assert.equal(j.images[0].uri, undefined);
  assert.equal(j.images[0].mimeType, 'image/png');
  const view = j.bufferViews[j.images[0].bufferView];
  const buf = fs.readFileSync(ok);
  const binStart = 20 + buf.readUInt32LE(12) + 8;
  assert.deepEqual(buf.subarray(binStart + view.byteOffset, binStart + view.byteOffset + view.byteLength), png);
  assert.deepEqual(buf.subarray(binStart, binStart + 4), Buffer.from([1, 2, 3, 4]), 'original BIN data kept');
  assert.equal(buf.readUInt32LE(8), buf.length, 'GLB header length matches file size');

  const bad = path.join(TMP, 'bad.glb');
  fs.writeFileSync(bad, minimalGlb('Textures/missing.png'));
  assert.throws(() => embedExternalImages(bad, texDir), /not found/);
});

test('Two images using one file share one embedded copy; unknown image types fail loudly', () => {
  const texDir = path.join(TMP, 'Textures');
  fs.mkdirSync(texDir, { recursive: true });
  fs.writeFileSync(path.join(texDir, 'colormap.png'), Buffer.from('89504e470d0a1a0a0000', 'hex'));
  fs.writeFileSync(path.join(texDir, 'map.tga'), Buffer.from([0, 1, 2]));

  const twoImg = (uris) => {
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, images: uris.map((uri) => ({ uri })), buffers: [{ byteLength: 4 }], bufferViews: [] }).padEnd(120, ' '));
    const bin = Buffer.from([1, 2, 3, 4]);
    const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
    const ch = (t, d) => { const h = Buffer.alloc(8); h.writeUInt32LE(d.length, 0); h.writeUInt32LE(t, 4); return Buffer.concat([h, d]); };
    return Buffer.concat([head, ch(0x4e4f534a, json), ch(0x004e4942, bin)]);
  };
  const shared = path.join(TMP, 'shared.glb');
  fs.writeFileSync(shared, twoImg(['Textures/colormap.png', 'Textures/colormap.png']));
  assert.equal(embedExternalImages(shared, texDir), 2);
  const j = glbJson(shared);
  assert.equal(j.images[0].bufferView, j.images[1].bufferView);
  assert.equal(j.bufferViews.length, 1);

  const tga = path.join(TMP, 'tga.glb');
  fs.writeFileSync(tga, twoImg(['Textures/map.tga']));
  assert.throws(() => embedExternalImages(tga, texDir), /unsupported image type/);
});
