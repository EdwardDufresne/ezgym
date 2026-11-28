// Evidence kit for the UI/UX review: every reachable screen, in both Razr sizes, as PNGs plus a sidecar of measurements per shot.
//   node web/e2e/ux/capture.cjs <outdir> [open|cover] [scenario,...]
// Writes <NN>-<screen>-<state>-<open|cover>.png, <same>.json (the measured data the floors use + the floor failures for that shot) and
// manifest.json = [{file, screen, state, size, workout, notes, missing?}]. A state that cannot be reached is listed with "missing": reason.
const fs = require('fs');
const path = require('path');
const { walk, measure, evaluate } = require('./states.cjs');

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function main() {
  const out = path.resolve(process.argv[2] || path.join(process.cwd(), 'ux-shots'));
  const sizes = ['open', 'cover'].filter((s) => !process.argv[3] || process.argv[3] === 'all' || process.argv[3].split(',').includes(s));
  const only = process.argv[4] ? process.argv[4].split(',') : null;
  fs.mkdirSync(out, { recursive: true });
  const ids = new Map();              // screen/state -> NN, shared by both sizes so a pair of shots has the same number
  const manifest = [];
  const nn = (screen, state) => { const k = screen + '/' + state; if (!ids.has(k)) ids.set(k, String(ids.size + 1).padStart(2, '0')); return ids.get(k); };
  const pageErrors = [];
  for (const size of sizes) {
    const r = await walk({
      size, only,
      async onState({ page, screen, state, workout, notes, floors }) {
        const file = `${nn(screen, state)}-${slug(screen)}-${slug(state)}-${size}.png`;
        await page.screenshot({ path: path.join(out, file) });
        const m = await measure(page, size);
        const f = floors ? evaluate(m, size) : [];
        fs.writeFileSync(path.join(out, file.replace(/\.png$/, '.json')), JSON.stringify({ file, screen, state, size, viewport: m.viewport, measured: floors, failures: f, ...m }, null, 1));
        manifest.push({ file, screen, state, size, workout, notes: notes || '' });
        process.stdout.write(`  ${size} ${file}\n`);
      },
      onMissing({ size: sz, screen, state, workout, reason }) {
        manifest.push({ file: null, screen, state, size: sz, workout, notes: '', missing: reason });
        process.stdout.write(`  MISSING ${sz} ${screen}/${state}: ${reason}\n`);
      },
    });
    pageErrors.push(...r.pageErrors.map((e) => `${size} ${e}`));
  }
  manifest.sort((a, b) => (a.file ? 0 : 1) - (b.file ? 0 : 1) || String(a.file).localeCompare(String(b.file)));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  const n = (sz) => manifest.filter((x) => x.size === sz && x.file).length;
  console.log(`\n${manifest.filter((x) => x.file).length} shots (open ${n('open')}, cover ${n('cover')}); ${manifest.filter((x) => x.missing).length} missing; page errors: ${pageErrors.length}`);
  for (const e of pageErrors.slice(0, 10)) console.log('  pageerror ' + e);
}
main().catch((e) => { console.error(e); process.exit(1); });
