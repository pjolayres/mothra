import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { ROOT } from './helpers.js';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

test('the service worker caches every app file (so the app starts offline)', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'docs/sw.js'), 'utf8');
  const block = sw.slice(sw.indexOf('const SHELL_FILES = ['), sw.indexOf('];', sw.indexOf('const SHELL_FILES = [')));
  const listed = new Set([...block.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]));
  const app = path.join(ROOT, 'docs');
  const needed = [...walk(path.join(app, 'js')), ...walk(path.join(app, 'css')), path.join(app, 'index.html'), path.join(app, 'manifest.webmanifest')]
    .map((f) => path.relative(app, f).split(path.sep).join('/'));
  const missing = needed.filter((f) => !listed.has(f));
  assert.deepEqual(missing, [], `add these to SHELL_FILES in docs/sw.js: ${missing.join(', ')}`);
  for (const f of listed) if (f) assert.ok(fs.existsSync(path.join(app, f)), `SHELL_FILES lists a missing file: ${f}`);
});

test('the IndexedDB schema matches between the app and the service worker', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'docs/sw.js'), 'utf8');
  const db = fs.readFileSync(path.join(ROOT, 'docs/js/db.js'), 'utf8');
  const stores = (s) => s.match(/for \(const s of (\[[^\]]+\])/)[1];
  assert.equal(stores(sw), stores(db));
  assert.match(sw, /indexedDB\.open\('mothra', 1\)/);
  assert.match(db, /const DB_NAME = 'mothra';/);
  assert.match(db, /const VERSION = 1;/);
});
