import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../src/store.js';
import { createEngine } from '../src/sync.js';

let t0 = 1_700_000_000_000;
function rig(handler) {
  let n = 0;
  const store = createMemoryStore({ now: () => t0, newId: () => 'ev' + (++n) });
  const sent = [], timers = [], views = [];
  let refreshed = 0;
  const engine = createEngine({
    store, random: () => 0.5,
    send: async (events) => { sent.push(events.map((e) => e.id)); return handler(events, sent.length); },
    onRefresh: async () => { refreshed++; },
    schedule: (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; }, cancel: (h) => { h.dead = true; },
    onChange: (v) => views.push(v),
  });
  return { store, engine, sent, timers, views, refreshed: () => refreshed };
}
const json = (results) => ({ res: { status: 200, type: 'basic', contentType: 'application/json' }, json: { results } });
const accept = (events) => json(events.map((e) => ({ id: e.id, status: 'accepted' })));
const drafts = (k) => Array.from({ length: k }, (_, i) => ({ type: 'set_logged', session_id: 'S', payload: { slot: 's' + i, reps: 5 } }));

test('flushes in order and empties the queue, then refreshes the cached state', async () => {
  const r = rig(accept);
  await r.store.commit({ events: drafts(3) });
  await r.engine.flush();
  assert.deepEqual(r.sent, [['ev1', 'ev2', 'ev3']]);
  assert.equal((await r.store.outbox()).length, 0);
  assert.equal(r.engine.getView().kind, 'idle');
  assert.equal(r.refreshed(), 1);
});

test('offline: the queue is kept untouched, banner says N not synced, retry is scheduled with backoff', async () => {
  let online = false;
  const r = rig((evs) => online ? accept(evs) : { res: null, json: null });
  await r.store.commit({ events: drafts(2) });
  await r.engine.flush();
  assert.equal((await r.store.outbox()).length, 2);
  let v = r.engine.getView();
  assert.equal(v.kind, 'offline'); assert.equal(v.text, '2 not synced'); assert.equal(r.refreshed(), 0);
  assert.equal(r.timers.length, 1); assert.equal(r.timers[0].ms, 2000);
  await r.engine.flush();                            // still offline: backoff grows
  assert.equal(r.timers.at(-1).ms, 4000);
  online = true;
  await r.engine.flush();
  assert.equal((await r.store.outbox()).length, 0); assert.equal(r.engine.getView().kind, 'idle');
});

test('login redirect: queue kept, "Sign in to sync" shown, no retry timer; works again after login', async () => {
  let loggedIn = false;
  const wall = { res: { status: 0, type: 'opaqueredirect', contentType: '' }, json: null };
  const r = rig((evs) => loggedIn ? accept(evs) : wall);
  await r.store.commit({ events: drafts(2) });
  await r.engine.flush();
  const v = r.engine.getView();
  assert.equal(v.kind, 'auth'); assert.equal(v.actionLabel, 'Sign in to sync'); assert.equal(v.text, '2 not synced'); assert.equal(v.action, 'signin');
  assert.equal((await r.store.outbox()).length, 2);
  assert.equal(r.timers.length, 0);
  assert.equal(r.refreshed(), 0);
  loggedIn = true;
  await r.engine.flush();
  assert.equal((await r.store.outbox()).length, 0); assert.equal(r.engine.getView().kind, 'idle');
});

test('an HTML login page served with 200 and a 401 both count as "not synced"', async () => {
  for (const bad of [{ res: { status: 200, type: 'basic', contentType: 'text/html' }, json: null }, { res: { status: 401, type: 'basic', contentType: 'text/plain' }, json: null }]) {
    const r = rig(() => bad);
    await r.store.commit({ events: drafts(1) });
    await r.engine.flush();
    assert.equal(r.engine.getView().kind, 'auth'); assert.equal((await r.store.outbox()).length, 1);
  }
});

test('per-event results: accepted and duplicate leave, retry stays and backs off, rejected is parked and kept', async () => {
  const r = rig((evs) => json([{ id: evs[0].id, status: 'accepted' }, { id: evs[1].id, status: 'duplicate' }, { id: evs[2].id, status: 'retry', code: 'seq_gap' }, { id: evs[3].id, status: 'rejected', code: 'unknown_slot', message: 'nope' }]));
  await r.store.commit({ events: drafts(4) });
  await r.engine.flush();
  const left = await r.store.outbox();
  assert.deepEqual(left.map((e) => [e.id, e.status, e.lastCode]), [['ev3', 'pending', 'seq_gap'], ['ev4', 'rejected', 'unknown_slot']]);
  const v = r.engine.getView();
  assert.equal(v.pending, 1); assert.equal(v.rejected, 1); assert.equal(v.text, '1 not synced');
  assert.equal(r.timers.length, 1);
  assert.equal(r.refreshed(), 0);                    // a retry is pending: no refresh yet
});

test('a retry result is re-sent later and the rejected event is never sent again', async () => {
  let round = 0;
  const r = rig((evs) => { round++; return json(evs.map((e) => e.id === 'ev1' ? (round === 1 ? { id: e.id, status: 'retry', code: 'seq_gap' } : { id: e.id, status: 'accepted' }) : { id: e.id, status: 'rejected', code: 'bad_tm', message: 'x' })); });
  await r.store.commit({ events: drafts(2) });
  await r.engine.flush(); await r.engine.flush();
  assert.deepEqual(r.sent, [['ev1', 'ev2'], ['ev1']]);
  const left = await r.store.outbox();
  assert.deepEqual(left.map((e) => [e.id, e.status]), [['ev2', 'rejected']]);
});

test('a malformed event poisoning a batch is found by sending singly; the good ones still sync, the bad one is kept', async () => {
  const r = rig((evs) => evs.some((e) => e.id === 'ev2') && evs.length > 1 ? { res: { status: 422, type: 'basic', contentType: 'application/json' }, json: null }
    : evs[0].id === 'ev2' ? { res: { status: 422, type: 'basic', contentType: 'application/json' }, json: null } : accept(evs));
  await r.store.commit({ events: drafts(3) });
  await r.engine.flush();
  const left = await r.store.outbox();
  assert.deepEqual(left.map((e) => [e.id, e.status, e.lastCode]), [['ev2', 'rejected', 'http_422']]);
  assert.equal(r.engine.getView().pending, 0);
});

test('events are stamped with strictly increasing times and survive a clock that stands still', async () => {
  const r = rig(accept);
  await r.store.commit({ events: drafts(3) });
  await r.store.commit({ events: drafts(2) });
  const all = (await r.store.outbox()).map((e) => Date.parse(e.event.at));
  assert.deepEqual(all, [0, 1, 2, 3, 4].map((i) => t0 + i));
});

test('flush is single-flight: overlapping calls collapse to one extra pass', async () => {
  let gate; const wait = new Promise((r) => { gate = r; });
  let calls = 0;
  const r = rig(async (evs) => { calls++; await wait; return accept(evs); });
  await r.store.commit({ events: drafts(1) });
  const a = r.engine.flush(), b = r.engine.flush(), c = r.engine.flush();
  gate(); await Promise.all([a, b, c]); await r.engine.flush();
  assert.equal(calls, 1);
});

test('a result missing from the response never drops the event', async () => {
  const r = rig(() => json([]));
  await r.store.commit({ events: drafts(2) });
  await r.engine.flush();
  assert.equal((await r.store.outbox()).length, 2);
});

test('store.commit is atomic over kv and events (memory twin) and keeps the workout draft with its events', async () => {
  const r = rig(accept);
  await r.store.commit({ set: { workout: { cur: 4 } }, events: drafts(1) });
  assert.deepEqual(await r.store.get('workout'), { cur: 4 });
  assert.equal((await r.store.outbox()).length, 1);
  await r.store.commit({ del: ['workout'] });
  assert.equal(await r.store.get('workout'), undefined);
});

const edge = (status, contentType) => ({ res: { status, type: 'basic', contentType }, json: null });

test('an edge 404/400 with an HTML body never parks anything: the queue is kept and backs off', async () => {
  for (const bad of [edge(404, 'text/html'), edge(400, 'text/html')]) {
    const r = rig(() => bad);
    await r.store.commit({ events: drafts(3) });
    await r.engine.flush();
    const out = await r.store.outbox();
    assert.equal(out.length, 3);
    assert.ok(out.every((e) => e.status === 'pending'));
    assert.equal(r.sent.length, 1);              // no bisecting into singles
    assert.equal(r.timers.length, 1);
  }
});

test('Retry rejected re-queues parked events and they sync once the server accepts them', async () => {
  let ok = false;
  const r = rig((evs) => ok ? accept(evs) : { res: { status: 422, type: 'basic', contentType: 'application/json' }, json: null });
  await r.store.commit({ events: drafts(1) });
  await r.engine.flush();
  assert.equal((await r.store.outbox())[0].status, 'rejected');
  ok = true;
  await r.engine.retryRejected();
  assert.equal((await r.store.outbox()).length, 0);
});

test('accepted events stay in `sent` (for the screens overlay) until the refresh succeeds', async () => {
  let fail = true, seen;
  const store = createMemoryStore({ now: () => t0, newId: () => 'ev' + Math.random() });
  const engine = createEngine({
    store, random: () => 0.5, send: async (evs) => accept(evs),
    onRefresh: async () => { seen = engine.getView().sent.length; if (fail) throw new Error('offline'); },
    schedule: () => ({}), cancel: () => {}, onChange: () => {},
  });
  await store.commit({ events: drafts(2) });
  await engine.flush();
  assert.equal(seen, 2, 'overlay still present while the refresh runs');
  assert.equal(engine.getView().entries.length, 0);
  assert.equal(engine.getView().sent.length, 2, 'refresh failed: overlay kept');
  fail = false;
  await store.commit({ events: drafts(1) });
  await engine.flush();
  assert.equal(engine.getView().sent.length, 0, 'cleared after a successful refresh');
});
