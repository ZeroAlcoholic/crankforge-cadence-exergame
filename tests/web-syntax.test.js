// The headless tests replace the renderer and the page script with stubs, so a syntax error
// there would pass every gameplay test and still break the whole game in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const WEB = 'src/web';

function listJs(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === 'assets' || n === 'vendor') return [];
    if (statSync(p).isDirectory()) return listJs(p);
    return n.endsWith('.js') || n.endsWith('.mjs') ? [p] : [];
  });
}

function check(file) {
  const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  return r.status === 0 ? null : r.stderr.split('\n').slice(0, 5).join('\n');
}

test('every web module parses', () => {
  const files = listJs(WEB);
  assert.ok(files.some((f) => f.endsWith('road-renderer.js')), 'scan found no renderer');
  for (const f of files) assert.equal(check(f), null, f);
});

test('every inline module script in the pages parses', () => {
  mkdirSync('.tmp/syntax', { recursive: true });
  const pages = readdirSync(WEB).filter((n) => n.endsWith('.html'));
  let n = 0;
  for (const page of pages) {
    const html = readFileSync(join(WEB, page), 'utf8');
    for (const m of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) {
      const out = `.tmp/syntax/${page}.${n++}.mjs`;
      writeFileSync(out, m[1]);
      assert.equal(check(out), null, `${page} inline module #${n}`);
    }
  }
  assert.ok(n >= 1, 'no inline module scripts found');
});

test('the check itself rejects broken code', () => {
  mkdirSync('.tmp/syntax', { recursive: true });
  writeFileSync('.tmp/syntax/broken.mjs', 'if (a) b();\nc();\nelse d();\n');
  assert.notEqual(check('.tmp/syntax/broken.mjs'), null);
});
