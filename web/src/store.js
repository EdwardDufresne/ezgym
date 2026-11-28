// Local store. IndexedDB in the browser (createIdbStore), an in-memory twin for tests and as a
// last-resort fallback when IndexedDB is unavailable (createMemoryStore, flagged `volatile`).
//
// kv      key -> value (the cached /state payload, the in-progress workout, lastAt, flags)
// outbox  autoincrement n -> entry (see logic/outbox.js); unique index on the event id
//
// commit() is the one write path for app data: it saves kv changes AND appends events in a single
// transaction, so the workout state and its events can never disagree after a crash.
import { stampEvents, newEntry } from './logic/outbox.js';

export function randomId() {
  const c = globalThis.crypto;
  if (c && c.randomUUID) return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Thrown by commit() when another window changed the workout since this one last read it. Nothing was written. */
export class StaleError extends Error {
  constructor(have, want) { super('workout changed in another window'); this.name = 'StaleError'; this.have = have; this.want = want; }
}
const REV = 'workoutRev';

const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export function createMemoryStore({ now = () => Date.now(), newId = randomId } = {}) {
  const kv = new Map();
  let outbox = [];
  let counter = 0;
  return {
    volatile: true,
    async get(key) { return clone(kv.get(key)); },
    async set(key, value) { kv.set(key, clone(value)); },
    async commit({ set, del, events, expectRev } = {}) {
      const entries = [];
      if (expectRev !== undefined) {
        const have = kv.get(REV) || 0;
        if (have !== expectRev) throw new StaleError(have, expectRev);
        kv.set(REV, have + 1);
      }
      if (events && events.length) {
        const { events: evs, lastMs } = stampEvents(events, kv.get('lastAt') || 0, now(), newId);
        for (const e of evs) { const entry = { ...newEntry(e, now()), n: ++counter }; outbox.push(entry); entries.push(clone(entry)); }
        kv.set('lastAt', lastMs);
      }
      if (set) for (const [k, v] of Object.entries(set)) kv.set(k, clone(v));
      if (del) for (const k of del) kv.delete(k);
      return entries;
    },
    async outbox() { return clone(outbox).sort((a, b) => a.n - b.n); },
    async outboxApply({ removes = [], updates = [] }) {
      const rm = new Set(removes);
      outbox = outbox.filter((e) => !rm.has(e.n));
      for (const u of updates) { const e = outbox.find((x) => x.n === u.n); if (e) Object.assign(e, u.patch); }
    },
  };
}

function req(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export async function createIdbStore({ indexedDB = globalThis.indexedDB, name = 'ezgym', now = () => Date.now(), newId = randomId } = {}) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      const d = open.result;
      d.createObjectStore('kv');
      const ob = d.createObjectStore('outbox', { keyPath: 'n', autoIncrement: true });
      ob.createIndex('id', 'id', { unique: true });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
  db.onversionchange = () => db.close();
  return {
    volatile: false,
    async get(key) { return req(db.transaction('kv').objectStore('kv').get(key)); },
    async set(key, value) { return this.commit({ set: { [key]: value } }).then(() => undefined); },
    commit({ set, del, events, expectRev } = {}) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(['kv', 'outbox'], 'readwrite');
        const kv = tx.objectStore('kv'), ob = tx.objectStore('outbox');
        const entries = [];
        let stale = null;
        const writeKv = () => {
          if (set) for (const [k, v] of Object.entries(set)) kv.put(v, k);
          if (del) for (const k of del) kv.delete(k);
        };
        const body = () => {
          if (events && events.length) {
            const last = kv.get('lastAt');
            last.onsuccess = () => {
              const { events: evs, lastMs } = stampEvents(events, last.result || 0, now(), newId);
              for (const e of evs) {
                const entry = newEntry(e, now());
                entries.push(entry);
                ob.add(entry).onsuccess = (ev) => { entry.n = ev.target.result; };
              }
              kv.put(lastMs, 'lastAt');
              writeKv();
            };
          } else writeKv();
        };
        if (expectRev !== undefined) {
          // read-check-write inside one readwrite transaction: two windows can never both pass the check
          const r = kv.get(REV);
          r.onsuccess = () => {
            const have = r.result || 0;
            if (have !== expectRev) { stale = new StaleError(have, expectRev); try { tx.abort(); } catch { /* already finished */ } return; }
            kv.put(have + 1, REV);
            body();
          };
        } else body();
        tx.oncomplete = () => resolve(entries);
        tx.onerror = () => reject(stale || tx.error);
        tx.onabort = () => reject(stale || tx.error || new Error('transaction aborted'));
      });
    },
    async outbox() { return (await req(db.transaction('outbox').objectStore('outbox').getAll())).sort((a, b) => a.n - b.n); },
    outboxApply({ removes = [], updates = [] }) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('outbox', 'readwrite'), ob = tx.objectStore('outbox');
        for (const n of removes) ob.delete(n);
        for (const u of updates) { const g = ob.get(u.n); g.onsuccess = () => { if (g.result) ob.put({ ...g.result, ...u.patch }); }; }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
      });
    },
  };
}

/**
 * IndexedDB if it works. A failed open is retried (a transient error right after an update or a low-memory restart is common);
 * if it still fails, a memory store flagged `volatile` and `unavailable` comes back so the UI can say so and refuse to start
 * a workout that nothing would keep.
 */
export async function openStore(opts = {}) {
  const { retries = 2, delayMs = 400 } = opts;
  let last;
  for (let i = 0; i <= retries; i++) {
    try {
      if (!globalThis.indexedDB && !opts.indexedDB) throw new Error('no indexedDB');
      return await createIdbStore(opts);
    } catch (err) {
      last = err;
      if (i < retries) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  const s = createMemoryStore(opts);
  s.unavailable = true;
  s.fallbackReason = String(last && last.message || last);
  return s;
}
