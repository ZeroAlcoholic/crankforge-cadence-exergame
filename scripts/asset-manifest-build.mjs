/**
 * Node-only: builds the asset fingerprint list from the files on disk (used by the generator
 * script and by the test that checks the committed list is current). The fingerprint comes
 * from the bytes, never from dates: a deploy rewrites every file's date.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SKIP = /(^|\/)(SOURCES\.md|\.gitkeep)$/;

export function buildAssetManifest(webRoot) {
  const files = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else {
        const rel = path.relative(webRoot, full).split(path.sep).join('/');
        if (SKIP.test(rel)) continue;
        files[rel] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 16);
      }
    }
  };
  walk(path.join(webRoot, 'assets'));
  return { files };
}
