import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/store.js';

// a fake indexedDB whose open() fails `failures` times, then behaves like a failing one forever or hands back a real-enough db
function fakeIdb(failures) {
  const calls = { n: 0 };
  return {
    calls,
    open() {
      calls.n++;
      const r = { error: new Error('UnknownError: backing store') };
      setTimeout(() => {
        if (calls.n <= failures) r.onerror && r.onerror();
        else { r.result = { createObjectStore: () => ({ createIndex() {} }), onversionchange: null }; r.onsuccess && r.onsuccess(); }
      }, 0);
      return r;
    },
  };
}

test('openStore retries a failed IndexedDB open and recovers', async () => {
  const idb = fakeIdb(2);
  const s = await openStore({ indexedDB: idb, delayMs: 1 });
  assert.equal(idb.calls.n, 3);
  assert.equal(s.volatile, false);
  assert.ok(!s.unavailable);
});

test('openStore: still failing after the retries means unavailable, not a silent volatile store', async () => {
  const idb = fakeIdb(99);
  const s = await openStore({ indexedDB: idb, delayMs: 1 });
  assert.equal(idb.calls.n, 3);                 // 1 try + 2 retries
  assert.equal(s.unavailable, true);
  assert.equal(s.volatile, true);
  assert.match(s.fallbackReason, /backing store/);
});
