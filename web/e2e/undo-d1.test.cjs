// End-to-end: D1. A LOGGED set opened for editing has a live "Skip set" and "Not done". Both keep the running rest timer, neither opens an
// undo strip, both work with no connection (queued as set_skipped / set_cleared behind the set_logged events) and survive a reload, and
// once the connection is back the real api folds them in: the skipped slot is skipped, the cleared slot has no row at all.
// Run:  node --test web/e2e/undo-d1.test.cjs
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
const secs = (t) => { const m = /(\d+):(\d\d)/.exec(t); return m ? +m[1] * 60 + +m[2] : -1; };

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`D1: Skip set and Not done on a logged set, offline, rest timer kept, no undo strip, server agrees, ${size} screen`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-${name}.png`) });
    const click = (a, extra = '') => page.locator(`[data-a="${a}"]${extra}`).first().click();
    const text = () => page.locator('#app').innerText();
    const live = (a) => page.locator(`[data-a="${a}"]`).first().evaluate((el) => !el.classList.contains('dis') && !el.closest('.dis'));
    const dot = (i) => page.locator(`.ez-ring-set[data-i="${i}"]`).first().click();
    const chipSecs = async () => secs(await page.locator('[data-rc="elapsed"]').first().innerText());
    const queued = async () => (await outboxRows(page)).sort((a, b) => a.n - b.n).map((r) => r.event);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker');
      await until(() => kvGet(page, 'state'), 'cached state');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await ctx.setOffline(true);
      await click('start'); await click('openCard');
      for (let i = 0; i < 3; i++) { await click('complete'); await page.waitForTimeout(450); }    // bar + two warm-ups logged, the fourth set is on screen with a rest running
      await page.waitForTimeout(1300);
      assert.equal(await page.locator('[data-a="notDone"]').count(), 0, 'no Not done slot while a pending set is on screen');
      const logged = (await queued()).filter((e) => e.type === 'set_logged').map((e) => e.payload.slot);
      assert.equal(logged.length, 3);

      // ---- Skip set on the second logged set (its dot) ----
      await dot(1);
      await until(() => page.locator('[data-a="notDone"]').count(), 'Not done slot while editing');
      assert.equal(await live('skip'), true, 'Skip set is live'); assert.equal(await live('notDone'), true, 'Not done is live');
      const t0 = await chipSecs();
      assert.ok(t0 >= 1, 'the rest timer is running');
      assert.match(await text(), /Skip set/); assert.match(await text(), /Not done/);
      if (size === 'cover') { const t = await text(); assert.match(t, /EDITING (SET|WARM-UP|BAR) ?\d?/i); assert.ok(!/EDITING[^\n]*(…|\.\.\.)/.test(t), 'the caption is not cut short'); }
      await shot('d1-1-editing-logged-set');
      await click('skip'); await page.waitForTimeout(400);
      assert.equal(await page.locator('.ez-toast').count(), 0, 'no undo strip');
      const t1 = await chipSecs();
      assert.ok(t1 >= t0, `the rest timer kept running (${t0} -> ${t1})`);
      await shot('d1-2-after-skip');

      // ---- Not done on the third ----
      await dot(2);
      await until(() => page.locator('[data-a="notDone"]').count(), 'Not done slot on the third set');
      await click('notDone'); await page.waitForTimeout(400);
      assert.equal(await page.locator('.ez-toast').count(), 0, 'no undo strip');
      assert.ok((await chipSecs()) >= t1, 'the rest timer still running');
      assert.equal(await page.locator('[data-a="notDone"]').count(), 0, 'the cleared set is pending again: no Not done slot');
      await shot('d1-3-after-not-done');

      const evs = await queued();
      const skipped = evs.filter((e) => e.type === 'set_skipped'), cleared = evs.filter((e) => e.type === 'set_cleared');
      assert.equal(skipped.length, 1); assert.equal(cleared.length, 1);
      assert.equal(skipped[0].payload.slot, logged[1]); assert.equal(cleared[0].payload.slot, logged[2]);
      assert.ok(evs.indexOf(skipped[0]) > evs.findIndex((e) => e.payload && e.payload.slot === logged[1]), 'queued behind the set_logged');
      for (let k = 1; k < evs.length; k++) assert.ok(evs[k].at > evs[k - 1].at, `event time rises (${k})`);

      // ---- a reload with no connection keeps it ----
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      assert.equal((await queued()).filter((e) => e.type === 'set_cleared').length, 1);

      // ---- reconnect: the server folds both in ----
      await ctx.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await until(async () => (await outboxRows(page)).every((e) => e.status !== 'pending'), 'drained');
      assert.deepEqual((await outboxRows(page)).filter((e) => e.status !== 'pending' && e.status !== 'sent' && e.status !== 'done'), [], 'nothing parked or rejected');
      const sid = skipped[0].session_id;
      const d = await (await fetch(rig.apiUrl + 'history/' + sid)).json();
      const logOf = (slot) => d.prescription.lifts.flatMap((l) => l.sets).find((s) => s.slot === slot).log;
      assert.equal(logOf(logged[0]).status, 'logged');
      assert.equal(logOf(logged[1]).status, 'skipped');
      const c = logOf(logged[2]);
      assert.ok(!c || c.reps == null, 'the cleared set has no logged reps on the server');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await rig.stop(); }
  });
}
