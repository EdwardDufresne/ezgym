// End-to-end (Chromium, real api, both Razr sizes): the lift-card box shows the load, the cover header leads with progress,
// and an added accessory can be undone (its accessory_added is held for the 8 s strip, never appended and then removed).
// Run:  node --test web/e2e/cards-polish.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const INIT = () => { navigator.vibrate = () => true; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => {}; return s; } } }); };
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
  test(`card box, cover header and add-accessory undo, ${size} screen`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    const shot = (n) => page.screenshot({ path: path.join(SHOTS, `cards-polish-${size}-${n}.png`) });
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const wk = () => kvGet(page, 'workout');
    const serverTypes = async () => ((await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events || []).map((e) => e.type);
    const outboxTypes = async () => (await outboxRows(page)).map((r) => r.event.type);
    const addHammer = async () => {
      await page.locator('[data-a="pickTab"][data-slot="Arms"]').click(); await page.waitForTimeout(150);
      await page.locator('[data-a="pickAdd"][data-name="Hammer curl"]').click();
      await until(async () => (await screen()) === 'cards' && (await page.locator('.ez-toast--slim').count()), 'cards with the undo strip');
    };
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('start'); await until(async () => (await screen()) === 'cards', 'cards');
      await page.waitForTimeout(400);
      await shot('1-cards');

      // ---- U29 / U28 ----
      if (size === 'cover') {
        const g = await page.evaluate(() => {
          const h = document.querySelector('header.abs'), btn = h.querySelector('.endc .ez-btn'), prog = [...h.querySelectorAll('.ez-num')][0];
          const b = btn.getBoundingClientRect(), p = prog.getBoundingClientRect();
          return { btnLeft: b.left, btnH: b.height, btnRight: b.right, progLeft: p.left, progText: prog.textContent, fs: parseFloat(getComputedStyle(prog).fontSize), ghost: !btn.classList.contains('ez-btn--primary') };
        });
        assert.match(g.progText, /^Session A · 0\/\d+$/); assert.ok(g.fs >= 28, 'progress is num-md');
        assert.ok(g.progLeft < 40 && g.btnLeft > 220, 'progress top-left, End workout top-right');
        assert.ok(g.btnH >= 72 && g.ghost, 'End workout is a quiet (non-primary) pill, still 72 px tall');
      } else {
        const box = await page.evaluate(() => { const b = document.querySelector('.nextbox'); return { text: b.innerText, plates: b.querySelectorAll('.ez-pp').length }; });
        assert.match(box.text, /LOAD/i); assert.match(box.text, /Empty bar/); assert.doesNotMatch(box.text, /45 × 5/, 'the first set is not repeated');
        const sz = await page.evaluate(() => [...document.querySelectorAll('.dcard:first-child .ez-card__facts dd')].map((e) => parseFloat(getComputedStyle(e).fontSize)));
        assert.ok(sz.length === 2 && sz.every((x) => x >= 28), 'Top set and Last time at num-md or bigger: ' + sz);
        await click('next'); await page.waitForTimeout(350);
        const bench = await page.evaluate(() => document.querySelector('.nextbox').innerText);
        assert.match(bench, /LOAD/i); assert.doesNotMatch(bench, /First set/i);
        await click('prev'); await page.waitForTimeout(350);
        await shot('2-load-box');
      }

      // ---- U30: undo removes the held add ----
      for (let i = 0; i < 3; i++) await click('next');
      await page.waitForTimeout(350);
      const n0 = (await wk()).cards.length;
      await click('openCard'); await until(() => page.locator('.ez-sheet').count(), 'add sheet'); await page.waitForTimeout(450);
      await addHammer();
      await shot('3-added-strip');
      assert.match(await page.locator('.ez-toast--slim').innerText(), /Added Hammer curl/);
      assert.equal((await wk()).cards.length, n0 + 1);
      assert.ok(!(await outboxTypes()).includes('accessory_added'), 'nothing queued while the strip is open');
      assert.ok(!(await serverTypes()).includes('accessory_added'));
      await page.locator('.ez-toast__act').click();
      await until(async () => (await wk()).cards.length === n0, 'the card is gone');
      assert.equal(await screen(), 'cards'); assert.equal(await page.locator('.ez-toast--slim').count(), 0, 'strip closed');
      await shot('4-after-undo');
      await page.waitForTimeout(9500);
      assert.ok(!(await outboxTypes()).includes('accessory_added'), 'an undone add is never queued');
      assert.ok(!(await serverTypes()).includes('accessory_added'), 'an undone add never reaches the server');

      // ---- the strip runs out: the add goes out, the card stays ----
      await click('openCard'); await until(() => page.locator('.ez-sheet').count(), 'add sheet 2'); await page.waitForTimeout(450);
      await addHammer();
      await until(async () => !(await page.locator('.ez-toast--slim').count()), 'strip closes after 8 s', 12000);
      await until(async () => (await serverTypes()).filter((t) => t === 'accessory_added').length === 1, 'accessory_added reached the server once');
      assert.equal((await wk()).cards.length, n0 + 1);

      // ---- a reload inside the window commits the add (no strip left to undo it) ----
      await click('next'); await page.waitForTimeout(350);
      await click('openCard'); await until(() => page.locator('.ez-sheet').count(), 'add sheet 3'); await page.waitForTimeout(450);
      await page.locator('[data-a="pickTab"][data-slot="Arms"]').click(); await page.waitForTimeout(150);
      const other = await page.locator('[data-a="pickAdd"]:not([data-name="Hammer curl"])').first().getAttribute('data-name');
      await page.locator(`[data-a="pickAdd"][data-name="${other}"]`).click();
      await until(async () => (await page.locator('.ez-toast--slim').count()) > 0 && (await wk()).cards.length === n0 + 2, 'second add with strip');
      assert.equal((await serverTypes()).filter((t) => t === 'accessory_added').length, 1, 'held, not sent yet');
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(async () => (await serverTypes()).filter((t) => t === 'accessory_added').length === 2, 'the reload committed the held add');
      assert.equal((await wk()).cards.length, n0 + 2); assert.equal((await wk()).pendingAdd, null);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await rig.stop(); }
  });
}
