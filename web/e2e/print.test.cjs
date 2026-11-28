// End-to-end: the paper copy at both Razr sizes, against the real api. Run: node --test web/e2e/print.test.cjs
// Today -> Print -> the sheet (every set, AMRAP +, plates, tick boxes) -> Back lands on Today. Offline it still renders from the cache.
// Mid-workout: Print from the cards header changes nothing in the workout and Back returns to the cards.
// Screenshots (screen and print media) go to web/test/shots/ unless SHOTS=<dir>. The print stylesheet is checked through a real PDF.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}
const kv = (p, key) => p.evaluate((k) => new Promise((resolve, reject) => {
  const o = indexedDB.open('ezgym'); o.onerror = () => reject(o.error);
  o.onsuccess = () => { const db = o.result; const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { db.close(); resolve(q.result); }; };
}), key);

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`paper copy, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const shot = (name, o = {}) => page.screenshot({ path: path.join(SHOTS, `print-${size}-${name}.png`), ...o });
    try {
      await page.goto(rig.url);
      await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(async () => (await kv(page, 'state')) && (await page.locator('[data-a="start"]').count()), 'state cached and Start shown');
      await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker control');

      // ---- from Today
      await page.locator('[data-a="openPrint"]').first().click();
      await until(async () => (await view()) === 'print', 'print view');
      const model = await page.evaluate(() => {
        const sheet = document.querySelector('[data-print-sheet]');
        return {
          lifts: [...sheet.querySelectorAll('h2')].map((h) => h.textContent),
          rows: sheet.querySelectorAll('tbody tr:not(.pp-g)').length, boxes: sheet.querySelectorAll('.pp-box').length,
          amrap: [...sheet.querySelectorAll('.pp-t')].filter((e) => e.textContent.includes('+')).length, beat: sheet.textContent.includes('beat 5'),
          head: sheet.querySelector('h1').textContent, groups: [...sheet.querySelectorAll('.pp-g th')].map((e) => e.textContent),
        };
      });
      const state = await kv(page, 'state'), rx = state.next_session;
      const sets = rx.lifts.reduce((n, l) => n + l.sets.length, 0) + rx.accessories.reduce((n, a) => n + a.slots.length, 0);
      assert.equal(model.rows, sets, 'one row per prescribed set');
      assert.equal(model.boxes, sets, 'a tick box on every row');
      assert.ok(model.amrap >= 2 && model.beat, 'AMRAP sets are marked + and say beat N');
      assert.equal(model.head, rx.title);
      assert.ok(model.groups.some((g) => /^FSL/.test(g)) && model.groups.includes('WARM-UP') && model.groups.includes('WORK'));
      assert.ok(model.lifts.includes('Squat') && model.lifts.includes('Bench press'));
      // nothing sticks out sideways on screen
      const over = await page.evaluate(() => { const s = document.querySelector('[data-print-sheet]'), a = document.getElementById('app').getBoundingClientRect(); return s.scrollWidth - s.clientWidth + Math.max(0, s.getBoundingClientRect().right - a.right); });
      assert.ok(over <= 1, 'sheet fits the screen width, over by ' + over);
      await shot('screen-top');
      await page.locator('[data-print-screen]').evaluate((e) => { e.scrollTop = 600; });
      await shot('screen-scrolled');

      // ---- Back returns to Today (Android back = history back)
      await page.goBack();
      await until(async () => (await view()) === 'today' || (await page.locator('[data-a="dlgOk"]').count()), 'back from print');
      assert.equal(await view(), 'today');
      assert.equal(await page.locator('[data-a="dlgOk"]').count(), 0, 'no exit dialog: Back from the sheet only pops it');

      // ---- the print stylesheet: a real PDF, black on white, several pages when it is long, no app chrome
      await page.locator('[data-a="openPrint"]').first().click();
      await until(async () => (await view()) === 'print', 'print view again');
      await page.emulateMedia({ media: 'print' });
      const css = await page.evaluate(() => {
        const cs = (e) => getComputedStyle(e);
        const app = document.getElementById('app'), sheet = document.querySelector('[data-print-sheet]');
        return { pos: cs(app).position, bg: cs(sheet).backgroundColor, color: cs(sheet).color, hidden: [...document.querySelectorAll('.no-print')].every((e) => cs(e).display === 'none'), tabs: document.querySelectorAll('.tabs-wrap').length, h: document.documentElement.scrollHeight };
      });
      assert.equal(css.pos, 'static'); assert.equal(css.bg, 'rgb(255, 255, 255)'); assert.equal(css.color, 'rgb(0, 0, 0)'); assert.ok(css.hidden, 'buttons are not printed');
      for (const fmt of ['A4', 'Letter']) {
        const pdf = await page.pdf({ format: fmt, printBackground: false, preferCSSPageSize: false });
        fs.writeFileSync(path.join(SHOTS, `print-${size}-${fmt}.pdf`), pdf);
        const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
        assert.ok(pages >= 1 && pages <= 4, `${fmt}: ${pages} pages`);
      }
      await shot('print-media', { fullPage: false });
      await page.emulateMedia({ media: 'screen' });
      await page.goBack(); await until(async () => (await view()) === 'today', 'today again');

      // ---- offline: reload with the server down, the sheet still renders from the cached state
      rig.flags.down = true; await ctx.setOffline(true);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await page.locator('[data-a="openPrint"]').first().click();
      await until(async () => (await page.locator('[data-print-sheet] tbody tr:not(.pp-g)').count()) === sets, 'sheet rows offline');
      await page.goBack(); await until(async () => (await view()) === 'today', 'today offline');
      rig.flags.down = false; await ctx.setOffline(false);

      // ---- mid-workout: Start, log two sets, Print from the cards header (open phone) or Today (cover): nothing changes, Back returns
      await page.locator('[data-a="start"]').first().click();
      await until(async () => (await view()) === 'workout', 'workout');
      await page.locator('[data-a="openCard"]').first().click();
      await until(async () => (await screen()) === 'ring', 'ring');
      for (let i = 0; i < 2; i++) { await page.waitForTimeout(450); await page.locator('[data-a="complete"]').first().click(); await page.waitForTimeout(150); }
      if (await screen() === 'ring') { await page.locator('[data-a="cards"]').first().click(); await until(async () => (await screen()) === 'cards', 'cards'); }
      const wBefore = JSON.stringify(await kv(page, 'workout'));
      const outbox = () => page.evaluate(() => new Promise((resolve) => { const o = indexedDB.open('ezgym'); o.onsuccess = () => { const q = o.result.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => { o.result.close(); resolve(q.result.length); }; }; }));
      const nBefore = await outbox();
      if (size === 'open') await page.locator('.abs [data-a="openPrint"]').first().click();
      else { await page.goBack(); await until(async () => (await page.locator('[data-a="dlgOk"]').count()) > 0, 'leave dialog'); await page.locator('[data-a="dlgOk"][data-ok="goHome"]').click(); await until(async () => (await view()) === 'today', 'today mid-workout'); await page.locator('[data-a="openPrint"]').first().click(); }
      await until(async () => (await view()) === 'print', 'print mid-workout');
      assert.match(await page.locator('[data-print-sheet] .pp-head p').first().innerText(), /in progress/);
      await shot('workout');
      assert.equal(JSON.stringify(await kv(page, 'workout')).replace(/"view":"[a-z]+"/, ''), wBefore.replace(/"view":"[a-z]+"/, ''), 'opening the sheet leaves the workout as it was');
      await page.goBack();
      if (size === 'open') {
        await until(async () => (await view()) === 'workout' && (await screen()) === 'cards', 'back on the cards');
        assert.equal(JSON.stringify(await kv(page, 'workout')), wBefore, 'the workout is exactly as it was');
        assert.equal(await outbox(), nBefore, 'no events were produced');
      } else {
        await until(async () => (await view()) === 'today', 'back on Today');
        assert.equal(await outbox(), nBefore);
        await page.locator('[data-a="resumeWorkout"]').first().click();
        await until(async () => (await view()) === 'workout', 'resumed');
      }
      assert.deepEqual(errors, []);
    } finally {
      await browser.close(); await rig.stop();
    }
  });
}
