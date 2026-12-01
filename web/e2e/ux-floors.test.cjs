// UX floors: the legibility / tap-target rules the design system promises, asserted on every reachable screen and state at both Razr
// sizes (open 411x964, cover 480x565). It walks the same states as ux/capture.cjs (shared navigation: ux/states.cjs).
// Run:  node --test web/e2e/ux-floors.test.cjs        (about 6 minutes; full report in SHOTS=<dir>/ux-floors-report.{txt,json})
//
// THE FLOORS (per screen and state; measured in the page by ux/core.cjs)
//  1. Tap target: every visible interactive element (button, a[href], [role=button], input/textarea/select, [tabindex]) has a hit box
//     of at least 48x48 CSS px open / 72x72 cover (the design system's tap-secondary / tap-cover).
//     - "Hit box" = the element's own border box (what you see), not a larger [data-a] wrapper around it.
//     - Only the innermost control of a nest counts (a wrapper that contains a button is skipped, the button is measured).
//     - Not counted: elements with pointer-events:none (the dimmed .dis / .pk-off slots, which are inert), elements hidden or clipped out
//       of view by the screen / sheet / deck, elements under a scrim or sheet (the dialog's own buttons count, not the page behind it),
//       and controls only partly scrolled into view (reported in the sidecar as "partial"; the same control is measured whole where it
//       fits on screen). No inline-prose-link exemption was needed: the build has none.
//  2. Main numbers: the weight and reps on the ring (always the set on screen, rest or not), the rest chip's digits (floor 28 px), the big number on lift cards and the results on
//     Workout complete have a rendered font-size at or above the FONT_FLOOR in ux/core.cjs.
//  3. Contrast: every visible text node is at least 4.5:1 against the colour it really sits on (computed colour with opacity, over the
//     translucent / opaque backgrounds found walking up the ancestors). Inert dimmed controls (pointer-events:none and opacity < .9)
//     are inactive UI and skipped (counted in the sidecar); text over a background-image is skipped and listed as unresolved.
//  4. Camera band (cover): nothing visible in y 409..565 except the ring's check / Back inside x 12..206 (the band is the BOTTOM 156 px
//     in this build and in the design system; see ux/core.cjs). Text and controls are tested on their visible, clipped box.
//  5. One chalk: at most one visible control uses the chalk primary style (background #ece8dd, class ez-btn--primary) per screen state.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { walk, measure, evaluate, FONT_FLOOR, REQUIRED_TAP, CONTRAST_FLOOR } = require('./ux/states.cjs');

const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const run = { failures: [], missing: [], aborted: [], states: { open: 0, cover: 0 }, pageErrors: [], measured: { open: {}, cover: {} } };

for (const size of ['open', 'cover']) {
  test(`walk every state, ${size} screen`, { timeout: 15 * 60 * 1000 }, async () => {
    const r = await walk({
      size,
      async onState({ page, screen, state, floors }) {
        run.states[size]++;
        if (!floors) return;
        const m = await measure(page, size);
        for (const n of m.mainNumbers) { const k = n.role; const cur = run.measured[size][k]; if (!cur) run.measured[size][k] = { min: n.fontSize, max: n.fontSize, n: 1 }; else { cur.min = Math.min(cur.min, n.fontSize); cur.max = Math.max(cur.max, n.fontSize); cur.n++; } }
        for (const f of evaluate(m, size)) run.failures.push({ screen, state, size, ...f });
      },
      onMissing(x) { (x.state === 'scenario aborted' ? run.aborted : run.missing).push(x); },
    });
    run.pageErrors.push(...r.pageErrors.map((e) => `${size} ${e}`));
    assert.ok(run.states[size] >= 50, `walked only ${run.states[size]} states at ${size}`);
  });
}

test('ux floors report', () => {
  const lines = [];
  const byFloor = {};
  for (const f of run.failures) (byFloor[f.floor] ||= []).push(f);
  lines.push(`UX floors: ${run.failures.length} failures over ${run.states.open} open + ${run.states.cover} cover states (${run.missing.length} states unreachable, ${run.aborted.length} scenarios aborted)`);
  const uniq = (list) => new Set(list.map((f) => [f.size, f.element, f.measured].join('|'))).size;
  lines.push('distinct issues: ' + Object.entries(byFloor).map(([k, v]) => `${k} ${uniq(v)} (${v.length} state occurrences)`).join(', '));
  lines.push(`thresholds: tap >= ${REQUIRED_TAP.open} open / ${REQUIRED_TAP.cover} cover; contrast >= ${CONTRAST_FLOOR}:1; font floors ${JSON.stringify(FONT_FLOOR)}; band y 409-565 (cover); one chalk control`);
  for (const [floor, list] of Object.entries(byFloor)) {
    lines.push('', `== ${floor}: ${list.length} failures ==`);
    // one line per distinct (size, element, measured): which states it shows up in
    const groups = new Map();
    for (const f of list) { const k = [f.size, f.element, f.measured, f.required].join('|'); if (!groups.has(k)) groups.set(k, { f, states: [] }); groups.get(k).states.push(`${f.screen}/${f.state}`); }
    for (const { f, states } of [...groups.values()].sort((a, b) => a.f.size.localeCompare(b.f.size) || b.states.length - a.states.length)) {
      const shown = [...new Set(states)].slice(0, 4).join(', ') + (new Set(states).size > 4 ? `, +${new Set(states).size - 4} more` : '');
      lines.push(`[${f.size}] ${f.element}  measured ${f.measured}, required ${f.required}  (${new Set(states).size} states: ${shown})`);
    }
  }
  for (const a of run.aborted) lines.push('', `ABORTED ${a.size}: ${a.reason}`);
  const text = lines.join('\n');
  fs.writeFileSync(path.join(SHOTS, 'ux-floors-report.txt'), text + '\n');
  fs.writeFileSync(path.join(SHOTS, 'ux-floors-report.json'), JSON.stringify({ failures: run.failures, missing: run.missing, aborted: run.aborted, measured: run.measured, states: run.states, pageErrors: run.pageErrors }, null, 1));
  assert.equal(run.aborted.length, 0, 'a scenario aborted, so some states were never checked:\n' + run.aborted.map((a) => a.reason).join('\n'));
  assert.equal(run.failures.length, 0, '\n' + text);
});
