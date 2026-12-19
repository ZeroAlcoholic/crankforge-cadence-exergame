/**
 * Writes src/web/asset-manifest.json: a content fingerprint for every file under
 * src/web/assets. The service worker keeps a downloaded asset on the phone until its
 * fingerprint here changes, so a deploy that does not touch an asset does not make phones
 * download it again. tests/offline-cache.test.js fails when this file is out of date.
 *
 * Usage: node scripts/gen-asset-manifest.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAssetManifest } from './asset-manifest-build.mjs';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/web');
const manifest = buildAssetManifest(webRoot);
fs.writeFileSync(path.join(webRoot, 'asset-manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`asset-manifest.json: ${Object.keys(manifest.files).length} files`);
