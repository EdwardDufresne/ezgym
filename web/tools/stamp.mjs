#!/usr/bin/env node
// Stamp web/sw.js with a content hash of everything it precaches, so any change to the shell changes
// the cache name and the installed app picks up the new version.
//   node web/tools/stamp.mjs          rewrite the VERSION line
//   node web/tools/stamp.mjs --check  exit 1 if it is stale (the node tests run this)
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');

export function compute(webDir = WEB) {
  const sw = readFileSync(join(webDir, 'sw.js'), 'utf8');
  const list = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1]);
  const h = createHash('sha256');
  for (const f of [...list].sort()) { h.update(f + '\0'); h.update(f === 'src/version.js' ? 'x' : readFileSync(join(webDir, f))); h.update('\0'); }
  // the worker itself counts, with the VERSION line blanked
  h.update(sw.replace(/^const VERSION = .*$/m, 'const VERSION = "";'));
  const base = (/^const VERSION = '([^+']+)/m.exec(sw) || [])[1] || '1.0.0';
  return { sw, version: `${base}+${h.digest('hex').slice(0, 8)}`, list };
}

export function stamp(webDir = WEB, { write = true } = {}) {
  const { sw, version } = compute(webDir);
  const next = sw.replace(/^const VERSION = .*$/m, `const VERSION = '${version}';`);
  const vjs = `// stamped by web/tools/stamp.mjs: the version of the shell this page was served from\nexport const VERSION = '${version}';\n`;
  let vOld = ''; try { vOld = readFileSync(join(webDir, 'src/version.js'), 'utf8'); } catch { /* new */ }
  if (write && next !== sw) writeFileSync(join(webDir, 'sw.js'), next);
  if (write && vjs !== vOld) writeFileSync(join(webDir, 'src/version.js'), vjs);
  return { version, changed: next !== sw || vjs !== vOld };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const r = stamp(WEB, { write: !check });
  if (check && r.changed) { console.error('web/sw.js VERSION is stale; run: node web/tools/stamp.mjs'); process.exit(1); }
  console.log(r.version + (r.changed ? ' (updated)' : ''));
}
