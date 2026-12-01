import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { printSource, printModel, platesText } from '../src/logic/print.js';
import { startWorkout, reduce } from '../src/logic/session.js';
import { countsLine as setsLine } from '../src/logic/history.js';

const state = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url)));
const rx = state.next_session;
const flat = (m) => m.lifts.flatMap((l) => l.groups.flatMap((g) => g.rows));

test('print model: every prescribed set of every lift and accessory is on the sheet, in order, with plates per side and a rest target', () => {
  const src = printSource({ cache: state });
  assert.equal(src.live, false);
  const m = printModel(src, state.settings);
  const prescribed = rx.lifts.reduce((n, l) => n + l.sets.length, 0) + rx.accessories.reduce((n, a) => n + a.slots.length, 0);
  assert.equal(flat(m).length, prescribed);
  assert.deepEqual(m.lifts.slice(0, rx.lifts.length).map((l) => l.name), rx.lifts.map((l) => l.name));
  const squat = m.lifts[0];
  const rows = squat.groups.flatMap((g) => g.rows);
  assert.equal(rows[0].plates, 'bar');
  assert.equal(rows[0].text, '45 × 5');
  assert.equal(rows[0].rest, '1:00');                                   // bar rest target 60 s
  const work = rows.filter((r) => r.kind === 'work' || r.kind === 'amrap');
  assert.ok(work.length >= 3);
  const am = rows.find((r) => r.amrap);
  assert.ok(am && am.reps.endsWith('+') && am.beat === +am.reps.replace('+', ''), 'AMRAP is marked + and says beat N');
  assert.equal(am.rest, '4:00');
  const fsl = rows.find((r) => r.kind === 'fsl');
  assert.match(fsl.plates, /^25 · 25 · 5$/);
});

test('print model: FSL alternates with the paired accessory, accessories show their rep range and have no prescribed weight', () => {
  const m = printModel(printSource({ cache: state }), state.settings);
  const squat = m.lifts[0];
  assert.match(squat.note, /Alternate: one FSL set, then one .* set/);
  const supp = squat.groups.find((g) => /^FSL/.test(g.name));
  assert.deepEqual(supp.rows.slice(0, 4).map((r) => r.partner), [false, true, false, true]);
  const partner = supp.rows.find((r) => r.partner);
  assert.equal(partner.weight, '');
  assert.match(partner.text, /^10–12 \/ side$/);
  assert.equal(partner.plates, '5–50 lb / hand');
  assert.equal(partner.rest, '2:00', 'after the partner the timer runs the lift\'s FSL rest, not the accessory rest');
  const bench = m.lifts[1].groups.find((g) => /^FSL/.test(g.name)).rows.find((r) => r.partner);
  assert.equal(bench.text, '12–15');
});

test('print source: the workout in progress wins (swaps show), a finished or stale session prints nothing', () => {
  let { w } = startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: 'S1', now: 1000 });
  const before = JSON.stringify(w);
  const src = printSource({ w, cache: state });
  assert.equal(src.live, true);
  printModel(src, state.settings);
  assert.equal(JSON.stringify(w), before, 'building the sheet never touches the workout');
  assert.equal(printSource({ w: { ...w, ended: true }, cache: state, stale: true }), null);
  assert.equal(printSource({ cache: null }), null);
  assert.equal(printSource({ cache: state, stale: true }), null);
  const o = reduce(w, { type: 'openCard' }, { now: 2000 });
  w = o.w;
  assert.equal(printSource({ w, cache: state }).cards, w.cards);
});

test('platesText', () => {
  assert.equal(platesText({ accessory: false, weight: 45, plates: [] }), 'bar');
  assert.equal(platesText({ accessory: false, weight: 135, plates: [45] }), '45');
  assert.equal(platesText({ accessory: true, equipment: 'pulley' }), 'stack');
});

test('History: one set-count definition (working sets lifted, skipped named), old servers fall back and say so', () => {
  assert.equal(setsLine({ sets_logged: 40, sets_skipped: 2, working_sets_done: 28, working_sets_skipped: 1, warmups_done: 12 }), '28 working sets logged · 1 skipped');
  assert.equal(setsLine({ sets_logged: 40, sets_skipped: 0, working_sets_done: 28, working_sets_skipped: 0 }), '28 working sets logged');
  assert.equal(setsLine({ sets_logged: 40, sets_skipped: 2 }), '40 sets logged incl. warm-ups · 2 skipped');
});
