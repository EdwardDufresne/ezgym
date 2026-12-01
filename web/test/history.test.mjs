import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlayList, groupSessions, countsLine, applyPending, buildDetail, groupRows, findRow, startEdit, stepEdit, editChanged, correctionEvents, deleteEvent, restoreEvent, setCountOf, accCountOf, resultsOf, waitingIds } from '../src/logic/history.js';
import { routeBack } from '../src/logic/back.js';

const fx = (n) => JSON.parse(readFileSync(new URL('./fixtures/' + n, import.meta.url)));
const detail = fx('history_detail.json');
const list = fx('history_list.json').sessions;
const state = fx('state_A.json');
const catalog = state.next_session.catalog;
const pend = (type, payload, n, sid = detail.id, at = '2026-11-27T10:00:00.000Z') => ({ n, id: 'e' + n, status: 'pending', event: { id: 'e' + n, type, session_id: sid, at, payload } });
const model = (entries = []) => buildDetail(applyPending(detail, entries), { catalog });
const row = (secs, id) => findRow(secs, id);
const INV = detail.plates.inventory;

test('the list counts working sets only, like Today and Workout complete', () => {
  assert.equal(countsLine(list[0]), `${list[0].work_logged} working sets logged${list[0].work_skipped ? ` · ${list[0].work_skipped} skipped` : ''}`);
  assert.ok(list[0].work_logged < list[0].sets_logged, 'warm-ups are not in the count');
  assert.equal(countsLine({ sets_logged: 30, sets_skipped: 2 }), '30 sets logged incl. warm-ups · 2 skipped', 'an old cached list says what it counts');
  const sections = model();
  assert.equal(setCountOf(sections) + accCountOf(sections), detail.work_logged, 'the fixture is an old server that counted accessories as working sets; the detail splits them');
  assert.ok(accCountOf(sections) > 0 && setCountOf(sections) < detail.work_logged);
  // a server that splits them: work sets, accessory sets apart, skipped across both
  assert.equal(countsLine({ work_logged: 16, work_skipped: 1, accessory_done: 13, accessory_skipped: 1, sets_logged: 36, sets_skipped: 2 }), '16 work sets · 13 accessory · 2 skipped');
  assert.equal(countsLine({ working_sets_done: 16, working_sets_skipped: 0, accessory_done: 0, accessory_skipped: 0, sets_logged: 23, sets_skipped: 0 }), '16 work sets');
});

test('main results for the list come from the server top sets', () => {
  const r = resultsOf(list[0]);
  assert.deepEqual(r.map((x) => x.lift), ['squat', 'bench'].filter((l) => list[0].top_sets.some((t) => t.lift === l)));
  assert.equal(r.find((x) => x.lift === 'bench').reps, 8);
});

test('sessions group by block and week, newest first', () => {
  const rows = [{ block_key: 'leader_1', wave: 1 }, { block_key: 'leader_1', wave: 1 }, { block_key: 'leader_1', wave: 0 }];
  const g = groupSessions(rows, [{ key: 'leader_1', name: 'Leader 1' }]);
  assert.deepEqual(g.map((x) => [x.label, x.rows.length]), [['Leader 1 · week 2', 2], ['Leader 1 · week 1', 1]]);
});

test('delete and restore show at once from the unsent events, and the last one wins', () => {
  const a = { id: 'a', status: 'done' }, b = { id: 'b', status: 'deleted' };
  let o = overlayList([a, b], []);
  assert.deepEqual([o.shown.map((x) => x.id), o.deleted.map((x) => x.id)], [['a'], ['b']]);
  o = overlayList([a, b], [pend('session_deleted', {}, 1, 'a'), pend('session_restored', {}, 2, 'b')]);
  assert.deepEqual([o.shown.map((x) => x.id), o.deleted.map((x) => x.id)], [['b'], ['a']]);
  assert.equal(o.shown[0].status, 'done');
  assert.equal(o.shown[0].waiting, 1);
  o = overlayList([a], [pend('session_deleted', {}, 1, 'a'), pend('session_restored', {}, 2, 'a')]);
  assert.equal(o.shown.length, 1, 'delete then undo is back in the list');
  o = overlayList([a], [{ ...pend('session_deleted', {}, 1, 'a'), status: 'rejected' }]);
  assert.equal(o.shown.length, 1, 'a rejected event changes nothing on screen');
  assert.deepEqual([...waitingIds([pend('set_corrected', {}, 1, 'a')])], ['a']);
});

test('the detail has the workout rows: every set grouped by lift and section, skipped sets marked', () => {
  const s = model();
  assert.deepEqual(s.map((x) => x.key).slice(0, 2), ['squat', 'bench']);
  const squat = s[0];
  assert.deepEqual(groupRows(squat.rows).map((g) => g.label).slice(0, 3), ['WARM-UP', 'WORK', 'FSL · ROW'], 'warm-ups, work, FSL with its paired accessory');
  assert.equal(row(s, 'squat:work:3').row.status, 'skipped');
  assert.equal(row(s, 'squat:warmup:1').row.status, 'skipped');
  assert.equal(row(s, 'squat:work:1').row.status, 'logged');
  assert.equal(row(s, 'bench:work:3').row.reps, 8);
  assert.equal(squat.result, null, 'no top set logged: no result');
  assert.equal(s.find((x) => x.key === 'bench').result.reps, 8);
  assert.equal(s.find((x) => x.key === 'bench').result.e1rm, Math.round(152.5 * (1 + 8 / 30)));
  const aux = squat.rows.filter((r) => r.aux);
  assert.equal(aux.length, 1);
  assert.equal(aux[0].label, 'AUX 1');
  assert.equal(aux[0].reps, 5);
});

test('correcting a logged set sends set_corrected with reps and weight', () => {
  const s = model(), r = row(s, 'squat:work:1').row;
  let ed = startEdit(s, r.id);
  assert.deepEqual([ed.weight, ed.reps, ed.was], [r.weight, r.reps, 'logged']);
  assert.equal(editChanged(ed), false);
  assert.deepEqual(correctionEvents(ed, r, { sessionId: detail.id, programId: 'p', newId: () => 'x' }), [], 'nothing changed: nothing sent');
  ed = stepEdit(ed, r, 'reps', 1, INV);
  ed = stepEdit(ed, r, 'weight', 1, INV);
  const evs = correctionEvents(ed, r, { sessionId: detail.id, programId: 'newborn_531', newId: () => 'x' });
  assert.equal(evs.length, 1);
  assert.deepEqual(evs[0], { type: 'set_corrected', session_id: detail.id, program_id: 'newborn_531', payload: { slot: 'squat:work:1', reps: r.reps + 1, weight: ed.weight } });
  assert.ok(ed.weight > r.weight);
});

test('a skipped set opens on its prescription and un-skips when saved (reps are sent)', () => {
  const s = model(), r = row(s, 'squat:work:3').row;
  const ed = startEdit(s, r.id);
  assert.equal(ed.was, 'skipped');
  assert.equal(ed.weight, r.step.weight);
  assert.equal(ed.reps, r.step.reps);
  assert.equal(editChanged(ed), true, 'saving a skipped set always sends it');
  const [ev] = correctionEvents(ed, r, { sessionId: detail.id, programId: 'p', newId: () => 'x' });
  assert.equal(ev.type, 'set_corrected');
  assert.equal(ev.payload.reps, r.step.reps);
  assert.equal(ev.payload.weight, r.step.weight);
});

test('the weight stepper skips weights the plates of that day cannot make', () => {
  const s = model(), r = row(s, 'squat:work:1').row;
  const up = stepEdit(startEdit(s, r.id), r, 'weight', 1, INV);
  const down = stepEdit(startEdit(s, r.id), r, 'weight', -1, INV);
  assert.ok(up.weight - r.weight >= 5 && up.weight - r.weight <= 25, `up from ${r.weight} to ${up.weight}`);
  assert.ok(down.weight < r.weight);
  // with only 45 lb plates a 5 lb step must jump to 135 (45 + 2 x 45)
  const only45 = [{ plate: 45, count: 4 }];
  const ed = { ...startEdit(s, r.id), weight: 45 };
  assert.equal(stepEdit(ed, r, 'weight', 1, only45).weight, 135);
  assert.equal(stepEdit({ ...ed, reps: 0 }, r, 'reps', -1, INV).reps, 0, 'reps stop at 0');
});

test('an AUX set is corrected in place: one aux_set_corrected on the same aux_id', () => {
  const s = model(), a = s[0].rows.find((r) => r.aux);
  let ed = startEdit(s, a.id);
  assert.deepEqual([ed.weight, ed.reps], [155, 5]);
  ed = stepEdit(ed, a, 'reps', 1, INV);
  const evs = correctionEvents(ed, a, { sessionId: detail.id, programId: 'p', newId: () => 'new-aux' });
  assert.deepEqual(evs.map((e) => e.type), ['aux_set_corrected']);
  assert.deepEqual(evs[0].payload, { aux_id: a.auxId, reps: 6, weight: 155 });
});

test('unsent corrections show at once, marked pending, and an unsent AUX correction changes the row in place', () => {
  const entries = [pend('set_corrected', { slot: 'squat:work:3', reps: 9, weight: 205 }, 1), pend('set_corrected', { slot: 'squat:work:1', reps: 6 }, 2)];
  const s = model(entries);
  const r = row(s, 'squat:work:3').row;
  assert.deepEqual([r.status, r.reps, r.weight, r.pending], ['logged', 9, 205, true], 'a skipped set is un-skipped on screen');
  assert.equal(row(s, 'squat:work:1').row.reps, 6);
  assert.equal(row(s, 'squat:work:2').row.pending, false);
  assert.equal(s[0].result.reps, 9, 'the lift result follows the correction on screen');
  assert.equal(applyPending(detail, entries).waiting, 2);
  const aux = model([pend('aux_set_corrected', { aux_id: '11111111-1111-4111-8111-111111111111', reps: 7, weight: 155 }, 1)]);
  const rows = aux[0].rows.filter((x) => x.aux);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].reps, rows[0].pending], [7, true]);
  assert.equal(applyPending(detail, [{ ...entries[0], status: 'rejected' }]).waiting, 0, 'rejected events are not waiting');
  assert.equal(JSON.stringify(detail).includes('"reps":9'), false, 'the cached server copy is never changed');
});

test('delete and restore are single events with the session id', () => {
  assert.deepEqual(deleteEvent({ id: 's1' }, 'p'), { type: 'session_deleted', session_id: 's1', program_id: 'p', payload: {} });
  assert.deepEqual(restoreEvent('s1', 'p'), { type: 'session_restored', session_id: 's1', program_id: 'p', payload: {} });
});

test('Android back closes the correction first, then pops the detail, then goes to the tab', () => {
  const base = { dialog: null, sheet: null, sheetMore: false, view: 'historyDetail', screen: 'cards', editing: false, navDepth: 1 };
  assert.equal(routeBack({ ...base, hdEdit: true }).type, 'cancelHdEdit');
  assert.equal(routeBack(base).type, 'pop');
  assert.equal(routeBack({ ...base, dialog: 'deleteSession', hdEdit: true }).type, 'closeDialog');
  assert.equal(routeBack({ ...base, view: 'deleted' }).type, 'pop');
  assert.deepEqual(routeBack({ ...base, view: 'history', navDepth: 0 }), { type: 'tab', to: 'today' });
});

test('overlayEntries keeps sent-but-unrefreshed events as pending so a delete never flickers back', async () => {
  const { overlayEntries, overlayList } = await import('../src/logic/history.js');
  const view = { entries: [], sent: [{ n: 1, status: 'pending', event: { type: 'session_deleted', session_id: 'S1' } }] };
  const { shown, deleted } = overlayList([{ id: 'S1', status: 'done' }], overlayEntries(view));
  assert.equal(shown.length, 0); assert.equal(deleted.length, 1);
});
