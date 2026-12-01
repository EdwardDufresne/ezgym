// A finished session kept on the phone for History: row, detail, corrections, list overlay and pruning.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorkout, reduce, summary } from '../src/logic/session.js';
import { localSession, localRows, pruneLocal, applyPending, buildDetail, setCountOf, findRow, startEdit, correctionEvents, overlayList, countsLine, resultsOf } from '../src/logic/history.js';

const state = JSON.parse(readFileSync(new URL('./fixtures/state_A.json', import.meta.url)));
const rx = state.next_session, catalog = rx.catalog;
let clock = 1_000_000, idn = 0;
const R = (w, a) => reduce(w, a, { now: (clock += 1000), newId: () => `id-${++idn}`, settings: {} });
const freshW = () => startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: 'S1', now: 1_000_000 }).w;

function finished() {
  let w = freshW();
  w = R(w, { type: 'openCard' }).w;
  for (let g = 0; g < 100 && !w.cards[0].done; g++) w = R(w, { type: 'complete' }).w;   // squat only; the ring then hands over to bench
  w = R(w, { type: 'end' }).w;
  return w;
}

test('a finished workout becomes a History row and detail like the server\'s, with the same counts', () => {
  const w = finished();
  const { row, detail } = localSession(w);
  const sm = summary(w, clock);
  assert.equal(row.id, 'S1'); assert.equal(row.local, true); assert.equal(row.status, 'done');
  assert.equal(row.work_logged, sm.mainDone); assert.equal(row.work_skipped, sm.mainSkipped);
  assert.equal(row.accessory_done, sm.accDone); assert.equal(row.accessory_skipped, sm.accSkipped);
  assert.equal(sm.done, sm.mainDone + sm.accDone);
  assert.equal(countsLine(row), `${sm.mainDone} work sets${sm.accDone ? ` · ${sm.accDone} accessory` : ''}${sm.skipped ? ` · ${sm.skipped} skipped` : ''}`);
  assert.equal(row.block_key, rx.block.key);
  const sections = buildDetail(applyPending(detail, []), { catalog });
  assert.equal(setCountOf(sections), sm.mainDone, 'the detail screen counts the same working sets');
  assert.deepEqual(resultsOf(row).map((r) => r.lift), ['squat'], 'only squat was lifted (its card finished)');
});

test('the local detail takes the same corrections as a synced one, queued as set_corrected on the session', () => {
  const w = finished();
  const { detail } = localSession(w);
  let sections = buildDetail(applyPending(detail, []), { catalog });
  const top = detail.prescription.lifts[0].sets.find((s) => s.slot === 'squat:work:3');
  const f = findRow(sections, top.slot);
  assert.equal(f.row.status, 'logged');
  const edit = { ...startEdit(sections, top.slot), reps: f.row.reps + 3 };
  const events = correctionEvents(edit, f.row, { sessionId: 'S1', programId: 'newborn_531', newId: () => 'x' });
  assert.deepEqual(events.map((e) => [e.type, e.session_id, e.payload.slot, e.payload.reps]), [['set_corrected', 'S1', top.slot, f.row.reps + 3]]);
  const pend = events.map((e, i) => ({ n: 99 + i, status: 'pending', event: { ...e, at: '2026-11-28T10:00:00.000Z' } }));
  sections = buildDetail(applyPending(detail, pend), { catalog });
  assert.equal(findRow(sections, top.slot).row.reps, f.row.reps + 3, 'the correction shows at once');
  assert.equal(findRow(sections, top.slot).row.pending, true);
});

test('local rows lead the list until the server lists them; deletes apply; pruning waits for the outbox to empty', () => {
  const w = finished();
  const ls = localSession(w), local = { S1: ls };
  const server = [{ id: 'old', status: 'done', started_at: '2026-11-20T00:00:00Z' }];
  assert.deepEqual(localRows(local, server).map((r) => r.id), ['S1']);
  assert.deepEqual(localRows(local, server.concat([{ id: 'S1' }])).map((r) => r.id), [], 'the server\'s own row wins once it lists the session');
  const q = (type, id) => ({ n: 1, status: 'pending', event: { type, session_id: id, payload: {} } });
  const o = overlayList(localRows(local, server).concat(server), [q('set_corrected', 'S1')]);
  assert.deepEqual(o.shown.map((h) => [h.id, h.waiting]), [['S1', 1], ['old', 0]]);
  assert.equal(overlayList(localRows(local, server).concat(server), [q('session_deleted', 'S1')]).deleted[0].id, 'S1');
  assert.deepEqual(Object.keys(pruneLocal(local, [q('set_corrected', 'S1')])), ['S1'], 'an event still queued keeps it');
  assert.deepEqual(Object.keys(pruneLocal(local, [{ n: 2, status: 'rejected', event: { session_id: 'S1' } }])), ['S1'], 'a parked one keeps it');
  assert.deepEqual(Object.keys(pruneLocal(local, [])), [], 'nothing queued: the server has it');
});
