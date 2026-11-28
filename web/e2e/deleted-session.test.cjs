// End-to-end: a finished session that is later deleted (History on this phone, or another device) must not leave Today
// waiting forever. Found 2026-11-28 on the real phone: the 11-28 test Session A synced, was deleted, the server offered
// Session A again, and the phone, remembering it had started seq 0, showed "Start comes back once it syncs" with nothing
// left to send. Once the outbox is empty the server is right: Today offers the session again with Start.
// Run:  node --test web/e2e/deleted-session.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const path = require('path');
const crypto = require('crypto');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const INIT = () => {
  navigator.vibrate = () => true;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
};
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`a deleted session gives Start back, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: vp, deviceScaleFactor: 1 })).newPage();
    await page.addInitScript(INIT);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const text = () => page.evaluate(() => document.getElementById('app').innerText);
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const history = async () => (await (await fetch(rig.apiUrl + 'history?include_deleted=true')).json()).sessions;
    const outboxLen = () => page.evaluate(() => new Promise((resolve) => {
      const o = indexedDB.open('ezgym'); o.onsuccess = () => { const q = o.result.transaction('outbox').objectStore('outbox').count(); q.onsuccess = () => { o.result.close(); resolve(q.result); }; };
    }));
    const open = async () => { await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1'); };
    try {
      await open();
      await until(async () => /Start workout/.test(await text()), 'Today with Start');
      // start and end with nothing logged ("End and count it"), so the session is finished and synced
      await click('start'); await until(async () => (await view()) === 'workout', 'workout');
      await click('endAsk'); await page.locator('[data-a="dlgOk"][data-ok="end"]').click();
      await until(async () => (await view()) === 'complete', 'Workout complete');
      await click('finishDone'); await until(async () => (await view()) === 'today', 'today');
      await until(async () => (await outboxLen()) === 0, 'outbox drained');
      const done = (await history()).filter((s) => s.status !== 'deleted');
      assert.equal(done.length, 1, 'the finished session reached the server');

      // delete it on the server, as History on another device would
      const res = await fetch(rig.apiUrl + 'events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: [
        { id: crypto.randomUUID(), type: 'session_deleted', at: new Date().toISOString(), session_id: done[0].id, program_id: done[0].program_id, payload: { reason: 'e2e' } }] }) });
      assert.equal((await res.json()).results[0].status, 'accepted');

      await open();   // close and reopen the app
      await until(async () => /Start workout/.test(await text()), 'Start is back after the delete');
      const t = await text();
      assert.doesNotMatch(t, /Start comes back once it syncs/, 'no endless wait for an upload that will never come');
      assert.doesNotMatch(t, /Waiting for the server/i);
      await click('start'); await until(async () => (await view()) === 'workout', 'the same session starts again');
    } finally {
      await browser.close(); await rig.stop();
    }
    assert.deepEqual(errors.filter((e) => !/Could not|net::|Failed to fetch/.test(e)), [], 'no uncaught page errors');
  });
}
