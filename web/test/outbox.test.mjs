import test from 'node:test';
import assert from 'node:assert/strict';
import { stampEvents, nextEventMs, newEntry, applyResults, applyBadBatch, classifyResponse, requeueRejected, planBatch, syncView, backoffMs, MAX_BATCH } from '../src/logic/outbox.js';

const ids = () => { let i = 0; return () => 'id' + (++i); };
const mk = (n, over = {}) => ({ ...newEntry({ id: 'e' + n, type: 'set_logged' }, 0), n, ...over });

test('event times are strictly increasing even when the clock stalls or goes backwards', () => {
  assert.equal(nextEventMs(1000, 1000), 1001);
  assert.equal(nextEventMs(1000, 900), 1001);
  assert.equal(nextEventMs(1000, 5000), 5000);
  const { events, lastMs } = stampEvents([{ type: 'a' }, { type: 'b' }, { type: 'c' }], 0, 5000, ids());
  assert.deepEqual(events.map((e) => Date.parse(e.at)), [5000, 5001, 5002]);
  assert.equal(lastMs, 5002);
  assert.equal(events[0].at, '1970-01-01T00:00:05.000Z');
  assert.deepEqual(events.map((e) => e.id), ['id1', 'id2', 'id3']);
});

test('stampEvents keeps session_id, program_id and payload; omits absent ones', () => {
  const { events } = stampEvents([{ type: 'set_logged', session_id: 's', program_id: 'p', payload: { slot: 'x' } }, { type: 'settings_changed', payload: { changes: {} } }], 0, 10, ids());
  assert.equal(events[0].session_id, 's'); assert.equal(events[0].program_id, 'p');
  assert.ok(!('session_id' in events[1]));
});

test('classifyResponse: login walls, outages and bad requests', () => {
  assert.equal(classifyResponse(null), 'retry');
  assert.equal(classifyResponse({ type: 'opaqueredirect', status: 0 }), 'auth');
  assert.equal(classifyResponse({ status: 302 }), 'auth');
  assert.equal(classifyResponse({ status: 401 }), 'auth');
  assert.equal(classifyResponse({ status: 403 }), 'auth');
  assert.equal(classifyResponse({ status: 200, contentType: 'text/html; charset=utf-8' }), 'auth');
  assert.equal(classifyResponse({ status: 200, redirected: true, contentType: 'application/json' }), 'auth');
  assert.equal(classifyResponse({ status: 200, contentType: 'application/json' }), 'ok');
  assert.equal(classifyResponse({ status: 502 }), 'retry');
  assert.equal(classifyResponse({ status: 429 }), 'retry');
  assert.equal(classifyResponse({ status: 503, contentType: 'application/json' }), 'retry');   // the API's database_busy answer
  assert.equal(classifyResponse({ status: 0 }), 'retry');
  assert.equal(classifyResponse({ status: 422, contentType: 'application/json' }), 'bad');
});

test('applyResults: accepted and duplicate leave the queue, rejected parks, retry stays', () => {
  const sent = [mk(1), mk(2), mk(3), mk(4)];
  const r = applyResults(sent, [
    { id: 'e1', status: 'accepted' }, { id: 'e2', status: 'duplicate' },
    { id: 'e3', status: 'rejected', code: 'unknown_slot', message: 'no such slot' },
    { id: 'e4', status: 'retry', code: 'seq_gap' }]);
  assert.deepEqual(r.removes, [1, 2]);
  assert.deepEqual(r.counts, { accepted: 1, duplicate: 1, rejected: 1, retry: 1 });
  assert.equal(r.retryAny, true);
  const u3 = r.updates.find((u) => u.n === 3).patch;
  assert.equal(u3.status, 'rejected'); assert.equal(u3.lastCode, 'unknown_slot'); assert.equal(u3.lastMessage, 'no such slot');
  const u4 = r.updates.find((u) => u.n === 4).patch;
  assert.equal(u4.status, undefined); assert.equal(u4.tries, 1); assert.equal(u4.lastCode, 'seq_gap');
});

test('applyResults matches by id, not by position, and never drops an unanswered or unknown event', () => {
  const sent = [mk(1), mk(2), mk(3)];
  const r = applyResults(sent, [{ id: 'e3', status: 'accepted' }, { id: 'e1', status: 'wat' }]);
  assert.deepEqual(r.removes, [3]);
  assert.deepEqual(r.updates.map((u) => u.n).sort(), [1, 2]);
  assert.equal(r.retryAny, true);
  assert.deepEqual(applyResults(sent, undefined).removes, []);
});

test('accepted with a warning is reported but still removed', () => {
  const r = applyResults([mk(1)], [{ id: 'e1', status: 'accepted', warning: 'seq_taken' }]);
  assert.deepEqual(r.removes, [1]); assert.deepEqual(r.warnings, [{ id: 'e1', code: 'seq_taken' }]);
});

test('planBatch sends pending entries in order, skips rejected, honours single mode and the cap', () => {
  const entries = [mk(3), mk(1), mk(2, { status: 'rejected' }), mk(4)];
  assert.deepEqual(planBatch(entries).map((e) => e.n), [1, 3, 4]);
  assert.deepEqual(planBatch(entries, { single: true }).map((e) => e.n), [1]);
  const many = Array.from({ length: MAX_BATCH + 20 }, (_, i) => mk(i + 1));
  assert.equal(planBatch(many).length, MAX_BATCH);
});

test('a whole-batch 4xx bisects: several events go singly, a lone event is parked as rejected, never dropped', () => {
  assert.equal(applyBadBatch([mk(1), mk(2)], { status: 422 }).singles, true);
  const one = applyBadBatch([mk(1)], { status: 422 });
  assert.equal(one.singles, false); assert.deepEqual(one.removes, []);
  assert.equal(one.updates[0].patch.status, 'rejected'); assert.equal(one.updates[0].patch.lastCode, 'http_422');
});

test('backoff grows, is capped and jitters within +-25%', () => {
  assert.equal(backoffMs(1, 0.5), 2000);
  assert.equal(backoffMs(2, 0.5), 4000);
  assert.equal(backoffMs(30, 0.5), 5 * 60 * 1000);
  assert.equal(backoffMs(1, 0), 1500); assert.equal(backoffMs(1, 1), 2500);
});

test('syncView: banner reads "N not synced" until empty; auth adds Sign in to sync', () => {
  assert.deepEqual(syncView({ entries: [] }).kind, 'idle');
  assert.equal(syncView({ entries: [] }).text, '');
  const e = [mk(1), mk(2)];
  assert.equal(syncView({ entries: e }).text, '2 not synced');
  assert.equal(syncView({ entries: e }).action, 'sync');
  const a = syncView({ entries: e, auth: true });
  assert.equal(a.kind, 'auth'); assert.equal(a.actionLabel, 'Sign in to sync'); assert.equal(a.text, '2 not synced'); assert.equal(a.action, 'signin');
  assert.equal(syncView({ entries: e, offline: true }).kind, 'offline');
  assert.equal(syncView({ entries: e, syncing: true }).kind, 'syncing');
  // auth with nothing pending shows nothing; rejected ones are surfaced separately
  assert.equal(syncView({ entries: [], auth: true }).kind, 'idle');
  assert.equal(syncView({ entries: [mk(1, { status: 'rejected' })] }).kind, 'rejected');
  assert.equal(syncView({ entries: [mk(1, { status: 'rejected' })] }).pending, 0);
});

test('classifyResponse: a 4xx is the API\'s verdict only with its JSON body; edge 4xx and HTML errors keep the queue', () => {
  for (const status of [400, 413, 422]) assert.equal(classifyResponse({ status, contentType: 'application/json' }), 'bad');
  for (const status of [400, 413, 422]) assert.equal(classifyResponse({ status, contentType: 'text/html' }), 'retry');
  assert.equal(classifyResponse({ status: 404, contentType: 'text/html' }), 'retry');
  assert.equal(classifyResponse({ status: 404, contentType: 'application/json' }), 'retry');
  assert.equal(classifyResponse({ status: 405, contentType: 'text/plain' }), 'retry');
  assert.equal(classifyResponse({ status: 410 }), 'retry');
  assert.equal(classifyResponse({ status: 400 }), 'retry');
});

test('requeueRejected: rejected entries go back to pending, pending ones are untouched', () => {
  const mk = (n, status) => ({ n, id: 'e' + n, status, tries: 3, lastCode: 'http_404', lastMessage: 'x' });
  const r = requeueRejected([mk(1, 'rejected'), mk(2, 'pending'), mk(3, 'rejected')]);
  assert.deepEqual(r.updates.map((u) => u.n), [1, 3]);
  assert.equal(r.updates[0].patch.status, 'pending');
  assert.equal(r.updates[0].patch.tries, 0);
});
