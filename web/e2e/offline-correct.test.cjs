// End-to-end: a session finished offline shows at the top of History as "Not synced", opens like any session, and a mislogged
// AMRAP can be corrected with the same steppers before anything has synced. The correction queues as an ordinary set_corrected
// BEHIND the session's own events (outbox order = arrival order, event time strictly increasing), survives a reload while offline,
// and once the connection is back the real api folds it in: the server's session has the corrected reps and nothing was rejected.
// Run:  node --test web/e2e/offline-correct.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const INIT = () => {
  window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(p); return true; };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
};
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
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`finish offline -> History shows it Not synced -> correct the AMRAP -> reconnect -> the server has the corrected reps, ${size} screen`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-offline-correct-${name}.png`) });
    const click = (a, extra = '') => page.locator(`[data-a="${a}"]${extra}`).first().click();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const text = () => page.locator('#app').innerText();
    const pending = async () => (await outboxRows(page)).filter((e) => e.status === 'pending').length;
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker');
      await until(() => kvGet(page, 'state'), 'cached state');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');

      // ---- a session lifted and finished with no connection: bar, three warm-ups, three work sets (the last is the AMRAP) ----
      await ctx.setOffline(true);
      await click('start'); await click('openCard');
      for (let i = 0; i < 7; i++) { await click('complete'); await page.waitForTimeout(450); }
      await click('cards'); await click('endAsk');
      await page.locator('[data-ok="end"]').click();
      await until(async () => (await view()) === 'complete', 'complete');
      await click('finishDone');
      await until(async () => (await view()) === 'today', 'today');
      const local = await until(async () => { const l = await kvGet(page, 'localSessions'); return l && Object.keys(l).length ? l : null; }, 'the finished session kept on the phone');
      const sid = Object.keys(local)[0];

      // ---- History: at the top, Not synced, nothing from the server yet ----
      await click('tab', '[data-tab="history"]');
      await until(async () => (await view()) === 'history', 'history');
      await until(() => page.locator(`[data-session="${sid}"]`).count(), 'the unsynced session in the list');
      const first = page.locator('[data-session]').first();
      assert.equal(await first.getAttribute('data-session'), sid, 'it is the first row');
      assert.match(await first.innerText(), /Not synced/i); assert.match(await first.innerText(), /Session A/);
      assert.match(await first.innerText(), /Squat \d+(\.\d)? × \d+/, 'its top set shows');
      await shot('1-history-list');

      // ---- open it and correct the AMRAP set (reps +3) with the same steppers ----
      await click('openSession', `[data-id="${sid}"]`);
      await until(() => page.locator('[data-row="squat:work:3"]').count(), 'detail rows');
      assert.match(await text(), /not synced yet/i, 'the detail says it has not synced');
      const before = await page.locator('[data-row="squat:work:3"] .hd-val').innerText();
      await page.locator('[data-row="squat:work:3"]').click();
      await until(() => page.locator('[data-a="hreps"] .ez-step__btn').count(), 'steppers');
      for (let i = 0; i < 3; i++) await page.locator('[data-a="hreps"] .ez-step__btn').nth(1).click();
      await shot('2-editing');
      await click('hdSave');
      await until(async () => (await pending()) > 0 && (await outboxRows(page)).some((e) => e.event.type === 'set_corrected'), 'correction queued');
      const after = await page.locator('[data-row="squat:work:3"] .hd-val').innerText();
      assert.notEqual(after, before, `the row shows the correction at once (${before} -> ${after})`);
      assert.match(await page.locator('[data-row="squat:work:3"]').innerText(), /Not synced/i);

      // ---- the outbox: the correction is behind every event of the session, and event time only goes up ----
      const rows = (await outboxRows(page)).sort((a, b) => a.n - b.n);
      assert.equal(rows[0].event.type, 'session_started');
      const i = rows.findIndex((r) => r.event.type === 'set_corrected');
      assert.equal(i, rows.length - 1, 'the correction is the last queued event');
      assert.ok(rows.slice(0, i).every((r) => ['session_started', 'set_logged', 'set_skipped', 'session_ended'].includes(r.event.type)));
      assert.ok(rows.findIndex((r) => r.event.type === 'session_ended') < i, 'after session_ended');
      for (let k = 1; k < rows.length; k++) assert.ok(rows[k].event.at > rows[k - 1].event.at, `event time rises (${k})`);
      assert.equal(rows[i].event.session_id, sid); assert.equal(rows[i].event.payload.slot, 'squat:work:3');

      // ---- a reload with no connection keeps all of it ----
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await click('tab', '[data-tab="history"]');
      await until(() => page.locator(`[data-session="${sid}"]`).count(), 'unsynced session after reload');
      assert.match(await page.locator('[data-session]').first().innerText(), /Not synced/i);

      // ---- reconnect: everything goes out in order and the server folds the correction in ----
      await ctx.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await until(async () => (await pending()) === 0, 'drained');
      assert.deepEqual((await outboxRows(page)).filter((e) => e.status !== 'pending'), [], 'nothing parked or rejected');
      const d = await (await fetch(rig.apiUrl + 'history/' + sid)).json();
      const sets = d.prescription.lifts.flatMap((l) => l.sets);
      const amrap = sets.find((s) => s.slot === 'squat:work:3');
      assert.equal(amrap.log.status, 'logged'); assert.equal(amrap.log.reps, rows[i].event.payload.reps, 'the server has the corrected reps');
      const evs = (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events;
      assert.equal(evs.filter((e) => e.type === 'set_corrected').length, 1);
      assert.ok(evs.findIndex((e) => e.type === 'set_corrected') > evs.findIndex((e) => e.type === 'session_ended'), 'stored after session_ended');
      // ---- and History now shows the server's own row: no local copy, no chip ----
      await until(async () => { const l = await kvGet(page, 'localSessions'); return !l || !Object.keys(l).length; }, 'local copy dropped once the server has the session');
      await until(async () => !/Not synced/i.test(await text()), 'chip gone');
      assert.equal(await page.locator(`[data-session="${sid}"]`).count(), 1, 'still listed once');
      await shot('3-synced');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await rig.stop(); }
  });
}
