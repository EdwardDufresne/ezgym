import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compute } from '../tools/stamp.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const { list, version } = compute(WEB);

test('service worker VERSION is stamped for the current shell (run: node web/tools/stamp.mjs)', () => {
  const sw = readFileSync(join(WEB, 'sw.js'), 'utf8');
  assert.match(sw, new RegExp(`const VERSION = '${version.replace(/[+.]/g, '\\$&')}'`));
  assert.match(readFileSync(join(WEB, 'src/version.js'), 'utf8'), new RegExp(`'${version.replace(/[+.]/g, '\\$&')}'`));
});

test('every precached file exists', () => {
  for (const f of list) assert.ok(existsSync(join(WEB, f)), f);
});

test('every module reachable from main.js, and every file index.html and the manifest name, is precached (offline launch cannot miss one)', () => {
  const need = new Set(['index.html', 'manifest.json']);
  const html = readFileSync(join(WEB, 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) need.add(m[1]);
  const man = JSON.parse(readFileSync(join(WEB, 'manifest.json'), 'utf8'));
  for (const i of man.icons) need.add(i.src);
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return; seen.add(rel); need.add(rel);
    const src = readFileSync(join(WEB, rel), 'utf8');
    for (const m of src.matchAll(/(?:import|export)[^'"`;]*?from\s+'(\.[^']+)'|import\s+'(\.[^']+)'/g)) walk(relative(WEB, resolve(WEB, dirname(rel), m[1] || m[2])));
  };
  walk('src/main.js');
  // fonts and other assets named in css
  for (const css of ['ds/tokens.css']) for (const m of readFileSync(join(WEB, css), 'utf8').matchAll(/url\(([^)]+\.woff2)\)/g)) need.add(join('ds', m[1]));
  for (const f of need) assert.ok(list.includes(f), `${f} is used by the app but missing from PRECACHE in sw.js`);
});

test('every source module is either precached or deliberately not part of the shell', () => {
  const all = [];
  const walk = (d) => { for (const n of readdirSync(join(WEB, d))) { const r = join(d, n); statSync(join(WEB, r)).isDirectory() ? walk(r) : all.push(r); } };
  walk('src');
  for (const f of all) assert.ok(list.includes(f), `${f} not in PRECACHE`);
});

test('the service worker never skips waiting at install and never touches non-GET requests', () => {
  const sw = readFileSync(join(WEB, 'sw.js'), 'utf8');
  const install = /addEventListener\('install'[\s\S]*?\n\}\);/.exec(sw)[0].replace(/\/\/.*$/gm, '');
  assert.ok(!/skipWaiting/.test(install));
  assert.match(sw, /request\.method !== 'GET'\) return/);
});
