import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextAfter, buildCards, startWorkout, reduce, firstOpen, summary, ringFor, isActive, stepsOf, nextUndone, platesFor, restKindOf } from '../src/logic/session.js';
import { nextIsStale } from '../src/ui/today.js';
import { loggedCount, discardWorkout } from '../src/logic/session.js';
import { restView, buzzDue, newRest, mmss, targetOnTime } from '../src/logic/rest.js';
import { restoreWorkout, initialView } from '../src/logic/draft.js';

const state = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url)));
const rx = state.next_session;
const T0 = 1_000_000;
let idn = 0;
const ids = () => `aux-id-${++idn}`;
const fresh = () => startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: 'S1', now: T0 });
let clock = T0;
const R = (w, a, extra = {}) => reduce(w, a, { now: (clock += 1000), newId: ids, ...extra });
/** Apply actions in order, collecting every event. */
function run(w, ...actions) {
  const events = [];
  for (const a of actions) { const r = R(w, a); w = r.w; events.push(...r.events); }
  return { w, events };
}
const card = (w, key) => w.cards.find((c) => c.key === key);
const cur = (w) => { const c = w.cards[w.focus]; return c.steps[c.cur]; };
/** Log every open set of the focused card at the prescribed numbers (AMRAP at `amrapReps`). */
function logCard(w, { amrapReps } = {}) {
  const events = [], start = w.focus;
  for (let g = 0; g < 100; g++) {
    const c = w.cards[w.focus];
    if (c.done || w.focus !== start) break;     // the lift is finished: the ring has moved on to the next one
    const s = c.steps[c.cur];
    let r = w;
    if (amrapReps != null && s.amrap) while (r.cards[r.focus].draft.reps < amrapReps) r = R(r, { type: 'step', field: 'reps', dir: 1 }).w;
    const o = R(r, { type: 'complete' }); w = o.w; events.push(...o.events);
    if (w.screen === 'cards') break;
  }
  return { w, events };
}

test('cards: squat and bench each carry their warm-ups, work sets and FSL sets alternating with the paired accessory; the loose accessory is its own card', () => {
  const { w } = fresh();
  assert.deepEqual(w.cards.map((c) => c.key), ['squat', 'bench', 'lateral_raise']);
  const sq = card(w, 'squat').steps.map((s) => s.slot);
  assert.equal(sq.length, 4 + 3 + 5 + 5);
  const i = sq.indexOf('squat:supplemental:1');
  assert.deepEqual(sq.slice(i, i + 3), ['squat:supplemental:1', 'one_arm_row:1', 'squat:supplemental:2']);   // no pulley with squat (Edward, 2026-11-26)
  const be = card(w, 'bench').steps.map((s) => s.slot);
  assert.equal(be[be.indexOf('bench:supplemental:1') + 1], 'face_pull:1');
  assert.equal(be.length, 3 + 3 + 5 + 5);
  assert.deepEqual(card(w, 'lateral_raise').steps.map((s) => s.slot), ['lateral_raise:1', 'lateral_raise:2', 'lateral_raise:3']);
  const all = [...rx.lifts.flatMap((l) => l.sets.map((s) => s.slot)), ...rx.accessories.flatMap((a) => a.slots)];
  assert.deepEqual(stepsOf(w).map((s) => s.slot).sort(), all.sort());
});

test('steps: plates expand heaviest first; the calibration AMRAP carries its label; groups name the partner', () => {
  const { w } = fresh();
  const w3 = card(w, 'squat').steps.find((s) => s.slot === 'squat:work:3');
  assert.deepEqual(w3.plates, [25, 25, 15, 10, 5]);
  assert.equal(w3.amrap, true); assert.equal(w3.ringKind, 'amrap'); assert.equal(w3.amrapText, 'AMRAP @ 2 RIR'); assert.equal(w3.calibration, true);
  const fsl = card(w, 'squat').steps.find((s) => s.slot === 'squat:supplemental:1');
  assert.equal(fsl.ringKind, 'fsl'); assert.equal(fsl.group, 'FSL · ROW');
  assert.equal(card(w, 'bench').steps.find((s) => s.slot === 'face_pull:1').group, 'FSL · FACE PULL');
  assert.equal(card(w, 'squat').steps[0].group, 'WARM-UP');
});

test('start emits session_started with the payload seq and key and lands on the cards', () => {
  const { w, events } = fresh();
  assert.deepEqual(events.map((e) => [e.type, e.session_id, e.payload]), [['session_started', 'S1', { seq: 0, session_key: 'A' }]]);
  assert.equal(w.screen, 'cards'); assert.equal(w.focus, 0); assert.equal(isActive(w), true);
  assert.deepEqual(w.cards[0].draft, { weight: 45, reps: 5 });
});

test('complete logs a set event with the prescribed weight and starts the right rest', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }).w;
  const r = reduce(w, { type: 'complete' }, { now: T0 + 5000 });
  assert.deepEqual(r.events.map((e) => [e.type, e.payload]), [['set_logged', { slot: 'squat:bar:1', reps: 5, weight: 45, prescribed_weight: 45 }]]);
  assert.equal(r.w.cards[0].cur, 1);
  assert.equal(r.w.rest.target, rx.settings.rest_targets.bar); assert.equal(r.w.rest.startedAt, T0 + 5000);
});

test('stepper: the logged event carries what was typed; weight never goes under the bar and skips unloadable weights', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'step', field: 'reps', dir: 1 }, { type: 'step', field: 'weight', dir: 1 }).w;
  assert.deepEqual(w.cards[0].draft, { weight: 50, reps: 6 });
  const r = R(w, { type: 'complete' });
  assert.equal(r.events[0].payload.weight, 50); assert.equal(r.events[0].payload.reps, 6); assert.equal(r.events[0].payload.prescribed_weight, 45);
  let x = run(fresh().w, { type: 'openCard' }, ...Array(4).fill({ type: 'step', field: 'weight', dir: -1 })).w;
  assert.equal(x.cards[0].draft.weight, 45);
});

test('FSL goes straight into its partner with no rest; the partner starts the rest; accessory weight carries forward', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }).w;
  w = run(w, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }).w;     // work 1..3
  assert.equal(cur(w).slot, 'squat:supplemental:1');
  let r = R(w, { type: 'complete' });
  assert.equal(r.w.rest, null);
  assert.equal(cur(r.w).slot, 'one_arm_row:1');
  assert.equal(r.w.cards[0].draft.weight, 50);                                         // the catalog's starting point, not a prescription
  r = R(R(r.w, { type: 'step', field: 'weight', dir: -1 }).w, { type: 'complete' });
  assert.equal(r.w.rest.target, rx.settings.rest_targets['squat:supplemental'] || rx.settings.rest_targets.supplemental, 'after FSL + partner the timer runs the FSL target');
  assert.notEqual(r.w.rest.target, rx.settings.rest_targets.accessory);
  assert.equal(r.events[0].payload.weight, 47.5);                                      // PowerBlock steps skip what it cannot make
  assert.ok(!('prescribed_weight' in r.events[0].payload));
  r = R(r.w, { type: 'complete' });                                                    // FSL 2
  assert.equal(cur(r.w).slot, 'one_arm_row:2'); assert.equal(r.w.cards[0].draft.weight, 47.5);
});

test('full Session A: every set of every card logged, cards hand over to the next lift, End is not early', () => {
  let { w } = fresh();
  const events = [...fresh().events];
  for (let k = 0; k < 3; k++) {
    if (w.screen !== 'ring') w = R(w, { type: 'openCard' }).w;
    const o = logCard(w); w = o.w; events.push(...o.events);
    assert.equal(w.cards[k].done, true);
    assert.equal(w.focus, k < 2 ? k + 1 : w.cards.length);                              // after the last card: the Add accessory card
    assert.equal(w.screen, k < 2 ? 'ring' : 'cards');                                   // the next lift opens in place; the last one ends on the cards
    if (k === 2) assert.equal(nextUndone(w, 0), w.cards.length);
    w.focus = Math.min(w.focus, w.cards.length - 1);
  }
  const slots = events.filter((e) => e.type === 'set_logged').map((e) => e.payload.slot);
  assert.equal(slots.length, stepsOf(w).length); assert.equal(new Set(slots).size, slots.length);
  const r = R(w, { type: 'end' });
  assert.deepEqual(r.events.map((e) => e.type), ['session_ended']);
  assert.deepEqual(r.events[0].payload, { ended_early: false, minimum: false });
  const sm = summary(r.w, clock); assert.equal(sm.skipped, 0); assert.equal(sm.done, sm.sets);
});

test('+ Set adds an AUX set at the end of the section on screen, never changes the prescribed slots', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }).w;
  const base = card(w, 'squat').steps.length;
  // in the warm-up: after Warm-up 3, before Work 1
  w = R(w, { type: 'addSet' }).w;
  let c = card(w, 'squat');
  assert.equal(c.steps.length, base + 1);
  assert.deepEqual(c.steps.slice(3, 6).map((s) => s.label), ['Warm-up 3', 'AUX 1', 'Set 1']);
  assert.equal(c.steps[4].ringKind, 'aux'); assert.equal(c.steps[4].slot, null); assert.equal(c.cur, 0);
  assert.equal(c.steps[4].weight, c.steps[3].weight);                                  // a copy of the last warm-up
  // in the FSL section: from an FSL set it copies FSL and lands after the last partner; from a partner set it copies the partner
  w = R(w, { type: 'open', i: c.steps.findIndex((s) => s.slot === 'squat:supplemental:5') }).w;
  w = R(w, { type: 'addSet' }).w;
  c = card(w, 'squat');
  const last = c.steps.at(-1);
  assert.equal(last.aux, true); assert.equal(last.of, 'fsl'); assert.equal(last.group, 'FSL · ROW'); assert.equal(c.steps.at(-2).slot, 'one_arm_row:5');
  w = R(w, { type: 'open', i: c.steps.findIndex((s) => s.slot === 'one_arm_row:5') }).w;
  w = R(w, { type: 'addSet' }).w;
  c = card(w, 'squat');
  assert.equal(c.steps.at(-1).of, 'partner'); assert.equal(c.steps.at(-1).name, 'One-arm PowerBlock row'); assert.equal(c.steps.at(-1).label, 'AUX 3');
  // nothing was emitted by adding sets; ring keeps the same slots plus three aux dots
  assert.equal(ringFor(w, c).length, base + 3);
});

test('AUX sets: logging emits aux_set_added, editing sends one aux_set_corrected (same id), deleting a logged one emits aux_set_deleted with no undo, an unlogged one emits nothing', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }).w;                          // on Work 1
  w = R(w, { type: 'addSet' }).w;                                                       // AUX after Work 3
  const c = () => card(w, 'squat');
  const auxIdx = c().steps.findIndex((s) => s.aux);
  w = R(w, { type: 'open', i: auxIdx }).w;
  assert.equal(c().editing, false);
  let o = R(w, { type: 'complete' }); w = o.w;
  assert.deepEqual(o.events.map((e) => e.type), ['aux_set_added']);
  assert.deepEqual(o.events[0].payload, { aux_id: 'aux-id-' + idn, exercise: 'Squat', reps: 5, weight: 205, note: 'WORK' });
  const first = o.events[0].payload.aux_id;
  w = R(w, { type: 'open', i: auxIdx }).w;                                              // edit it
  w = R(w, { type: 'step', field: 'reps', dir: 1 }).w;
  o = R(w, { type: 'complete' }); w = o.w;
  assert.deepEqual(o.events.map((e) => e.type), ['aux_set_corrected']);
  assert.deepEqual(o.events[0].payload, { aux_id: first, reps: 6, weight: 205 });
  w = R(w, { type: 'open', i: auxIdx }).w;                                              // saving it unchanged is no correction
  o = R(w, { type: 'complete' }); w = o.w;
  assert.deepEqual(o.events, []);
  w = R(w, { type: 'open', i: auxIdx }).w;                                              // edit again: still the same id
  w = R(w, { type: 'step', field: 'reps', dir: 1 }).w;
  o = R(w, { type: 'complete' }); w = o.w;
  assert.deepEqual(o.events.map((e) => e.type), ['aux_set_corrected']); assert.equal(o.events[0].payload.aux_id, first);
  w = R(w, { type: 'open', i: auxIdx }).w;
  o = R(w, { type: 'deleteAux' }); w = o.w;
  assert.deepEqual(o.events.map((e) => e.type), ['aux_set_deleted']); assert.equal(o.events[0].payload.aux_id, first);
  assert.equal(w.undo, null);
  assert.equal(c().steps.some((s) => s.aux), false);
  // unlogged aux: delete emits nothing
  w = R(w, { type: 'open', i: 1 }).w; w = R(w, { type: 'addSet' }).w;
  w = R(w, { type: 'open', i: c().steps.findIndex((s) => s.aux) }).w;
  o = R(w, { type: 'deleteAux' });
  assert.deepEqual(o.events, []);
});

test('opening a logged set (a tapped ring dot) for correction; saving emits set_corrected and does not restart the rest', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }, { type: 'complete' }).w;
  const restBefore = JSON.stringify(w.rest);
  w = R(w, { type: 'open', i: 1 }).w;
  const c = w.cards[0];
  assert.equal(c.editing, true); assert.equal(c.cur, 1);
  w = R(w, { type: 'step', field: 'reps', dir: -1 }).w;
  const r = R(w, { type: 'complete' });
  assert.deepEqual(r.events.map((e) => [e.type, e.payload]), [['set_corrected', { slot: 'squat:warmup:1', reps: 4, weight: 95 }]]);
  assert.equal(JSON.stringify(r.w.rest), restBefore);
  assert.equal(r.w.cards[0].cur, 2); assert.equal(r.w.cards[0].editing, false);
});

test('tapping a ring dot opens that set for correcting; Cancel returns to the first open set; a skipped set can be logged late', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }, { type: 'complete' }).w;    // Work 1 logged
  w = R(w, { type: 'open', i: 1 }).w;                                                   // a skipped warm-up
  assert.equal(w.cards[0].editing, true);
  w = R(w, { type: 'cancelEdit' }).w;
  assert.equal(w.cards[0].cur, 5);
  w = R(w, { type: 'open', i: 1 }).w;
  const r = R(w, { type: 'complete' });
  assert.equal(r.events[0].type, 'set_logged');                                         // not a correction: it was skipped
  assert.equal(r.w.cards[0].cur, 5);
});

test('skip and skip warm-ups emit skipped events for this lift only; Skip is off while correcting', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  const r = R(w, { type: 'skipWarmups' });
  assert.deepEqual(r.events.map((e) => e.payload.slot), ['squat:bar:1', 'squat:warmup:1', 'squat:warmup:2', 'squat:warmup:3']);
  assert.equal(cur(r.w).slot, 'squat:work:1');
  const s = R(r.w, { type: 'skip' });
  assert.deepEqual(s.events.map((e) => [e.type, e.payload.slot]), [['set_skipped', 'squat:work:1']]);
  assert.equal(R(s.w, { type: 'skipWarmups' }).events.length, 0);
  const e = R(R(s.w, { type: 'open', i: 0 }).w, { type: 'skip' });
  assert.equal(e.events.length, 0);
});

test('skipping the last open set finishes the lift: the next lift opens with an undo strip that un-skips it', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  const c = w.cards[0];
  for (let i = 0; i < c.steps.length - 1; i++) w = R(w, { type: 'skip' }).w;
  assert.match(w.undo.text, /^Skipped /); assert.equal(w.screen, 'ring');
  const o = R(w, { type: 'skip' });
  assert.equal(o.w.screen, 'ring'); assert.equal(o.w.cards[0].done, true); assert.equal(o.w.focus, 1);
  assert.equal(o.w.undo.text, 'Skipped the rest of Squat');
  const u = R(o.w, { type: 'undo' });
  assert.deepEqual(u.events.map((e) => [e.type, e.payload.slot]), [['set_unskipped', 'one_arm_row:5']]);
  assert.equal(u.w.cards[0].done, false); assert.equal(u.w.screen, 'ring'); assert.equal(u.w.focus, 0);
  assert.equal(cur(u.w).slot, 'one_arm_row:5');
  // the strip expires after 8 s and dismiss clears it
  assert.equal(reduce(o.w, { type: 'undo' }, { now: clock + 9000 }).events.length, 0);
  assert.equal(R(o.w, { type: 'dismiss' }).w.undo, null);
});

test('swap renames the accessory everywhere it appears, emits accessory_swapped, and Undo swaps it back', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }).w;   // FSL 1 logged, on row 1
  assert.equal(cur(w).slot, 'one_arm_row:1');
  const to = rx.catalog.find((c) => c.name === 'Chest-supported DB row');
  const o = R(w, { type: 'swap', name: to.name });
  assert.deepEqual(o.events.map((e) => [e.type, e.payload]), [['accessory_swapped', { accessory: 'one_arm_row', to: 'Chest-supported DB row' }]]);
  const c = card(o.w, 'squat');
  assert.ok(c.steps.filter((s) => s.accessory).every((s) => s.name === 'Chest-supported DB row'));
  assert.equal(c.steps.find((s) => s.slot === 'one_arm_row:1').group, 'FSL · CHEST-SUPPORTED ROW');
  assert.equal(c.steps.find((s) => s.slot === 'squat:supplemental:2').group, 'FSL · CHEST-SUPPORTED ROW');
  assert.equal(c.draft.weight, 40);                                                     // catalog start weight, a starting point
  assert.deepEqual(o.w.recents, ['Chest-supported DB row']);
  assert.equal(o.w.undo.text, 'Swapped to Chest-supported DB row');
  const u = R(o.w, { type: 'undo' });
  assert.deepEqual(u.events.map((e) => [e.type, e.payload]), [['accessory_swapped', { accessory: 'one_arm_row', to: 'One-arm PowerBlock row' }]]);
  assert.ok(card(u.w, 'squat').steps.filter((s) => s.accessory).every((s) => s.name === 'One-arm PowerBlock row'));
  assert.equal(u.w.undo, null);
  assert.equal(R(w, { type: 'swap', name: 'One-arm PowerBlock row' }).events.length, 0);   // same name: nothing
  assert.equal(R(fresh().w, { type: 'swap', name: 'x' }).events.length, 0);                // a barbell lift is not swappable
});

test('add accessory: its own card at the end, accessory_added then its slots; the same exercise cannot be added twice', () => {
  let { w } = fresh();
  const row = rx.catalog.find((c) => c.name === 'Hammer curl');
  const o = R(w, { type: 'addAccessory', row });
  assert.equal(o.events.length, 0, 'the event is held while the Undo strip is open');
  assert.deepEqual([o.w.pendingAdd.event.type, o.w.pendingAdd.event.payload], ['accessory_added', { key: 'hammer_curl', name: 'Hammer curl', sets: 3, reps: 10, reps_max: 12 }]);
  assert.equal(o.w.undo.text, 'Added Hammer curl');
  const c = o.w.cards.at(-1);
  assert.deepEqual(c.steps.map((s) => s.slot), ['added:hammer_curl:1', 'added:hammer_curl:2', 'added:hammer_curl:3']);
  assert.equal(o.w.focus, 3); assert.equal(c.draft.weight, 25);
  assert.equal(R(o.w, { type: 'addAccessory', row }).events.length, 0);
  assert.equal(R(o.w, { type: 'addAccessory', row }).w.cards.length, o.w.cards.length, 'the same exercise twice changes nothing');
  let x = run(o.w, { type: 'openCard' }, { type: 'complete' });
  assert.deepEqual(x.events.map((e) => e.type).slice(0, 2), ['accessory_added', 'set_logged'], 'the held add goes out before the first set');
  assert.equal(x.events[1].payload.slot, 'added:hammer_curl:1'); assert.equal(x.events[1].payload.weight, 25);
});

test('end early counts as done: unlogged prescribed sets become skipped events, unlogged AUX just disappears, then session_ended', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }, { type: 'addSet' }).w;
  const n = stepsOf(w).filter((s) => !s.aux).length;
  const r = R(w, { type: 'end' });
  assert.equal(r.events.length, (n - 1) + 1);
  assert.equal(r.events.slice(0, -1).every((e) => e.type === 'set_skipped'), true);
  assert.deepEqual(r.events.at(-1), { type: 'session_ended', session_id: 'S1', program_id: 'newborn_531', payload: { ended_early: true, minimum: false } });
  assert.equal(r.w.ended, true); assert.equal(isActive(r.w), false);
  assert.equal(stepsOf(r.w).some((s) => s.aux), false);
  assert.equal(R(r.w, { type: 'complete' }).events.length, 0);
  const sm = summary(r.w, clock); assert.equal(sm.done, 0); assert.ok(sm.skipped > 0);       // warm-ups never count as sets
});

test('the note typed on the summary goes out as a second session_ended carrying it, once per text', () => {
  let { w } = fresh();
  w = R(w, { type: 'end' }).w;
  let o = R(w, { type: 'note', text: '  felt heavy  ' });
  assert.deepEqual(o.events.map((e) => [e.type, e.payload]), [['session_ended', { ended_early: true, minimum: false, note: 'felt heavy' }]]);
  assert.equal(R(o.w, { type: 'note', text: 'felt heavy' }).events.length, 0);
  assert.equal(R(w, { type: 'note', text: '   ' }).events.length, 0);
  assert.equal(R(fresh().w, { type: 'note', text: 'x' }).events.length, 0);
});

test('AMRAP below the minimum is logged as missed; the event still carries the reps', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }, { type: 'complete' }, { type: 'complete' }, { type: 'step', field: 'reps', dir: -1 }, { type: 'step', field: 'reps', dir: -1 }).w;
  const r = R(w, { type: 'complete' });
  assert.equal(r.w.cards[0].log['squat:work:3'].status, 'missed'); assert.equal(r.events[0].payload.reps, 3);
});

test('rest is one timer for the workout: it keeps running while another lift is open, pause and resume work', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }).w;
  const rest = JSON.stringify(w.rest);
  w = run(w, { type: 'cards' }, { type: 'next' }, { type: 'openCard' }).w;
  assert.equal(JSON.stringify(w.rest), rest); assert.equal(w.focus, 1);
  w = R(w, { type: 'pause' }).w; assert.ok(w.rest.pausedAt);
  w = R(w, { type: 'resume' }).w; assert.equal(w.rest.pausedAt, null);
});

test('swiping between lifts in the ring changes the focus only within the cards', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  assert.equal(R(w, { type: 'ringNav', dir: -1 }).events.length, 0);
  assert.equal(R(w, { type: 'ringNav', dir: -1 }).w.focus, 0);
  assert.equal(R(w, { type: 'ringNav', dir: 1 }).w.focus, 1);
  assert.equal(R(R(w, { type: 'ringNav', dir: 1 }).w, { type: 'ringNav', dir: 1 }).w.focus, 2);
  assert.equal(R(run(w, { type: 'ringNav', dir: 1 }, { type: 'ringNav', dir: 1 }).w, { type: 'ringNav', dir: 1 }).w.focus, 2);
});

test('plates: prescribed sets use the server plan, other weights the greedy stack; PowerBlock has none', () => {
  const { w } = fresh();
  const s = card(w, 'squat').steps.find((x) => x.slot === 'squat:work:3');
  assert.deepEqual(platesFor(w, s, 205), [25, 25, 15, 10, 5]);
  assert.deepEqual(platesFor(w, s, 155), [45, 10]);
  const row = card(w, 'squat').steps.find((x) => x.slot === 'one_arm_row:1');
  assert.deepEqual(platesFor(w, row, 30), []);
});

test('rest timer: absolute timestamps, pause and resume, same numbers after a restore', () => {
  const r = newRest({ now: 0, target: 180, after: 'x' });
  assert.equal(restView(r, 125_000).elapsed, 125);
  assert.equal(restView(r, 181_000).over, true);
  assert.equal(mmss(125), '2:05');
  assert.equal(restView({ ...r, pausedAt: 60_000 }, 600_000).elapsed, 60);
});

test('buzz: fires at the target and again at target + offset, once each; stale ones are marked silently', () => {
  let r = newRest({ now: 0, target: 180 });
  assert.deepEqual(buzzDue(r, 179_000), { fire: false, buzzes: 0 });
  assert.deepEqual(buzzDue(r, 181_000), { fire: true, buzzes: 1 });
  r = { ...r, buzzes: 1 };
  assert.deepEqual(buzzDue(r, 182_000), { fire: false, buzzes: 1 });
  assert.deepEqual(buzzDue(r, 180_000 + 181_000), { fire: true, buzzes: 2 });
  assert.deepEqual(buzzDue({ ...r, buzzes: 0 }, 600_000), { fire: false, buzzes: 2 });
  assert.deepEqual(buzzDue(r, 181_000, { enabled: false }), { fire: false, buzzes: 1 });
});

test('draft recovery: JSON round trip restores the same card, set, draft numbers and rest timer', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }, { type: 'complete' }, { type: 'step', field: 'reps', dir: 1 }, { type: 'addSet' }).w;
  const saved = JSON.parse(JSON.stringify(w));
  const { w: back, repaired } = restoreWorkout(saved);
  assert.deepEqual(repaired, []);
  assert.deepEqual(back, w);
  assert.equal(back.cards[0].steps[back.cards[0].cur].slot, 'squat:work:2');
  const t = w.rest.startedAt + 100_000;
  assert.deepEqual(restView(back.rest, t), restView(w.rest, t));
  assert.equal(initialView(back), 'workout');
});

test('draft recovery: ended or backgrounded workouts open Today; damage is repaired or refused, never thrown', () => {
  const { w } = fresh();
  assert.equal(initialView({ ...w, view: 'today' }), 'today');
  assert.equal(initialView(R(w, { type: 'end' }).w), 'today');
  assert.equal(initialView(null), 'today');
  assert.equal(restoreWorkout(null).w, null);
  assert.equal(restoreWorkout({ v: 99 }).reason, 'version');
  assert.equal(restoreWorkout({ v: 2, cards: [] }).reason, 'shape');
  const bad = JSON.parse(JSON.stringify(w));
  bad.cards[0].cur = 9999; bad.cards[0].draft = null; bad.rest = { startedAt: 'x' }; bad.focus = 99;
  const r = restoreWorkout(bad);
  assert.deepEqual(r.repaired.sort(), ['cur', 'draft', 'focus', 'rest']);
  assert.equal(r.w.cards[0].cur, 0); assert.equal(typeof r.w.cards[0].draft.reps, 'number'); assert.equal(r.w.rest, null); assert.equal(r.w.focus, 0);
});

test('undoing a swap never touches what was logged since: the log stays, names and rep ranges go back', () => {
  let { w } = fresh();
  w = run(w, { type: 'ringNav', dir: 1 }, { type: 'openCard' }, { type: 'skipWarmups' }, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }).w;   // bench: work 1..3, FSL 1; on face_pull:1
  assert.equal(cur(w).slot, 'face_pull:1');
  w = R(w, { type: 'swap', name: 'DB rear-delt fly' }).w;
  assert.equal(cur(w).equipment, 'powerblock');
  w = R(w, { type: 'complete' }).w;                                                       // logs face_pull:1 as the fly
  const u = R(w, { type: 'undo' });
  assert.equal(u.w.cards[1].log['face_pull:1'].reps, 12);                                 // still logged
  assert.equal(u.w.cards[1].log['face_pull:1'].name, 'DB rear-delt fly');                  // and remembers what it was at the time
  assert.ok(u.w.cards[1].steps.filter((s) => s.accessory).every((s) => s.name === 'Pulley face pull' && s.equipment === 'pulley'));
  assert.equal(u.w.cards[1].steps.find((s) => s.slot === 'face_pull:2').repsMax, 15);
  assert.deepEqual(u.events.map((e) => e.payload), [{ accessory: 'face_pull', to: 'Pulley face pull' }]);
});

test('undoing a skipped last set re-opens only that set; other lifts logged meanwhile stay', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  for (let i = 0; i < w.cards[0].steps.length; i++) w = R(w, { type: 'skip' }).w;        // skip the whole squat card
  assert.equal(w.screen, 'ring'); assert.equal(w.focus, 1);
  w = run(w, { type: 'complete' }).w;                                                      // bench's first set logged meanwhile
  w.undo = { ...w.undo, until: clock + 5000 };
  const u = R(w, { type: 'undo' });
  assert.equal(u.w.cards[1].log['bench:warmup:1'].status, 'done');
  assert.equal(u.w.screen, 'ring'); assert.equal(u.w.focus, 0); assert.equal(cur(u.w).slot, 'one_arm_row:5');
  assert.equal(u.w.cards[0].log['one_arm_row:5'], undefined);
});

test('leaving a lift mid-way and coming back keeps its place and the rest timer', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }).w;
  const rest = JSON.stringify(w.rest), at = w.cards[0].cur;
  w = run(w, { type: 'cards' }, { type: 'next' }, { type: 'openCard' }, { type: 'cards' }, { type: 'prev' }, { type: 'openCard' }).w;
  assert.equal(w.cards[0].cur, at); assert.equal(w.focus, 0); assert.equal(JSON.stringify(w.rest), rest);
});

test('a double tap on Complete set logs one set, not the next one at its prescribed numbers', () => {
  const w0 = fresh().w;
  const a = reduce(w0, { type: 'complete' }, { now: T0 + 10_000, newId: ids });
  assert.equal(a.events.length, 1);
  const b = reduce(a.w, { type: 'complete' }, { now: T0 + 10_050, newId: ids });          // 50 ms later: the same tap again
  assert.equal(b.events.length, 0); assert.equal(b.w, a.w);
  const c = reduce(a.w, { type: 'complete' }, { now: T0 + 10_000 + 600, newId: ids });    // a real second set, 600 ms later
  assert.equal(c.events.length, 1);
  assert.notEqual(c.events[0].payload.slot, a.events[0].payload.slot);
  const d = reduce(a.w, { type: 'complete' }, { now: T0 + 5_000, newId: ids });           // the clock stepping back never locks the button
  assert.equal(d.events.length, 1);
});

test('summary: only lifted working sets count as done; skipped sets are counted apart', () => {
  let w = fresh().w;
  w = run(w, { type: 'complete' }, { type: 'skipWarmups' }, { type: 'skip' }).w;
  const sm = summary(w, clock);
  assert.equal(sm.done, 0); assert.equal(sm.skipped, 1);
});

test('chaos: the deck cannot move while the ring is open, and a saved ring on the Add accessory slot is repaired on restore', () => {
  let w = fresh().w;
  w = run(w, { type: 'openCard' }).w;
  assert.equal(w.screen, 'ring');
  for (const a of [{ type: 'next' }, { type: 'prev' }, { type: 'focus', i: w.cards.length }]) { const r = R(w, a); assert.equal(r.w.focus, w.focus); assert.equal(r.w.screen, 'ring'); assert.deepEqual(r.events, []); }
  const bad = JSON.parse(JSON.stringify(w)); bad.focus = bad.cards.length; bad.screen = 'ring';
  const r = restoreWorkout(bad);
  assert.equal(r.w.screen, 'cards'); assert.equal(r.w.focus, bad.cards.length); assert.ok(r.repaired.includes('screen'));
});

test('discard: the one event is session_deleted for the active session; nothing else is queued', () => {
  let { w } = fresh();
  const r = run(w, { type: 'complete' });
  assert.ok(loggedCount(r.w) >= 1);
  const d = discardWorkout(r.w, state);
  assert.deepEqual(d.events.map((e) => [e.type, e.session_id, e.program_id]), [['session_deleted', 'S1', rx.program_id]]);
  assert.deepEqual(d.events[0].payload, { reason: 'discarded' });
});

test('discard: loggedCount counts logged sets only (none at the start, skipped ones never)', () => {
  const { w } = fresh();
  assert.equal(loggedCount(w), 0);
  const a = run(w, { type: 'complete' });
  assert.equal(loggedCount(a.w), 1);
  const b = run(a.w, { type: 'skip' });
  assert.equal(loggedCount(b.w), 1);
});

test('discard: the cached next session goes back to the discarded workout\'s own prescription, and Today is not stale', () => {
  const { w } = fresh();
  const advanced = { ...state, next_session: { ...state.next_session, seq: rx.seq + 1, title: 'Session B' }, tms: { x: 1 } };
  const d = discardWorkout(w, advanced);
  assert.equal(d.cache.next_session.seq, rx.seq);
  assert.deepEqual(d.cache.next_session, rx);
  assert.equal(d.cache.tms.x, 1);                          // the rest of the cache is kept
  assert.notEqual(d.cache.next_session, w.rx);             // a copy, not the live workout's object
  assert.equal(advanced.next_session.seq, rx.seq + 1);     // the input is not mutated
  assert.equal(nextIsStale(d.cache, d.lastStartedSeq), false);
  assert.equal(discardWorkout({ ...w, seq: 5 }, null).lastStartedSeq, 4);
  assert.equal(discardWorkout({ ...w, seq: 0 }, null).lastStartedSeq, null);
  // without the reset, the guard would have blocked Start
  assert.equal(nextIsStale(d.cache, rx.seq), true);
});

test('an AMRAP set sent as kind "amrap" is a work set with amrap=true: labels run Set 1-3, Top set and results include it', async () => {
  const rx2 = JSON.parse(JSON.stringify(rx));
  const sq = rx2.lifts[0];
  const a = sq.sets.find((s) => s.slot === 'squat:work:3');
  Object.assign(a, { slot: 'squat:amrap:1', kind: 'amrap', n: 1, amrap: true, label: null });
  const { w } = startWorkout(rx2, { sessionId: 'S9', now: T0 });
  const works = card(w, 'squat').steps.filter((s) => s.sec === 'work');
  assert.deepEqual(works.map((s) => s.label), ['Set 1', 'Set 2', 'Set 3']);
  assert.deepEqual(works.map((s) => s.kind), ['work', 'work', 'work']);
  assert.equal(works[2].amrap, true); assert.equal(works[2].ringKind, 'amrap'); assert.equal(works[2].slot, 'squat:amrap:1');
  const { cardFacts } = await import('../src/ui/cards.js');
  assert.match(cardFacts(card(w, 'squat'), {}).top, /205 × 5\+/);
  const { liftResults } = await import('../src/logic/results.js');
  const lr = liftResults(w, []).find((x) => x.lift === 'squat');
  assert.equal(lr.amrap, true);
});

test('cards: the glance line keeps the per-hand unit ("50/hand × 10" tight, "LB / HAND" under "50 × 10"); a long accessory name stays off the ring arc', async () => {
  const { nextLine } = await import('../src/ui/cards.js');
  const { w } = fresh();
  const lat = card(w, 'lateral_raise');
  lat.draft = { weight: 50, reps: 10 };
  const n = nextLine(lat);
  assert.equal(n.short, '50 × 15'); assert.equal(n.tight, '50/hand × 15'); assert.equal(n.unit, 'lb / hand'); assert.match(n.text, /50 lb \/ hand × 15/);
  const sq = nextLine(card(w, 'squat'));
  assert.equal(sq.unit, null); assert.equal(sq.tight, '45 × 5');
  const lg = card(w, 'lateral_raise'); lg.steps.forEach((s) => { s.group = 'SEATED LEANING LATERAL RAISE, SLOW NEGATIVES'; });
  assert.ok(ringFor(w, lg).every((d) => d.group === ''), 'a group name over 20 characters is left off the arc');
  assert.ok(ringFor(w, card(w, 'squat')).some((d) => d.group === 'WARM-UP'));
});

/* ---- ring: next lift in place (U32), undo after every skip (U2), cover next line and Back label (U34, U26) ---- */
test('U32: the last set of a lift opens the next lift\'s ring, the rest timer carries on and remembers the lift it began on', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  w = logCard(w).w;
  assert.equal(w.screen, 'ring'); assert.equal(w.focus, 1); assert.equal(w.cards[0].done, true);
  assert.ok(w.rest); assert.equal(w.rest.card, 'squat'); assert.notEqual(w.rest.card, w.cards[w.focus].key);
  assert.equal(cur(w).slot, w.cards[1].steps[0].slot);
  // the deck is one tap away and keeps the same lift centred
  const c = R(w, { type: 'cards' }).w;
  assert.equal(c.screen, 'cards'); assert.equal(c.focus, 1);
});

test('U32: correcting a finished lift\'s set goes back to the cards, not on to the next lift; skipped-then-logged too', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  w = logCard(w).w;                                                 // squat done, ring on bench
  w = R(R(w, { type: 'ringNav', dir: -1 }).w, { type: 'open', i: 2 }).w;   // back on squat: tap a ring dot
  assert.equal(w.cards[0].editing, true);
  assert.deepEqual(R(w, { type: 'complete' }).events, [], 'Save with the same weight and reps is no correction');
  w = R(w, { type: 'step', field: 'reps', dir: 1 }).w;
  const o = R(w, { type: 'complete' });
  assert.equal(o.events[0].type, 'set_corrected');
  assert.equal(o.w.screen, 'cards'); assert.equal(o.w.cards[0].done, true);
  // a lift finished by logging its last open set after an earlier skip is a hand-over, not a correction: the next lift opens
  let v = R(fresh().w, { type: 'openCard' }).w;
  v = R(v, { type: 'skip' }).w;
  v = run(v, ...Array.from({ length: v.cards[0].steps.length - 1 }, () => ({ type: 'complete' }))).w;
  assert.equal(v.cards[0].done, true); assert.equal(v.screen, 'ring'); assert.equal(v.focus, 1);
});

test('U32: the last lift still ends on the cards (Add accessory), and a skip that finishes the lift opens the next one', () => {
  let { w } = fresh();
  for (let k = 0; k < w.cards.length; k++) {
    if (w.screen !== 'ring') w = R(w, { type: 'openCard' }).w;
    w = logCard(w).w;
  }
  assert.equal(w.screen, 'cards'); assert.equal(w.focus, w.cards.length);
});

test('U2: every Skip raises the undo strip; Undo restores that one set to not-done and sends set_unskipped', () => {
  let { w } = fresh();
  w = run(R(w, { type: 'openCard' }).w, { type: 'skipWarmups' }).w;          // on Work 1
  const s = R(w, { type: 'skip' });
  assert.equal(s.w.undo.text, 'Skipped Set 1'); assert.equal(s.w.undo.kind, 'skip');
  const u = R(s.w, { type: 'undo' });
  assert.deepEqual(u.events.map((e) => [e.type, e.payload.slot]), [['set_unskipped', 'squat:work:1']]);
  assert.equal(u.w.cards[0].log['squat:work:1'], undefined); assert.equal(cur(u.w).slot, 'squat:work:1'); assert.equal(u.w.undo, null);
  // skipped sets stay in the log (append-only): the skip event is never retracted, the inverse is a new event
  assert.equal(s.events[0].type, 'set_skipped');
});

test('U2: Skip warm-ups says how many and Undo brings every one of them back; one logged since stays logged', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  const o = R(w, { type: 'skipWarmups' });
  assert.equal(o.w.undo.text, 'Skipped 4 warm-ups');
  const u = R(o.w, { type: 'undo' });
  assert.deepEqual(u.events.map((e) => e.payload.slot), ['squat:bar:1', 'squat:warmup:1', 'squat:warmup:2', 'squat:warmup:3']);
  assert.equal(u.w.cards[0].steps.filter((s) => u.w.cards[0].log[s.id]).length, 0); assert.equal(cur(u.w).slot, 'squat:bar:1');
  // warm-up 2 is logged late from its ring dot inside the 8 s: Undo leaves it alone and sends no inverse for it
  let v = R(o.w, { type: 'open', i: 2 }).w;
  v = R(v, { type: 'complete' }).w;
  const p = R(v, { type: 'undo' });
  assert.deepEqual(p.events.map((e) => e.payload.slot), ['squat:bar:1', 'squat:warmup:1', 'squat:warmup:3']);
  assert.equal(p.w.cards[0].log['squat:warmup:2'].status, 'done');
  // a single remaining warm-up reads in the singular
  let one = R(fresh().w, { type: 'openCard' }).w;
  one = run(one, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }).w;      // bar, warm-up 1, warm-up 2 logged
  assert.equal(R(one, { type: 'skipWarmups' }).w.undo.text, 'Skipped 1 warm-up');
});

test('the ring has no back-a-set action any more: tapping a dot (open) is the only way to a previous set', () => {
  let { w } = fresh();
  w = R(w, { type: 'openCard' }).w;
  const r = R(w, { type: 'back' });
  assert.equal(r.events.length, 0); assert.equal(r.w.cards[0].cur, w.cards[0].cur);
});

test('U34: the cover\'s Next line is the set after this one, with its numbers; none on the last open set', () => {
  let { w } = fresh();
  w = run(R(w, { type: 'openCard' }).w, { type: 'skipWarmups' }).w;          // on Work 1
  const n = nextAfter(w.cards[0]);
  assert.equal(n.label, 'Set 2'); assert.equal(n.weight, w.cards[0].steps.find((s) => s.slot === 'squat:work:2').weight); assert.equal(n.reps, 5);
  const last = JSON.parse(JSON.stringify(w.cards[0]));
  for (const s of last.steps.slice(0, -1)) last.log[s.id] = { status: 'done', weight: s.weight, reps: s.reps };
  last.cur = last.steps.length - 1;
  assert.equal(nextAfter(last), null);
  assert.equal(nextAfter({ ...last, done: true }), null);
});

test('undoing an added accessory drops the held event: nothing is ever sent, the card goes, focus returns', () => {
  const { w } = fresh();
  const row = rx.catalog.find((c) => c.name === 'Hammer curl');
  const o = R(w, { type: 'addAccessory', row });
  const n = o.w.cards.length;
  const nav = R(R(o.w, { type: 'openCard' }).w, { type: 'cards' });
  assert.equal(nav.events.length, 0); assert.ok(nav.w.pendingAdd, 'navigation keeps the event held');
  const u = R(nav.w, { type: 'undo' });
  assert.equal(u.events.length, 0); assert.equal(u.w.cards.length, n - 1); assert.equal(u.w.pendingAdd, null); assert.equal(u.w.undo, null);
  assert.equal(u.w.screen, 'cards'); assert.equal(u.w.focus, w.focus);
});

test('an added accessory is sent when the strip closes, is dismissed, or anything is logged on it, always before its sets', () => {
  const { w } = fresh();
  const row = rx.catalog.find((c) => c.name === 'Hammer curl');
  const o = R(w, { type: 'addAccessory', row });
  const types = (r) => r.events.map((e) => e.type);
  assert.deepEqual(types(R(o.w, { type: 'dismiss' })), ['accessory_added']);
  assert.deepEqual(types(reduce(o.w, { type: 'buzzed', buzzes: 1 }, { now: clock + 9000, settings: {} })), ['accessory_added'], 'expired');
  const lg = R(R(o.w, { type: 'openCard' }).w, { type: 'complete' });
  assert.deepEqual(types(lg).slice(0, 2), ['accessory_added', 'set_logged']);
  assert.equal(lg.w.pendingAdd, null); assert.equal(lg.w.undo, null);
  assert.equal(types(R(o.w, { type: 'end' }))[0], 'accessory_added');
  // a later undo can no longer remove it
  assert.equal(R(lg.w, { type: 'undo' }).w.cards.length, o.w.cards.length);
});

test('D1: Skip set and Not done on a logged set keep the rest timer, open no undo strip, and send set_skipped / set_cleared', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }, { type: 'complete' }, { type: 'complete' }).w;     // bar + two warm-ups logged, rest running
  const rest = w.rest; assert.ok(rest);
  const slot1 = w.cards[0].steps[1].slot, slot2 = w.cards[0].steps[2].slot;
  let o = R(w, { type: 'open', i: 1 });
  assert.equal(o.w.cards[0].editing, true);
  const s = R(o.w, { type: 'skip' });
  assert.deepEqual(s.events.map((e) => [e.type, e.payload.slot]), [['set_skipped', slot1]]);
  assert.equal(s.w.cards[0].log[w.cards[0].steps[1].id].status, 'skipped');
  assert.equal(s.w.undo, null, 'no undo strip'); assert.deepEqual(s.w.rest, rest, 'the rest timer is untouched');
  assert.equal(s.w.cards[0].editing, false); assert.equal(s.w.cards[0].cur, 3, 'back on the first open set');
  assert.equal(R(R(s.w, { type: 'open', i: 1 }).w, { type: 'skip' }).events.length, 0, 'an already skipped set cannot be skipped again');
  const n = R(R(s.w, { type: 'open', i: 2 }).w, { type: 'notDone' });
  assert.deepEqual(n.events.map((e) => [e.type, e.payload.slot]), [['set_cleared', slot2]]);
  assert.equal(n.w.cards[0].log[w.cards[0].steps[2].id], undefined); assert.equal(n.w.cards[0].cur, 2, 'the cleared set is the open one again');
  assert.equal(n.w.cards[0].editing, false); assert.equal(n.w.undo, null); assert.deepEqual(n.w.rest, rest);
  // Not done needs a logged set on screen; Complete logs the cleared set again with a plain set_logged
  assert.equal(R(n.w, { type: 'notDone' }).events.length, 0);
  assert.equal(R(n.w, { type: 'complete' }).events[0].type, 'set_logged');
});

test('rest targets: the week-1 calibration set runs the AMRAP rest, the partner set ends the pair on that lift\'s FSL rest', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }).w;
  w = run(w, { type: 'complete' }, { type: 'complete' }).w;                              // work 1, 2
  assert.equal(cur(w).slot, 'squat:work:3');
  assert.equal(cur(w).calibration, true);                                                 // the server sends this 85% set amrap=false; its label makes the step AMRAP
  let r = R(w, { type: 'complete' });
  assert.equal(r.w.rest.target, rx.settings.rest_targets.amrap);
  assert.notEqual(r.w.rest.target, rx.settings.rest_targets.work);
  // FSL into the row: the per-lift FSL target wins over the global one, and not the accessory rest
  const settings = { rest_targets: { ...rx.settings.rest_targets, 'squat:supplemental': 135, 'bench:supplemental': 105, accessory: 165 } };
  r = reduce(r.w, { type: 'complete' }, { now: (clock += 1000), newId: () => `id-${++idn}`, settings });          // FSL 1, straight into the partner
  assert.equal(r.w.rest, null);
  r = reduce(r.w, { type: 'complete' }, { now: (clock += 1000), newId: () => `id-${++idn}`, settings });          // the row
  assert.equal(r.w.rest.target, 135);
});

test('undo strip: a skipped set that is logged, then D1-skipped again, is not brought back by the old Undo', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skip' }).w;                              // skip the bar set: the strip is open
  const s0 = w.cards[0].steps[0];
  assert.equal(w.undo.kind, 'skip');
  w = run(w, { type: 'open', i: 0 }, { type: 'complete' }).w;                        // tap its dot, Complete: logged
  assert.equal(w.undo, null, 'the strip had only this set, and it is logged now');
  // two sets skipped together: logging one leaves the strip for the other
  let o = run(R(w, { type: 'skipWarmups' }).w);
  w = o.w; assert.ok(w.undo && w.undo.steps.length > 1);
  const first = w.undo.steps[0], i = w.cards[0].steps.findIndex((x) => x.id === first);
  const n = w.undo.steps.length;
  w = run(w, { type: 'open', i }, { type: 'complete' }).w;
  assert.equal(w.undo.steps.length, n - 1); assert.ok(!w.undo.steps.includes(first));
  assert.ok(!w.undo.inverse.some((e) => e.payload.slot === s0.slot || e.payload.slot === w.cards[0].steps[i].slot));
  // log, reopen, Skip set (D1), then Undo: nothing is un-skipped for that set
  const j = w.cards[0].steps.findIndex((x) => x.id === w.undo.steps[0]);
  const slotJ = w.cards[0].steps[j].slot;
  w = run(w, { type: 'open', i: j }, { type: 'complete' }).w;
  const before = w.undo ? w.undo.steps.slice() : [];
  w = run(w, { type: 'open', i: j }, { type: 'skip' }).w;
  const u = R(w, { type: 'undo' });
  assert.ok(!u.events.some((e) => e.type === 'set_unskipped' && e.payload.slot === slotJ), 'phone and server agree: the set stays skipped');
  assert.equal(u.w.cards[0].log[w.cards[0].steps[j].id].status, 'skipped');
  assert.ok(!before.includes(w.cards[0].steps[j].id));
});

test('an AUX set added on an FSL partner row runs that lift\'s own FSL rest', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'skipWarmups' }).w;
  const c = w.cards[0], p = c.steps.findIndex((x) => x.accessory && x.partnerOf === 'supplemental');
  assert.ok(p > 0);
  w = R(w, { type: 'open', i: p }).w;
  w = R(w, { type: 'addSet' }).w;
  const ai = w.cards[0].steps.findIndex((x) => x.aux);
  assert.ok(ai > p); assert.equal(w.cards[0].steps[ai].pairLift, 'squat');
  w = R(w, { type: 'open', i: ai }).w;
  const settings = { rest_targets: { ...rx.settings.rest_targets, 'squat:supplemental': 150, supplemental: 120, accessory: 75 } };
  const r = reduce(w, { type: 'complete' }, { now: (clock += 1000), newId: () => `id-${++idn}`, settings });
  assert.equal(r.w.rest.target, 150);
});

test('restKindOf: a calibration set whose step lost its amrap flag still takes the AMRAP rest', () => {
  assert.equal(restKindOf({ kind: 'work', amrap: false, calibration: true }), 'amrap');
  assert.equal(restKindOf({ kind: 'work', amrap: false, calibration: false }), 'work');
  assert.equal(restKindOf({ kind: 'accessory', accessory: true, partnerOf: 'supplemental' }), 'supplemental');
  assert.equal(restKindOf({ kind: 'accessory', accessory: true, partnerOf: null }), 'accessory');
});

test('rest telemetry: pause, resume and the on-time target send rest_event once each, nothing is sent for repeats', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }).w;                  // a rest is running, the next set is on screen
  const slot = cur(w).slot;
  const kinds = (r) => r.events.map((e) => e.type === 'rest_event' ? e.payload.kind : e.type);
  let r = R(w, { type: 'pause' }); w = r.w;
  assert.deepEqual(r.events.map((e) => e.payload), [{ kind: 'pause', slot_after: slot }]);
  assert.equal(r.events[0].session_id, 'S1');
  assert.deepEqual(kinds(R(w, { type: 'pause' })), [], 'already paused');
  r = R(w, { type: 'resume' }); w = r.w;
  assert.deepEqual(kinds(r), ['resume']);
  assert.deepEqual(kinds(R(w, { type: 'resume' })), [], 'not paused');
  assert.deepEqual(kinds(R(w, { type: 'buzzed', buzzes: 1, onTime: true })), ['target_reached']);
  assert.deepEqual(kinds(R(w, { type: 'buzzed', buzzes: 1, onTime: false })), [], 'a stale buzz is not a real moment');
  const b = R(w, { type: 'buzzed', buzzes: 1, onTime: true }).w;
  assert.deepEqual(kinds(R(b, { type: 'buzzed', buzzes: 2, onTime: true })), [], 'the second buzz is not the target');
  assert.deepEqual(kinds(R({ ...w, rest: null }, { type: 'pause' })), [], 'no rest, no event');
});

test('rest telemetry: the app going away is sent once, coming back only after going away', () => {
  let { w } = fresh();
  w = run(w, { type: 'openCard' }, { type: 'complete' }).w;
  assert.deepEqual(R(w, { type: 'visibility', hidden: false }).events, [], 'never hidden: nothing to come back from');
  let r = R(w, { type: 'visibility', hidden: true }); w = r.w;
  assert.deepEqual(r.events.map((e) => e.payload.kind), ['app_hidden']);
  assert.equal(R(w, { type: 'visibility', hidden: true }).events.length, 0);
  r = R(w, { type: 'visibility', hidden: false }); w = r.w;
  assert.deepEqual(r.events.map((e) => e.payload.kind), ['app_visible']);
  assert.equal(R(w, { type: 'visibility', hidden: false }).events.length, 0);
  assert.equal(R({ ...w, ended: true }, { type: 'visibility', hidden: true }).events.length, 0, 'an ended workout sends nothing');
});

test('rest: targetOnTime is true only in the moment after the target, not for a buzz found long overdue', () => {
  const r = newRest({ now: 0, target: 60, after: '' });
  assert.equal(targetOnTime(r, 59_000), false);
  assert.equal(targetOnTime(r, 60_500), true);
  assert.equal(targetOnTime(r, 70_000), false);
  assert.equal(targetOnTime({ ...r, pausedAt: 1 }, 60_500), false);
});
