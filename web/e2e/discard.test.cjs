// End-to-end: Discard workout, both Razr sizes, against the REAL api (uvicorn, temp DB).
// Run:  node --test web/e2e/discard.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// Discard queues session_deleted, clears the saved workout, and Today offers the SAME session again (online and offline);
// the server ends up with exactly one live session at seq 0 and nothing of the discarded one in history.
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
  navigator.vibrate = () => true;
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
  test(`discard workout, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-discard-${name}.png`) });
    const history = async () => (await (await fetch(rig.apiUrl + 'history?include_deleted=true')).json()).sessions;
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const text = () => page.evaluate(() => document.getElementById('app').innerText);
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const ok = (k) => page.locator(`[data-a="dlgOk"][data-ok="${k}"]`).click();
    const rows = async () => outboxRows(page);
    const pending = async () => (await rows()).filter((e) => e.status === 'pending').length;
    const open = async () => { await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1'); };
    const todayTitle = async () => (await kvGet(page, 'state')).next_session.title;
    const todayOffers = async (title) => { const t = await text(); return t.includes(title) && !/loads after your last sets sync/.test(t); };
    const logged = async () => { const w = await kvGet(page, 'workout'); return w.cards.reduce((a, c) => a + Object.keys(c.log).length, 0); };
    /** Open the first card and log n sets, then go back to the cards. */
    async function logSets(n) {
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'ring');
      for (let i = 0; i < n; i++) { const before = await logged(); await page.waitForTimeout(450); await click('complete'); await until(async () => (await logged()) > before, 'set ' + (i + 1) + ' saved'); }
      await click('cards'); await until(async () => (await screen()) === 'cards', 'cards');
    }
    async function endAndDone() {
      await click('endAsk'); await ok('end'); await until(async () => (await view()) === 'complete', 'summary');
      await click('finishDone'); await until(async () => (await view()) === 'today', 'today');
    }
    try {
      await open();
      await until(async () => /Start workout/.test(await text()), 'Today with Start');
      const title = await todayTitle();
      const seq0 = (await kvGet(page, 'state')).next_session.seq;
      assert.equal(seq0, 0);

      // ---- 1. discard with nothing logged -> same session -> start again -> log -> end ----
      await click('start'); await until(async () => (await view()) === 'workout', 'workout');
      await click('endAsk'); await page.waitForTimeout(300);
      // nothing logged: Discard is the chalk primary and discards at once (nothing to lose); counting the empty session is the ghost button
      let t = await text();
      assert.match(t, /Nothing logged yet/); assert.match(t, new RegExp(`keeps ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} next\\.`));
      assert.equal(await page.locator('[data-ok="discard"] .ez-btn--primary').count(), 1, 'Discard workout is the chalk primary');
      assert.equal(await page.locator('[data-ok="end"] .ez-btn--primary').count(), 0, 'End is not the primary');
      assert.equal(await page.locator('[data-ok="end"]').count(), 1, 'End and count it is still offered');
      assert.equal(await page.locator('[data-ok="discardAsk"]').count(), 0, 'no second confirm when nothing is logged');
      await shot('1-end-dialog');
      await page.goBack();                                                            // Android back closes it
      await until(async () => !/Nothing logged yet/.test(await text()), 'back closed the dialog');
      assert.equal(await view(), 'workout', 'Keep going leaves the workout alone');
      await click('endAsk'); await page.waitForTimeout(200);
      await ok('discard');
      await until(async () => (await view()) === 'today' && !(await kvGet(page, 'workout')), 'back on Today, workout cleared');
      assert.equal(await kvGet(page, 'workoutActive'), undefined, 'update gate released');
      await until(async () => (await pending()) === 0, 'discard flushed');
      assert.ok(await todayOffers(title), 'Today offers the same session');
      assert.equal(await todayTitle(), title);
      assert.equal((await history()).filter((s) => s.status !== 'deleted').length, 0);
      await shot('3-today-after');
      await click('start'); await until(async () => (await view()) === 'workout', 'second start');
      assert.equal((await kvGet(page, 'workout')).seq, 0);
      await logSets(1); await endAndDone();
      await until(async () => (await rows()).length === 0, 'outbox drained');
      assert.deepEqual((await history()).filter((s) => s.status !== 'deleted').map((s) => [s.seq, s.status]), [[0, 'done']], 'exactly one live session, seq 0, ended');
      assert.equal((await history()).filter((s) => s.status === 'deleted').length, 1);

      // ---- 2. discard after logging some sets (seq 1 now): the count is in the confirm; session 1 comes back ----
      await until(async () => (await todayTitle()) !== title && /Start /.test(await text()), 'Start for session 1');
      const title1 = await todayTitle();
      await click('start'); await until(async () => (await view()) === 'workout', 'workout 1');
      await logSets(2);
      await click('endAsk'); await page.waitForTimeout(200);
      assert.match(await text(), /End the workout\?/, 'with sets logged the normal End dialog is back');
      await ok('discardAsk'); await page.waitForTimeout(300);
      t = await text(); assert.match(t, /Discard this workout\?/); assert.match(t, /Nothing from it is saved: no sets, no History entry, no training-max change\./);
      assert.match(t, /2 logged sets will be thrown away\./);
      await page.goBack(); await until(async () => !/Discard this workout\?/.test(await text()), 'back closed the confirm');
      await click('endAsk'); await ok('discardAsk'); await page.waitForTimeout(200);
      await shot('4-confirm-with-sets');
      await ok('discard');
      await until(async () => (await view()) === 'today' && !(await kvGet(page, 'workout')), 'today after discard 2');
      await until(async () => (await pending()) === 0, 'flushed');
      assert.equal(await todayTitle(), title1, 'same session offered again');
      assert.ok(await todayOffers(title1) && await page.locator('[data-a="start"]').count() === 1, 'Today offers it with a Start button');
      const sess = (await history()).filter((s) => s.status !== 'deleted');
      assert.deepEqual(sess.map((s) => s.seq), [0], 'the discarded one left no history and did not advance the program');
      const st = await (await fetch(rig.apiUrl + 'state')).json();
      assert.equal(st.next_session.seq, 1);
    } finally {
      await browser.close(); await rig.stop();
    }
    assert.deepEqual(errors.filter((e) => !/Could not|net::/.test(e)), [], 'no uncaught page errors');
  });

  test(`discard workout offline then reconnect, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const history = async () => (await (await fetch(rig.apiUrl + 'history?include_deleted=true')).json()).sessions;
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const text = () => page.evaluate(() => document.getElementById('app').innerText);
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const ok = (k) => page.locator(`[data-a="dlgOk"][data-ok="${k}"]`).click();
    const logged = async () => { const w = await kvGet(page, 'workout'); return w.cards.reduce((a, c) => a + Object.keys(c.log).length, 0); };
    const todayTitle = async () => (await kvGet(page, 'state')).next_session.title;
    const todayOffers = async (title) => { const t = await text(); return t.includes(title) && !/loads after your last sets sync/.test(t); };
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(async () => /Start workout/.test(await text()), 'Today with Start');
      const title = await todayTitle();
      rig.flags.down = true;                                                     // the link dies before anything starts
      await click('start'); await until(async () => (await view()) === 'workout', 'offline start');
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'ring');
      await page.waitForTimeout(450); await click('complete'); await until(async () => (await logged()) === 1, 'a set');
      await click('cards'); await until(async () => (await screen()) === 'cards', 'cards');
      await click('endAsk'); await ok('discardAsk'); await ok('discard');
      await until(async () => (await view()) === 'today' && !(await kvGet(page, 'workout')), 'today');
      const ob = await outboxRows(page);
      assert.deepEqual(ob.map((e) => e.event.type), ['session_started', 'set_logged', 'session_deleted'], 'the discard is queued behind the session it deletes');
      assert.ok(await todayOffers(title), 'offline Today offers the same session');
      assert.equal(await page.locator('[data-a="start"]').count(), 1, 'Start is offered, not "loads after your last sets sync"');
      // start again, still offline, finish it
      await click('start'); await until(async () => (await view()) === 'workout', 'second offline start');
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'ring 2');
      await page.waitForTimeout(450); await click('complete'); await until(async () => (await logged()) === 1, 'a set in the second try');
      await click('cards'); await until(async () => (await screen()) === 'cards', 'cards 2');
      await click('endAsk'); await ok('end'); await until(async () => (await view()) === 'complete', 'summary');
      await click('finishDone'); await until(async () => (await view()) === 'today', 'today again');
      assert.equal((await history()).length, 0, 'nothing reached the server while down');
      rig.flags.down = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await until(async () => (await outboxRows(page)).every((e) => e.status !== 'pending'), 'outbox drained');
      const rows = await outboxRows(page);
      assert.deepEqual(rows, [], 'every event was accepted: nothing left pending or rejected');
      const all = await history();
      assert.deepEqual(all.filter((s) => s.status !== 'deleted').map((s) => [s.seq, s.status]), [[0, 'done']], 'exactly one live session, seq 0');
      assert.equal(all.filter((s) => s.status === 'deleted').length, 1);
    } finally {
      await browser.close(); await rig.stop();
    }
    assert.deepEqual(errors.filter((e) => !/Could not|net::|Failed to fetch/.test(e)), [], 'no uncaught page errors');
  });
}
