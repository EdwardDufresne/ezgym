// End-to-end: the pre-launch polish pass, at both Razr sizes, against the REAL api.
//   undo strip tap target, End dialog plural, storage unavailable, unrestorable saved workout, render failure with unsynced events.
// Run: node --test web/e2e/polish.test.cjs   (screenshots to SHOTS=<dir>, default web/test/shots)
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
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
};
async function idb(p, fn, arg) {
  return p.evaluate(({ fnSrc, arg }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('ezgym');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const db = open.result; Promise.resolve(eval('(' + fnSrc + ')')(db, arg)).then((v) => { db.close(); resolve(v); }, reject); };
  }), { fnSrc: fn.toString(), arg });
}
const kvGet = (p, key) => idb(p, (db, k) => new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); }), key);
const kvPut = (p, key, val) => idb(p, (db, a) => new Promise((r) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(a.val, a.key); tx.oncomplete = () => r(); }), { key, val });
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`polish pass, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-${name}.png`) });
    const text = () => page.locator('#app').innerText();
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const open = async () => { await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1'); };
    const serverEvents = async () => (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events || [];
    try {
      await open();
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('start');
      await until(() => page.evaluate(() => document.getElementById('app').dataset.screen === 'cards'), 'cards');

      // ---- 1. the Undo strip after a swap: the action is a real tap target ----
      await click('next'); await click('next'); await page.waitForTimeout(350);    // squat, bench, then the first accessory
      await click('openCard');
      await until(() => page.evaluate(() => document.getElementById('app').dataset.screen === 'ring'), 'ring');
      await click('openSwap');
      await until(() => page.locator('.ez-sheet').count(), 'swap sheet');
      await page.waitForTimeout(450);
      await page.locator('[data-a="pickSwap"]').first().click();
      await until(() => page.locator('.ez-toast--slim').count(), 'undo strip');
      await page.waitForTimeout(300); await shot('undo-strip-after-swap');
      const box = await page.locator('.ez-toast__act').boundingBox();
      const min = vp.height < 700 ? 72 : 48;
      fs.writeFileSync(path.join(SHOTS, `${size}-undo-measure.txt`), `${size}: .ez-toast__act ${box.width}x${box.height} (need height >= ${min})\n`);
      assert.ok(box.height >= min - 0.5 && box.width >= min - 0.5, `undo action ${box.width}x${box.height} under ${min}`);
      await page.locator('.ez-toast__x').click();

      // ---- 2. End dialog: one set left says "1 set not done" ----
      const w = await kvGet(page, 'workout');
      let last = null;
      for (const c of w.cards) for (const s of c.steps) {
        if (s.aux || /warm/i.test(String(s.ringKind || s.kind || s.slot || ''))) continue;
        if (c.log[s.id]) continue;
        last = { c, s };
      }
      for (const c of w.cards) for (const s of c.steps) if (!s.aux && !/warm/i.test(String(s.ringKind || s.kind || s.slot || '')) && !c.log[s.id] && !(last && last.s === s)) c.log[s.id] = { status: 'skipped' };
      // one set really logged, so the usual End dialog applies (with nothing logged it is the discard-first dialog, see discard.test.cjs)
      { const c0 = w.cards[0], s0 = c0.steps.find((s) => !s.aux && !/warm/i.test(String(s.ringKind || s.kind || s.slot || '')) && !(last && last.s === s)); if (s0) c0.log[s0.id] = { status: 'done', weight: 45, reps: 5 }; }
      w.screen = 'cards'; w.undo = null;
      await kvPut(page, 'workout', w);
      await open();
      await click('endAsk'); await page.waitForTimeout(300); await shot('end-dialog-one-set-left');
      const dlg = await text();
      assert.match(dlg, /\b1 set not done will be marked skipped/, dlg);
      assert.doesNotMatch(dlg, /1 sets/);
      await click('closeDialog');

      // ---- 3. render failure: the first render throws; sync still runs, Today shows with a toast, the saved workout is intact ----
      rig.flags.down = true;                                    // keep new events unsynced
      const sid = (await kvGet(page, 'workout')).sessionId;
      const bad = await kvGet(page, 'workout');
      bad.screen = 'ring'; bad.focus = 0; bad.cards[0].steps = [null]; bad.cards[0].cur = 0;   // passes restoreWorkout, breaks the ring
      await kvPut(page, 'workout', bad);
      // an unsynced event to prove the flush
      await idb(page, (db) => new Promise((r) => { const tx = db.transaction('outbox', 'readwrite'); tx.objectStore('outbox').add({ id: '00000000-0000-4000-8000-000000000001', status: 'pending', tries: 0, at: Date.now(), event: { id: '00000000-0000-4000-8000-000000000001', type: 'settings_changed', at: new Date().toISOString(), payload: { changes: {} } } }); tx.oncomplete = () => r(); }));
      rig.flags.down = false;
      await open();
      await until(async () => /Something went wrong showing your workout/.test(await text()), 'fallback toast');
      await until(() => idb(page, (db) => new Promise((r) => { const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => r(q.result.every((e) => e.status !== 'pending')); })), 'the unsynced events were flushed despite the render failure');
      assert.equal(await page.locator('[data-a="start"]').count(), 0, 'Start is not offered over the saved workout');
      assert.equal((await kvGet(page, 'workout')).sessionId, sid, 'saved workout kept');
      await shot('render-failure-fallback');

      // ---- 4. unrestorable saved workout is parked; live keys cleared; Start guarded when the cached next session is already used ----
      const good = await kvGet(page, 'workout');
      good.v = 999;
      await kvPut(page, 'workout', good); await kvPut(page, 'workoutActive', true);
      await open();
      await until(async () => !(await kvGet(page, 'workout')), 'workout cleared');
      assert.equal(await kvGet(page, 'workoutActive'), undefined);
      assert.equal((await kvGet(page, 'workoutUnrestorable')).workout.sessionId, sid);
      assert.equal((await kvGet(page, 'workoutUnrestorable')).reason, 'version');
      // the started session's events are not all on the server yet in a down-link scenario: simulate the stale cache directly
      const st = await kvGet(page, 'state');
      await kvPut(page, 'lastStartedSeq', st.next_session.seq);
      rig.flags.down = true;
      await open();
      assert.equal(await page.locator('[data-a="start"]').count(), 0, 'no Start while the next session is stale');
      assert.match(await text(), /Start comes back once it syncs/);
      assert.equal(await page.locator('.banner').count(), 1, 'the sync banner always shows on a waiting Today'); assert.equal(await page.locator('[data-a="openPrint"]').count() >= 1, true);
      await shot('unrestorable-stale-today');
      rig.flags.down = false;
      void serverEvents;
    } finally {
      await browser.close(); await rig.stop();
    }
    assert.deepEqual(errors.filter((e) => !/Could not|net::/.test(e)), [], 'no uncaught page errors');
  });

  test(`storage unavailable, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new Error('storage blocked'); } }); });
    try {
      await page.goto(rig.url);
      await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
      await until(() => page.locator('[data-storage-unavailable]').count(), 'storage unavailable message');
      assert.equal(await page.locator('[data-a="start"]').count(), 0, 'Start is blocked');
      assert.match(await page.locator('#app').innerText(), /Can't save on this phone/);
      assert.equal(await page.locator('[data-a="start"]').count(), 0, 'Start stays inert'); assert.match(await page.locator('[data-storage-unavailable]').innerText(), /Close and reopen ezgym/);
      await page.screenshot({ path: path.join(SHOTS, `${size}-storage-unavailable.png`) });
    } finally { await browser.close(); await rig.stop(); }
  });
}
