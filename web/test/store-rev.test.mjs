// commit() with expectRev: the workout can only be replaced by the window that last read the newest copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore, StaleError } from '../src/store.js';

test('commit with the right rev saves and bumps it; a stale rev writes nothing', async () => {
  const s = createMemoryStore();
  await s.commit({ set: { workout: { a: 1 } }, expectRev: 0 });
  assert.equal(await s.get('workoutRev'), 1);
  await assert.rejects(s.commit({ set: { workout: { a: 'stale' } }, events: [{ type: 'set_logged', payload: {} }], expectRev: 0 }), StaleError);
  assert.deepEqual(await s.get('workout'), { a: 1 });
  assert.equal((await s.outbox()).length, 0, 'events of a refused commit are not queued');
  await s.commit({ set: { workout: { a: 2 } }, expectRev: 1 });
  assert.equal(await s.get('workoutRev'), 2);
});

test('commits without expectRev leave the rev alone', async () => {
  const s = createMemoryStore();
  await s.commit({ set: { state: { x: 1 } } });
  assert.equal(await s.get('workoutRev'), undefined);
});
