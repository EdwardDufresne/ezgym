// End-to-end: two windows of the app (the installed PWA plus a browser tab) share one IndexedDB, and the summary note survives a kill.
// Run:  node --test web/e2e/multiwindow.test.cjs
// A stale window must never overwrite what the other one logged, never resurrect a finished workout from its background ticker,
// and a note typed on Workout complete must reach the server even if the app is killed before Done.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const INIT = () => {
  navigator.vibrate = () => true;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => {}; return s; } } });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function idb(p, fn, arg) {
  return p.evaluate(({ fnSrc, arg }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('ezgym');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const db = open.result; Promise.resolve(eval('(' + fnSrc + ')')(db, arg)).then((v) => { db.close(); resolve(v); }, reject); };
  }), { fnSrc: fn.toString(), arg });
}
const outboxRows = (p) => idb(p, (db) => new Promise((r) => { const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => r(q.result); }));
const kvGet = (p, key) => idb(p, (db, k) => new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); }), key);
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(80); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}
const ready = (p) => p.waitForFunction(() => document.documentElement.dataset.ready === '1');
const synced = (p) => until(async () => (await outboxRows(p)).filter((e) => e.status === 'pending').length === 0, 'outbox empty', 20000);

async function startWorkoutAndLogBar(rig, ctx) {
  const A = await ctx.newPage(); await A.addInitScript(INIT);
  await A.goto(rig.url); await ready(A);
  await until(() => A.locator('[data-a="start"]').count(), 'start button');
  await A.locator('[data-a="start"]').first().click();
  await until(async () => (await kvGet(A, 'workout')) != null, 'workout saved');
  await A.locator('[data-a="openCard"]').first().click(); await sleep(300);
  await A.locator('[data-a="complete"]').first().click(); await sleep(500);
  return A;
}
async function endWorkout(p) {
  await p.locator('[data-a="cards"]').first().click().catch(() => {}); await sleep(300);
  await p.locator('[data-a="endAsk"]').first().click(); await sleep(200);
  await p.locator('[data-ok="end"]').click(); await sleep(600);
}
const slotStatuses = async (rig, sid, slots) => {
  const h = await (await fetch(rig.apiUrl + 'history/' + sid)).json();
  const out = {};
  for (const l of h.prescription.lifts || []) for (const s of l.sets || []) if (slots.includes(s.slot)) out[s.slot] = s.log && s.log.status;
  return out;
};

test('a stale window cannot turn sets the other window logged into skipped ones', async () => {
  const rig = await harness.start({ webDir: WEB });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 411, height: 964 } });
  try {
    const A = await startWorkoutAndLogBar(rig, ctx);
    const B = await ctx.newPage(); await B.addInitScript(INIT);
    await B.goto(rig.url); await ready(B);
    for (let i = 0; i < 3; i++) { await A.locator('[data-a="complete"]').first().click(); await sleep(500); }
    await synced(A);
    const w = await kvGet(A, 'workout');
    const logged = Object.keys(w.cards[0].log);
    assert.equal(logged.length, 4);
    // B still holds the one-set copy. It must notice, reload, and not send anything for sets it never knew.
    await endWorkout(B);
    await sleep(1500); await synced(B);
    const after = await slotStatuses(rig, w.sessionId, logged);
    for (const slot of logged) assert.equal(after[slot], 'logged', `${slot} must stay logged, got ${after[slot]}`);
    const skips = (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events.filter((e) => e.type === 'set_skipped');
    assert.deepEqual(skips.filter((e) => logged.includes(e.payload.slot)), []);
    // the other window caught up with A's copy first (its first End tap was refused as stale; the repeated taps then ran on the fresh copy)
    const wB = await kvGet(B, 'workout');
    for (const slot of logged) assert.equal(wB.cards[0].log[slot].status, 'done');
  } finally { await browser.close(); await rig.stop(); }
});

test('a background window cannot resurrect a workout that Done already cleared', async () => {
  const rig = await harness.start({ webDir: WEB });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 411, height: 964 } });
  try {
    const A = await startWorkoutAndLogBar(rig, ctx);
    const B = await ctx.newPage(); await B.addInitScript(INIT);
    await B.clock.install({ time: new Date() });
    await B.goto(rig.url); await ready(B);
    for (let i = 0; i < 3; i++) { await A.locator('[data-a="complete"]').first().click(); await sleep(500); }
    await endWorkout(A);
    await A.locator('[data-a="finishDone"]').first().click(); await sleep(600);
    assert.equal(await kvGet(A, 'workout'), undefined);
    await B.clock.fastForward(5 * 60 * 1000); await sleep(1000);
    assert.equal(await kvGet(A, 'workout'), undefined, 'the finished workout must stay gone');
    assert.notEqual(await kvGet(A, 'workoutActive'), true);
    await synced(A);
  } finally { await browser.close(); await rig.stop(); }
});

test('the summary note is sent even if the app is killed before Done', async () => {
  const rig = await harness.start({ webDir: WEB });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 411, height: 964 } });
  try {
    const A = await startWorkoutAndLogBar(rig, ctx);
    await endWorkout(A);
    await A.locator('#note').fill('Left knee twinge on set 3, drop squat TM');
    await sleep(300);
    await A.reload(); await ready(A);
    await synced(A);
    await until(async () => (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events.some((e) => e.type === 'session_ended' && e.payload.note), 'note on the server');
    assert.equal(await A.evaluate(() => document.getElementById('app').dataset.view), 'today');
    assert.equal(await kvGet(A, 'noteDraft'), undefined);
  } finally { await browser.close(); await rig.stop(); }
});

test('a slow /state after a sync is never answered from the service worker cache', async () => {
  const rig = await harness.start({ webDir: WEB });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 411, height: 964 } });
  try {
    const A = await ctx.newPage(); await A.addInitScript(INIT);
    await A.goto(rig.url); await ready(A);
    await A.reload(); await ready(A);                      // the worker now controls the page and has /state cached
    await until(() => A.evaluate(() => !!navigator.serviceWorker.controller), 'worker in control');
    await until(async () => !!(await kvGet(A, 'state')), 'state cached');
    const before = await kvGet(A, 'state');
    assert.notEqual(before.settings.second_buzz_offset_s, 240);
    const seen = [];
    await ctx.route('**/api/v2/state', async (route) => { seen.push(route.request().headers()['x-ezgym-fresh']); await sleep(5000); await route.continue(); });
    const r = await fetch(rig.apiUrl + 'events', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events: [{ id: crypto.randomUUID(), type: 'settings_changed', at: new Date().toISOString(), payload: { changes: { second_buzz_offset_s: 240 } } }] }) });
    assert.equal(r.status, 200);
    await A.evaluate(() => window.dispatchEvent(new Event('online')));        // a sync pass: nothing pending, so it refreshes /state
    await until(async () => (await kvGet(A, 'state')).settings.second_buzz_offset_s === 240, 'fresh state (not the cached one)', 20000);
    assert.ok(seen.includes('1'), 'the state request asks the worker for a fresh answer');
  } finally { await browser.close(); await rig.stop(); }
});
