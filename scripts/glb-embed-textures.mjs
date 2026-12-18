/**
 * Embed a GLB's external image files (e.g. Kenney's "Textures/colormap.png") into its BIN
 * chunk, so the model no longer depends on a sibling folder.
 *
 * Why: models from several Kenney kits share one folder, yet each kit's colormap has the
 * same relative name and different pixels. A single shared Textures/colormap.png can match
 * only one kit; the others would render with the wrong colours or none at all.
 *
 * Usage: node scripts/glb-embed-textures.mjs <textureDir> <model.glb> [...more.glb]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const pad4 = (n) => (n + 3) & ~3;

function readGlb(buf) {
  if (buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error('not a GLB file');
  let off = 12, json = null, bin = Buffer.alloc(0);
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(data.toString('utf8'));
    else if (type === CHUNK_BIN) bin = Buffer.from(data);
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  return { json, bin };
}

function writeGlb(json, bin) {
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(pad4(jsonBuf.length) - jsonBuf.length, 0x20)]);
  const binBuf = Buffer.concat([bin, Buffer.alloc(pad4(bin.length) - bin.length)]);
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const head = Buffer.alloc(12);
  head.writeUInt32LE(GLB_MAGIC, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const ch = (type, data) => {
    const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  return Buffer.concat([head, ch(CHUNK_JSON, jsonBuf), ch(CHUNK_BIN, binBuf)]);
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/** Returns the number of images embedded. Throws when a referenced image is missing. */
export function embedExternalImages(glbPath, textureDir) {
  const { json, bin } = readGlb(fs.readFileSync(glbPath));
  const images = json.images || [];
  let parts = [bin], length = bin.length, count = 0;
  json.bufferViews = json.bufferViews || [];
  if (!json.buffers || json.buffers.length === 0) json.buffers = [{ byteLength: 0 }];
  if (json.buffers[0].uri) {
    // Buffer 0 lives in an external .bin; appending here would repoint its views at the wrong bytes.
    throw new Error(`${path.basename(glbPath)}: buffer 0 is external (${json.buffers[0].uri}); not supported`);
  }
  const viewByFile = new Map();
  for (const img of images) {
    if (!img.uri || img.uri.startsWith('data:')) continue;
    const file = path.join(textureDir, path.basename(decodeURIComponent(img.uri)));
    if (!fs.existsSync(file)) throw new Error(`${path.basename(glbPath)}: texture ${img.uri} not found in ${textureDir}`);
    const mime = MIME[path.extname(file).toLowerCase()];
    if (!mime) throw new Error(`${path.basename(glbPath)}: unsupported image type ${img.uri}`);
    if (viewByFile.has(file)) {
      img.bufferView = viewByFile.get(file);
      img.mimeType = mime;
      delete img.uri;
      count++;
      continue;
    }
    const data = fs.readFileSync(file);
    const start = pad4(length);
    if (start > length) parts.push(Buffer.alloc(start - length));
    parts.push(data);
    length = start + data.length;
    json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: data.length });
    img.bufferView = json.bufferViews.length - 1;
    viewByFile.set(file, img.bufferView);
    img.mimeType = mime;
    delete img.uri;
    count++;
  }
  if (count === 0) return 0;
  const newBin = Buffer.concat(parts);
  json.buffers[0].byteLength = newBin.length;
  delete json.buffers[0].uri;
  fs.writeFileSync(glbPath, writeGlb(json, newBin));
  return count;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [textureDir, ...glbs] = process.argv.slice(2);
  if (!textureDir || glbs.length === 0) {
    console.error('usage: node scripts/glb-embed-textures.mjs <textureDir> <model.glb> [...]');
    process.exit(2);
  }
  for (const g of glbs) console.log(`${path.basename(g)}: embedded ${embedExternalImages(g, textureDir)} image(s)`);
}
