// End-to-end: the shared look of the app (one header-button style, one toggle style, empty states as cards), Chromium against the
// REAL api (uvicorn, temp DB), at both Razr sizes.
// Run:  node --test web/e2e/look.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
//  - Today's header actions (Print, Settings) are dark secondary pills with an icon and a label (sliders, not a sun), 48 / 72 px
//  - Settings' back button names where it goes ("Today"), as a pill on the open screen and the band button on the cover
//  - every toggle is a dark switch with a green dot when on and an outline when off, never chalk; the buzz copy and "AMRAP set" read as agreed
//  - History with no sessions is an EmptyState card (icon, heading, sentence), not a bare paragraph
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

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`shared look: header buttons, toggles, empty states, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cover = vp.height < 700, tap = cover ? 72 : 48;
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `look-${size}-${name}.png`) });
    const click = (a, extra = '') => page.locator(`[data-a="${a}"]${extra}`).first().click();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="openSettings"]').count(), 'Today header');

      // ---- Today: Print and Settings are the same dark pill, icon + label ----
      const pills = await page.evaluate(() => [...document.querySelectorAll('[data-a="openPrint"], [data-a="openSettings"]')].map((w) => {
        const b = w.querySelector('button'), r = b.getBoundingClientRect();
        return { act: w.dataset.a, cls: b.className, text: b.textContent.trim(), svg: !!b.querySelector('svg'), h: r.height, bg: getComputedStyle(b).backgroundColor, right: r.right };
      }));
      assert.deepEqual(pills.map((p) => p.act), ['openPrint', 'openSettings'], 'Print and Settings are in the Today header');
      for (const p of pills) {
        assert.match(p.cls, /ez-btn--secondary/, `${p.act} is a secondary pill`);
        assert.ok(p.svg && p.text.length > 2, `${p.act} has an icon and a label`);
        assert.ok(p.h >= tap - 0.5, `${p.act} is ${p.h} px tall, needs ${tap}`);
        assert.ok(p.right <= vp.width, `${p.act} fits the screen`);
      }
      assert.deepEqual(pills.map((p) => p.text), ['Print', 'Settings']);
      assert.equal(new Set(pills.map((p) => p.bg)).size, 1, 'both pills share one background');
      assert.equal(await page.locator('.row.sp .ez-ibtn').count(), 0, 'no icon-disc button in the header');
      assert.ok(await page.locator('[data-a="openSettings"] svg path[d^="M4 7h9"]').count(), 'Settings uses the sliders icon, not the sun');
      await shot('today');

      // ---- History with nothing in it: a card, not a paragraph ----
      await click('tab', '[data-tab="history"]');
      await until(() => page.locator('.ez-empty').count(), 'history empty card');
      const empty = page.locator('.ez-empty');
      assert.match(await empty.innerText(), /No sessions yet/); assert.match(await empty.innerText(), /The first one shows here once it has synced\./);
      assert.ok(await empty.locator('svg').count(), 'the history icon');
      assert.equal(await empty.locator('h2').count(), 1, 'a heading');
      assert.equal(await page.locator('.screen > .stack > p.body').count(), 0, 'no bare empty paragraph left on the screen');
      await shot('history-empty');

      // ---- Settings: back names its destination; toggles are dark switches ----
      await click('tab', '[data-tab="today"]');
      await until(() => page.locator('[data-a="openSettings"]').count(), 'Today again');
      await click('openSettings');
      await until(async () => (await view()) === 'settings', 'settings');
      const backBtn = page.locator('[data-a="popScreen"] button').first();
      assert.match(await backBtn.innerText(), /Today/, 'Back says where it goes');
      assert.match(await backBtn.getAttribute('class'), /ez-btn--secondary/);
      assert.ok(await backBtn.locator('svg').count());
      if (cover) { const b = await backBtn.boundingBox(); assert.ok(b.x >= 11.5 && b.x + b.width <= 206.5 && b.y >= 409, 'the cover Back stays in the camera-band zone'); }

      const t = await page.locator('#app').innerText();
      assert.match(t, /Vibrate when rest reaches the target/); assert.match(t, /Again, this long after the target/); assert.match(t, /AMRAP set/);
      assert.doesNotMatch(t, /Top set \(AMRAP\)/); assert.doesNotMatch(t, /and again later/);
      const sw = () => page.evaluate(() => [...document.querySelectorAll('[role="switch"]')].map((b) => {
        const r = b.getBoundingClientRect(), cs = getComputedStyle(b), dot = b.querySelector('.ez-toggle__dot');
        return { on: b.getAttribute('aria-checked'), cls: b.className, text: b.textContent.trim(), bg: cs.backgroundColor, h: r.height, w: r.width, dot: dot ? getComputedStyle(dot).backgroundColor : null, name: b.getAttribute('aria-label') };
      }));
      let s = await sw();
      assert.equal(s.length, 5, 'Rest buzz, Keep screen awake and the three Home Assistant ones');
      for (const x of s) {
        assert.equal(x.on, 'true'); assert.match(x.cls, /is-on/); assert.equal(x.text, 'On');
        assert.notEqual(x.bg, 'rgb(236, 232, 221)', 'On is not chalk'); assert.ok(x.dot, 'a green dot'); assert.ok(x.h >= tap - 0.5 && x.w >= tap - 0.5, `${x.name} is ${x.w}x${x.h}`);
      }
      assert.deepEqual(s.map((x) => x.name), ['Rest buzz', 'Keep screen awake', 'On start', 'On finish', 'Rest over']);
      assert.equal(await page.locator('.opt-row .ez-chip').count(), 0, 'no chip is used as a switch');
      await shot('settings-toggles-on');
      await click('toggleBuzz');
      await until(async () => (await sw())[0].on === 'false', 'Rest buzz off');
      s = await sw();
      assert.equal(s[0].text, 'Off'); assert.equal(s[0].dot, null); assert.equal(s[0].bg, 'rgba(0, 0, 0, 0)', 'Off is an outline, no fill'); assert.equal(s[1].on, 'true');
      await shot('settings-toggles-off');
      await click('toggleBuzz');
      await until(async () => (await sw())[0].on === 'true', 'Rest buzz back on');

      // ---- Back lands on Today ----
      await (cover ? page.locator('.band [data-a="popScreen"]').first() : backBtn).click();
      await until(async () => (await view()) === 'today', 'back on Today');
      assert.deepEqual(errors, [], 'no page errors');
    } finally {
      await browser.close(); await rig.stop();
    }
  });
}
