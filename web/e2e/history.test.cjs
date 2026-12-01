// End-to-end: the History tab in Chromium against the REAL api (uvicorn, temp DB), at both Razr sizes.
// Run:  node --test web/e2e/history.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// Per size: two sessions seeded through the API -> History list (counts, AMRAP results) -> open a session -> correct a set with the
// steppers (set_corrected, proposals recomputed by the server) -> un-skip a skipped set -> correct an AUX set -> correct offline
// (queued, "Not synced", then sent) -> Android back closes the editor first -> delete with confirm + 8 s undo strip -> Recently
// deleted -> restore. Every state is audited for tap targets (72 cover / 48 open) and the camera band.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

async function idb(p, fn, arg) {
  return p.evaluate(({ fnSrc, arg }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('ezgym');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const db = open.result; Promise.resolve(eval('(' + fnSrc + ')')(db, arg)).then((v) => { db.close(); resolve(v); }, reject); };
  }), { fnSrc: fn.toString(), arg });
}
const outboxRows = (p) => idb(p, (db) => new Promise((r) => { const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => r(q.result); }));
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}

let clock = Date.parse('2026-11-23T17:00:00Z');
const ev = (type, sid, payload) => ({ id: crypto.randomUUID(), type, at: new Date((clock += 1000)).toISOString(), session_id: sid, program_id: 'newborn_531', payload });
/** One finished session through the API: every set as prescribed (AMRAP sets +3), `skip` slots skipped, one AUX set. */
async function seed(rig, { skip = [], aux = false, note } = {}) {
  const nxt = await (await fetch(rig.apiUrl + 'sessions/next')).json();
  const sid = crypto.randomUUID();
  const evs = [ev('session_started', sid, { seq: nxt.seq, session_key: nxt.session_key })];
  const log = (slot, reps, weight, pw) => evs.push(skip.includes(slot) ? ev('set_skipped', sid, { slot }) : ev('set_logged', sid, { slot, reps, ...(weight != null ? { weight } : {}), ...(pw != null ? { prescribed_weight: pw } : {}) }));
  for (const l of nxt.lifts) for (const s of l.sets) log(s.slot, s.reps + (s.amrap || s.calibration ? 3 : 0), s.weight, s.weight);
  for (const a of nxt.accessories) a.slots.forEach((slot) => log(slot, a.reps, a.equipment === 'pulley' ? 40 : a.equipment === 'powerblock' ? 50 : null, null));
  if (aux) evs.push(ev('aux_set_added', sid, { aux_id: crypto.randomUUID(), exercise: nxt.lifts[0].name, reps: 5, weight: nxt.lifts[0].sets.find((s) => s.kind === 'supplemental').weight, note: 'FSL' }));
  evs.push(ev('session_ended', sid, { ended_early: skip.length > 0, minimum: false, ...(note ? { note } : {}) }));
  const r = await (await fetch(rig.apiUrl + 'events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: evs }) })).json();
  assert.equal(r.counts.rejected || 0, 0, JSON.stringify(r.results.filter((x) => x.status !== 'accepted')));
  return sid;
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`History tab end to end, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cover = vp.height < 700;
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `history-${size}-${name}.png`) });
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const click = (a, extra = '') => page.locator(`[data-a="${a}"]${extra}`).first().click();
    const serverDetail = async (id) => (await fetch(rig.apiUrl + 'history/' + id)).json();
    const serverList = async (q = '') => (await (await fetch(rig.apiUrl + 'history' + q)).json()).sessions;
    const pending = async () => (await outboxRows(page)).filter((e) => e.status === 'pending');
    const text = () => page.locator('#app').innerText();
    const row = (slot) => page.locator(`[data-row="${slot}"]`);
    const open = async () => { await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1'); };

    /** Tap targets (72 cover / 48 open) and the camera band: only the band's check / Back may sit below y 409 on the cover. */
    const audit = async (label) => {
      const bad = await page.evaluate((cv) => {
        const out = [];
        const sel = '.ez-btn, .ez-ibtn__disc, .ez-step__btn, .ez-tab, .ez-opt, .ez-row, .hd-set, .ez-toast__act';
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const sc = el.closest('.screen');
          if (sc) { const s = sc.getBoundingClientRect(); if (r.bottom <= s.top + 1 || r.top >= s.bottom - 1) continue; }   // scrolled out of view
          const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 24);
          const min = cv ? 72 : 48;
          if (Math.min(r.width, r.height) < min - 0.5 && !el.closest('.ez-sheet__head')) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)} under ${min}`);
          if (cv && r.bottom > 409 && !el.closest('.ez-scrim')) {
            const clipped = sc && sc.getBoundingClientRect().bottom <= 409.5;
            if (!clipped && !(el.closest('.band') && r.left >= 11.5 && r.right <= 206.5)) out.push(`${name}: in the camera band at ${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)}`);
          }
        }
        return out;
      }, cover);
      assert.deepEqual(bad, [], `${label}: tap targets / camera band`);
    };
    const flush = async () => { await until(async () => (await pending()).length === 0, 'outbox empty'); };
    const back = () => page.evaluate(() => window.history.back());

    try {
      const sA = await seed(rig, { skip: ['squat:work:3', 'squat:warmup:1'], aux: true, note: 'felt heavy' });
      const sB = await seed(rig, {});
      await open();
      await until(() => page.locator('[data-a="start"]').count(), 'Today');
      await click('tab', '[data-tab="history"]');
      await until(() => page.locator('[data-session]').count().then((n) => n === 2), 'two sessions in the list');
      await page.waitForTimeout(400);
      await shot('01-list'); await audit('list');
      let t = await text();
      assert.match(t, /Session B/); assert.match(t, /Session A/);
      assert.match(t, /Deadlift \d+(\.\d+)? × 8/, 'the AMRAP results show in the list');
      assert.match(t, /Mon 23 Nov/, 'dates read like Mon 23 Nov');
      const srv = await serverList();
      const a = srv.find((x) => x.id === sA), b = srv.find((x) => x.id === sB);
      const counts = (x) => `${x.work_logged} work sets${x.accessory_done ? ` · ${x.accessory_done} accessory` : ''}${x.work_skipped + x.accessory_skipped ? ` · ${x.work_skipped + x.accessory_skipped} skipped` : ''}`;
      assert.ok(t.includes(counts(b)), 'list count is the work-set / accessory count Today and Complete use');
      assert.ok(t.includes(counts(a)));
      assert.equal(await page.locator('[data-deleted-row]').count(), 0, 'no Recently deleted row while nothing is deleted');

      // ---- open session A (the older one: two skipped sets, an AUX set) ----
      await page.locator(`[data-session="${sA}"]`).click();
      await until(() => row('squat:work:1').count(), 'detail rows');
      assert.equal(await view(), 'historyDetail');
      await shot('02-detail-top'); await audit('detail');
      t = await text();
      assert.match(t, /felt heavy/);
      assert.equal(await row('squat:work:3').getAttribute('data-status'), 'skipped');
      assert.equal(await page.locator('.hd-set').count() > 20, true, 'every set of the session is listed');

      // ---- correct a logged set with the steppers: reps +1 ----
      await row('squat:work:2').scrollIntoViewIfNeeded();
      await row('squat:work:2').click();
      await until(() => page.locator('.hd-edit').count(), 'editor');
      await shot('03-editor'); await audit('editor');
      assert.match(await page.locator('.hd-edit').innerText(), /correcting/i);
      await page.locator('[data-a="hreps"] .ez-step__btn').nth(1).click();
      await page.locator('[data-a="hweight"] .ez-step__btn').nth(1).click();     // weight up: a loadable weight, not +5 blindly
      const before = (await serverDetail(sA)).prescription.lifts[0].sets.find((s) => s.slot === 'squat:work:2').log;
      await click('hdSave');
      await until(() => page.locator('.hd-edit').count().then((n) => n === 0), 'editor closed');
      await flush();
      const after = (await serverDetail(sA)).prescription.lifts[0].sets.find((s) => s.slot === 'squat:work:2').log;
      assert.equal(after.reps, before.reps + 1);
      assert.ok(after.weight > before.weight, `weight stepped up (${before.weight} -> ${after.weight})`);
      const evs = (await serverDetail(sA)).events.filter((e) => e.type === 'set_corrected');
      assert.equal(evs.length, 1); assert.deepEqual(Object.keys(evs[0].payload).sort(), ['reps', 'slot', 'weight']);
      await shot('04-after-correction');

      // ---- un-skip the skipped AMRAP set: it logs, and the server recomputes AMRAP / e1RM / proposals ----
      const tops0 = (await serverDetail(sA)).top_sets;
      assert.ok(!tops0.some((x) => x.lift === 'squat' && x.slot === 'squat:work:3'), 'the skipped top set is not a result');
      await row('squat:work:3').scrollIntoViewIfNeeded();
      await row('squat:work:3').click();
      await until(() => page.locator('.hd-edit').count(), 'editor for the skipped set');
      assert.match(await page.locator('.hd-edit').innerText(), /was skipped/);
      await shot('05-editor-skipped');
      for (let i = 0; i < 4; i++) await page.locator('[data-a="hreps"] .ez-step__btn').nth(1).click();
      await click('hdSave');
      await flush();
      const dA = await serverDetail(sA);
      const top = dA.top_sets.find((x) => x.slot === 'squat:work:3');
      assert.ok(top && top.reps === 9 && top.e1rm > 0, 'AMRAP and e1RM recomputed by the server: ' + JSON.stringify(top));
      assert.equal(dA.work_skipped, a.work_skipped - 1);
      await until(async () => (await row('squat:work:3').getAttribute('data-status')) === 'logged', 'the row shows the set as logged');
      assert.ok((await text()).includes('★'), 'the AMRAP star shows');

      // ---- an AUX set: one aux_set_corrected, same aux_id, still one AUX row ----
      const auxRow = page.locator('[data-row^="aux:"]').first();
      await auxRow.scrollIntoViewIfNeeded();
      await auxRow.click();
      await shot('aux-editor');
      await page.locator('[data-a="hreps"] .ez-step__btn').nth(1).click();
      await click('hdSave');
      await flush();
      const dA2 = await serverDetail(sA);
      assert.equal(dA2.aux_sets.length, 1); assert.equal(dA2.aux_sets[0].reps, 6); assert.equal(dA2.aux_sets[0].aux_id, dA.aux_sets[0].aux_id, "the AUX id is kept");
      assert.equal(await page.locator('[data-row^="aux:"]').count(), 1);

      // ---- offline: the correction queues and shows "Not synced", then goes out once ----
      await ctx.setOffline(true);
      await row('squat:work:1').scrollIntoViewIfNeeded();
      await row('squat:work:1').click();
      await page.locator('[data-a="hreps"] .ez-step__btn').nth(0).click();
      await shot('06-editor-offline'); await audit('editor offline');
      await click('hdSave');
      await until(async () => (await pending()).length === 1, 'one queued correction');
      assert.match(await text(), /1 change waiting to sync/);
      assert.equal(await page.locator('[data-row="squat:work:1"] .ez-chip').count(), 1, 'the set says Not synced');
      await shot('07-pending'); await audit('pending');
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      assert.equal((await pending()).length, 1, 'the queue survives a reload');
      await ctx.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await flush();
      assert.equal((await outboxRows(page)).filter((e) => e.status === 'rejected').length, 0);
      assert.equal((await serverDetail(sA)).prescription.lifts[0].sets.find((s) => s.slot === 'squat:work:1').log.reps, 4);

      // ---- Android back: closes the editor first, then the detail, then the tab goes to Today ----
      await open(); await click('tab', '[data-tab="history"]');
      await page.locator(`[data-session="${sB}"]`).click();
      await until(() => row('deadlift:work:1').count(), 'detail B');
      await row('deadlift:work:1').click();
      await until(() => page.locator('.hd-edit').count(), 'editor B');
      await back();
      await until(() => page.locator('.hd-edit').count().then((n) => n === 0), 'back closed the editor');
      assert.equal(await view(), 'historyDetail', 'the detail stays');
      await back();
      await until(async () => (await view()) === 'history', 'back popped to the list');
      assert.equal((await pending()).length, 0, 'cancelling sent nothing');

      // ---- delete with confirm, the 8 s undo strip, Recently deleted, restore ----
      await page.locator(`[data-session="${sB}"]`).click();
      await until(() => row('deadlift:work:1').count(), 'detail B again');
      await click('askDelete');
      await until(() => page.locator('.ez-dialog').count(), 'confirm dialog');
      await shot('08-delete-dialog'); await audit('delete dialog');
      assert.match(await page.locator('.ez-dialog').innerText(), /Delete this session\?/);
      await back();                                                       // back closes the dialog, nothing deleted
      await until(() => page.locator('.ez-dialog').count().then((n) => n === 0), 'dialog closed by back');
      assert.equal((await serverList()).length, 2);
      await click('askDelete');
      await click('dlgOk');
      await until(async () => (await view()) === 'history', 'back on the list after deleting');
      assert.equal(await page.locator(`[data-session="${sB}"]`).count(), 0, 'the session left the list at once');
      assert.equal(await page.locator('.ez-toast--slim, .ez-toast').count() > 0, true, 'the undo strip shows');
      await shot('09-undo-strip'); await audit('undo strip');
      await click('openDeleted').catch(() => {});
      await flush();
      // undo within 8 s
      await open(); await click('tab', '[data-tab="history"]');
      assert.equal((await serverList()).length, 1, 'deleted on the server');
      assert.equal((await serverList('?include_deleted=true')).filter((x) => x.status === 'deleted').length, 1);
      assert.equal(await page.locator('[data-deleted-row]').count(), 1, 'Recently deleted row at the bottom');
      await shot('10-list-with-deleted'); await audit('list with deleted');
      await click('openDeleted');
      await until(() => page.locator('[data-deleted]').count(), 'deleted list');
      await shot('11-recently-deleted'); await audit('recently deleted');
      await click('restoreSession');
      await flush();
      await until(async () => (await serverList()).length === 2, 'restored on the server');
      await until(async () => (await view()) === 'history', 'back to the list after the last restore');
      assert.equal(await page.locator(`[data-session="${sB}"]`).count(), 1);

      // the undo strip itself: delete, then Undo inside 8 s
      await page.locator(`[data-session="${sB}"]`).click();
      await click('askDelete'); await click('dlgOk');
      await until(() => page.locator('.ez-toast__act').count(), 'undo strip');
      await page.locator('.ez-toast__act').click();
      await flush();
      await until(async () => (await serverList()).length === 2, 'undo restored it');
      assert.equal(await page.locator(`[data-session="${sB}"]`).count(), 1);
      assert.equal(await page.locator('[data-deleted-row]').count(), 0);
      // and the strip goes away by itself after 8 s
      await page.locator(`[data-session="${sB}"]`).click();
      await click('askDelete'); await click('dlgOk');
      await until(() => page.locator('.ez-toast__act').count(), 'undo strip again');
      await until(async () => (await page.locator('.ez-toast__act').count()) === 0, 'strip expired', 10500);
      await flush();

      assert.deepEqual(errors, [], 'no page errors');
      assert.equal((await outboxRows(page)).filter((e) => e.status === 'rejected').length, 0, 'nothing was rejected');
    } finally {
      await browser.close(); await rig.stop();
    }
  });
}
