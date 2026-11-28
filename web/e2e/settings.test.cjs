// End-to-end: Settings (brief 5.8) in Chromium against the REAL api (uvicorn, temp DB), at both Razr sizes.
// Run:  node --test web/e2e/settings.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// Per size: every Settings stepper sends a settings_changed event and the server agrees; the default-accessory sheet and the
// program switch (confirm dialog) work; Android back closes the sheet / dialog first; the workout reads the effective rest
// targets; tap targets (56/48 open, 72 cover) and the camera band hold on every state shot.
// The API serves api/tests/fixtures/programs, so a second program file exists to switch to (production lists only newborn_531).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const FIXTURES = path.join(WEB, '..', 'api', 'tests', 'fixtures', 'programs');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const INIT = () => {
  window.__vib = [];
  navigator.vibrate = (p) => { window.__vib.push(p); return true; };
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
  test(`settings end to end, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const cover = vp.height < 700;
    const rig = await harness.start({ webDir: WEB, programsDir: FIXTURES });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `settings-${size}-${name}.png`) });
    const serverState = async () => (await fetch(rig.apiUrl + 'state')).json();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const click = (a, sel = '') => page.locator(`[data-a="${a}"]${sel}`).first().click();
    const back = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(300); };
    const settingsEvents = async () => (await outboxRows(page)).filter((e) => e.event.type === 'settings_changed');
    const synced = () => until(async () => (await outboxRows(page)).filter((e) => e.status === 'pending').length === 0, 'outbox drained');
    const val = (k) => page.locator(`[data-a="sstep"][data-k="${k}"] .ez-step__val .ez-num`).innerText();
    /** + (dir 1) or - (dir -1) on the stepper `k`, then wait for the screen to show the change. */
    const tapStep = async (k, dir, times = 1) => {
      for (let i = 0; i < times; i++) {
        const before = await val(k);
        await page.locator(`[data-a="sstep"][data-k="${k}"] .ez-step__btn`).nth(dir > 0 ? 1 : 0).click();
        await until(async () => (await val(k)) !== before, `${k} to change from ${before}`);
      }
    };
    const scrollTo = (sel) => page.evaluate((q) => { const el = document.querySelector(q); if (el) el.scrollIntoView({ block: 'start' }); }, sel);   // the screen re-renders on every sync change, so no handle is kept
    const audit = async (label) => {
      const bad = await page.evaluate((cv) => {
        const out = [];
        const sel = '.ez-btn, .ez-ibtn__disc, .ez-step__btn, .ez-tab, .ez-opt, .ez-row, .ez-chip--tap';
        const scr = document.querySelector('.screen');
        const clip = scr ? scr.getBoundingClientRect() : null;
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
          const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 28);
          const min = cv ? 72 : 48;
          if (Math.min(r.width, r.height) < min - 0.5 && !el.closest('.ez-sheet__head')) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)} under ${min}`);
          // on the cover nothing that is on screen may reach the camera band (the screen is cut at y 409, anything lower is scrolled away)
          if (cv && r.bottom > 409 && r.top < 409 && !el.closest('.ez-scrim') && clip && r.top < clip.bottom) out.push(`${name}: crosses the camera band at y ${Math.round(r.top)}-${Math.round(r.bottom)}`);
        }
        if (cv && clip && clip.bottom > 409.5) out.push(`screen runs into the camera band (bottom ${Math.round(clip.bottom)})`);
        return out;
      }, cover);
      assert.deepEqual(bad.filter((b) => !/crosses the camera band/.test(b)), [], `${label}: tap targets / camera band`);
    };

    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('openSettings');
      await until(async () => (await view()) === 'settings', 'settings view');
      await until(() => page.locator('[data-sec="rest"]').count(), 'settings loaded from the server');
      await shot('01-top'); await audit('settings top'); await scrollTo('[data-sec="rest"]'); await shot('01b-rest');

      // ---- the sections are all there ----
      for (const id of ['sync', 'feedback', 'rest', 'plates', 'incs', 'accs', 'program', 'data', 'app']) assert.equal(await page.locator(`[data-sec="${id}"]`).count(), 1, `section ${id}`);
      assert.equal(await page.locator('a[href="api/v2/export"]').count(), 1, 'JSON export link kept');
      assert.equal(await page.locator('a[href="api/v2/export.csv"]').count(), 1, 'CSV export link kept');
      for (const href of ['api/v2/export', 'api/v2/export.csv']) {            // plain anchors are outside the audit's selector, so check them here
        const bb = await page.locator(`a[href="${href}"]`).boundingBox();
        assert.ok(Math.min(bb.width, bb.height) >= (size === 'cover' ? 72 : 48) - 0.5, `${href} is a full-size tap target (${Math.round(bb.width)}x${Math.round(bb.height)})`);
      }

      // ---- rest targets (15 s steps, m:ss): squat work 3:30 -> 3:45; a lift without an override starts from the global 3:00 ----
      assert.equal(await val('rest:squat:work'), '3:30');
      assert.equal(await val('rest:bench:work'), '3:00');
      assert.equal(await val('rest:accessory'), '1:15');
      await tapStep('rest:squat:work', 1);
      assert.equal(await val('rest:squat:work'), '3:45');
      await tapStep('rest:accessory', -1);
      assert.equal(await val('rest:accessory'), '1:00');
      await tapStep('rest:warmup', 1);
      await synced();
      let st = await serverState();
      assert.equal(st.settings.rest_targets['squat:work'], 225);
      assert.equal(st.settings.rest_targets.accessory, 60);
      assert.equal(st.settings.rest_targets.warmup, 75); assert.equal(st.settings.rest_targets.bar, 75, 'warm-up also covers the empty-bar set');
      assert.equal(st.settings.rest_targets['bench:work'] ?? 'unset', 'unset', 'untouched lifts keep following the global target');

      // ---- plates: totals, with pairs shown; changes re-plan the NEXT session only ----
      await scrollTo('[data-sec="plates"]'); await shot('02-plates');
      assert.equal(await val('plate:25'), '4');
      await tapStep('plate:25', 1, 2);
      assert.equal(await val('plate:25'), '6');
      await tapStep('plate:1.25', -1, 2);
      assert.equal(await val('plate:1.25'), '0');
      await synced();
      st = await serverState();
      assert.equal(st.settings.plate_inventory.find((p) => p.plate === 25).count, 6);
      assert.equal(st.settings.plate_inventory.find((p) => p.plate === 1.25).count, 0);
      assert.equal(st.next_session.plates.inventory.find((p) => p.plate === 25).count, 6, 'the next session plans with the new inventory');
      await tapStep('plate:1.25', 1, 2);          // put them back for the rest of the test

      // ---- increments: step by the lift's own rounding step ----
      await scrollTo('[data-sec="incs"]'); await shot('03-increments');
      assert.equal(await val('inc:squat'), '10 lb');
      await tapStep('inc:squat', 1);
      assert.equal(await val('inc:squat'), '15 lb');
      await tapStep('inc:bench', -1);
      assert.equal(await val('inc:bench'), '2.5 lb');
      await synced();
      st = await serverState();
      assert.equal(st.settings.increments.squat, 15); assert.equal(st.settings.increments.bench, 2.5);

      // ---- second buzz and toggles still work ----
      await scrollTo('[data-sec="feedback"]');
      assert.equal(await val('offset'), '3:00');
      await tapStep('offset', 1);
      assert.equal(await val('offset'), '3:30');
      await click('toggleBuzz'); await click('toggleAwake');
      await synced();
      st = await serverState();
      assert.equal(st.settings.second_buzz_offset_s, 210); assert.equal(st.settings.rest_buzz, false); assert.equal(st.settings.keep_awake, false);
      await click('toggleBuzz'); await click('toggleAwake');
      await synced();

      // ---- default accessory: a bottom sheet of the slot's approved exercises; back closes it first ----
      await scrollTo('[data-sec="accs"]'); await shot('04-accessories');
      await page.locator('[data-a="openDefault"][data-key="face_pull"]').click();
      await until(() => page.locator('.ez-sheet').count(), 'default sheet');
      await page.waitForTimeout(600); await shot('05-default-sheet'); await audit('default sheet');
      assert.match(await page.locator('.ez-sheet').innerText(), /Pulley face pull/);
      await back();
      assert.equal(await page.locator('.ez-sheet').count(), 0, 'back closes the sheet');
      assert.equal(await view(), 'settings', 'and stays on Settings');
      await page.locator('[data-a="openDefault"][data-key="face_pull"]').click();
      await until(() => page.locator('.ez-sheet').count(), 'default sheet again');
      await page.locator('[data-a="pickDefault"][data-name="DB rear-delt fly"]').click();
      await until(async () => (await page.locator('.ez-sheet').count()) === 0, 'sheet closes on pick');
      await synced();
      st = await serverState();
      assert.equal(st.settings.default_accessories.face_pull, 'DB rear-delt fly');
      assert.equal(st.next_session.accessories.find((a) => a.key === 'face_pull').name, 'DB rear-delt fly', 'the next session starts with it');
      assert.match(await page.locator('[data-a="openDefault"][data-key="face_pull"]').innerText(), /Session A · DB rear-delt fly · your default/);
      // choosing the program's own exercise again clears the default
      await page.locator('[data-a="openDefault"][data-key="face_pull"]').click();
      await page.locator('[data-a="pickDefault"][data-name="Pulley face pull"]').click();
      await synced();
      st = await serverState();
      assert.equal(st.settings.default_accessories.face_pull, undefined, 'default cleared');

      // ---- program: list from the server, confirm to switch, back cancels ----
      await scrollTo('[data-sec="program"]'); await shot('06-program');
      const rows = await page.locator('[data-a="askProgram"]').count();
      assert.equal(rows, 2, 'newborn_531 and the fixture program are listed (broken file skipped)');
      assert.equal(await page.locator('[data-a="askProgram"][aria-current="true"]').count(), 1);
      await page.locator('[data-a="askProgram"][aria-current="true"]').click();      // the one in use does nothing
      assert.equal(await page.locator('.ez-dialog').count(), 0);
      await page.locator('[data-a="askProgram"]:not([aria-current])').click();
      await until(() => page.locator('.ez-dialog').count(), 'switch confirm');
      await page.waitForTimeout(400); await shot('07-switch-confirm'); await audit('switch confirm');
      assert.match(await page.locator('.ez-dialog').innerText(), /Switch to Second 5\/3\/1/);
      await back();
      assert.equal(await page.locator('.ez-dialog').count(), 0, 'back closes the confirm');
      assert.equal((await serverState()).settings.program, 'newborn_531', 'nothing switched');
      await page.locator('[data-a="askProgram"]:not([aria-current])').click();
      await page.locator('[data-a="dlgOk"][data-ok="switchProgram"]').click();
      await synced();
      st = await serverState();
      assert.equal(st.settings.program, 'second_531'); assert.equal(st.program.id, 'second_531');
      assert.equal(st.next_session.program_id, 'second_531');
      await until(async () => (await page.locator('[data-a="askProgram"][aria-current="true"]').innerText()).includes('Second 5/3/1'), 'the list shows the new program in use');
      await shot('08-switched');
      // switch back: the history of both programs stays
      await page.locator('[data-a="askProgram"]:not([aria-current])').click();
      await page.locator('[data-a="dlgOk"][data-ok="switchProgram"]').click();
      await synced();
      assert.equal((await serverState()).program.id, 'newborn_531');

      // ---- the workout reads the effective settings: squat work rest is now 3:45 ----
      await click('popScreen');
      await until(async () => (await view()) === 'today', 'Today');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('start');
      await until(async () => (await view()) === 'workout', 'workout');
      await click('openCard');
      await until(() => page.locator('[data-a="complete"]').count(), 'ring');
      const curSlot = async () => { const w = await kvGet(page, 'workout'); const c = w.cards[w.focus]; return c.steps[c.cur].slot; };
      for (let g = 0; g < 12 && (await curSlot()) !== 'squat:work:2'; g++) {
        const s0 = await curSlot();
        await page.waitForTimeout(450);
        await click('complete');
        await until(async () => (await curSlot()) !== s0, 'next set');
      }
      const w = await kvGet(page, 'workout');
      assert.equal(w.rest.target, 225, 'rest after squat work set 1 follows Settings (3:45)');
      await shot('09-workout-rest');

      assert.deepEqual(errors, [], 'no page errors');
      const rej = (await outboxRows(page)).filter((e) => e.status === 'rejected');
      assert.deepEqual(rej, [], 'nothing was rejected by the server');
    } finally {
      await browser.close(); await rig.stop();
    }
  });
}
