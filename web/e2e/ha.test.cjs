// End-to-end: Home Assistant hooks against the REAL api with webhook URLs pointing at a stub HTTP server, at both Razr sizes.
// Run:  node --test web/e2e/ha.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// Per size: Settings shows the three toggles; "On finish" is switched off in the UI (sent as settings_changed);
// Start posts to the start hook; the first logged set posts the rest-end hook with the next set and its plates
// (bar rest target set to 0 s so the test does not wait a minute); finishing posts nothing (toggled off).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const INIT = () => {
  navigator.vibrate = () => true;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
};
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}
function stub() {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { calls.push({ path: req.url, body: JSON.parse(b || '{}') }); res.end('ok'); });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ calls, port: srv.address().port, close: () => srv.close() })));
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`HA hooks: toggles, start and rest-end posts, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const hook = await stub();
    const base = `http://127.0.0.1:${hook.port}`;
    const rig = await harness.start({ webDir: WEB, env: { EZGYM_HA_WEBHOOK_START: base + '/start', EZGYM_HA_WEBHOOK_END: base + '/end', EZGYM_HA_WEBHOOK_REST: base + '/rest' } });
    const browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: vp, deviceScaleFactor: 1 })).newPage();
    await page.addInitScript(INIT);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const serverEvents = async () => (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events || [];
    try {
      // the bar set's rest target to 0 s so the rest-end post is due at once
      const r = await fetch(rig.apiUrl + 'events', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: [{ id: crypto.randomUUID(), type: 'settings_changed', at: new Date().toISOString(), payload: { changes: { rest_targets: { bar: 0 } } } }] }) });
      assert.equal((await r.json()).results[0].status, 'accepted');
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="openSettings"]').count(), 'gear');
      await click('openSettings');
      await until(async () => (await view()) === 'settings', 'settings');
      const text = await page.locator('#app').innerText();
      assert.match(text, /Home Assistant/i); assert.match(text, /On start/); assert.match(text, /On finish/); assert.match(text, /Rest over/);
      await page.evaluate(() => { const e = document.querySelector('[data-a="toggleHaEnd"]'); if (e) e.scrollIntoView({ block: 'center' }); });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, `${size}-ha-settings.png`) });
      // tap targets of the new toggles
      for (const a of ['toggleHaStart', 'toggleHaEnd', 'toggleHaRest']) {
        const box = await page.locator(`[data-a="${a}"]`).first().boundingBox();
        assert.ok(Math.min(box.width, box.height) >= (vp.height < 700 ? 72 : 48) - 0.5, `${a} tap target ${box.width}x${box.height}`);
        if (vp.height < 700) assert.ok(box.y + box.height <= 409 || (box.x >= 11.5 && box.x + box.width <= 206.5), `${a} outside camera band`);
      }
      await click('toggleHaEnd');
      await until(async () => (await serverEvents()).some((e) => e.type === 'settings_changed' && JSON.stringify(e).includes('"ha_hooks"')), 'ha_hooks synced');
      assert.match(await page.locator('[data-a="toggleHaEnd"]').first().innerText(), /Off/);
      await page.screenshot({ path: path.join(SHOTS, `${size}-ha-settings-off.png`) });
      await click('popScreen');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('start');
      await until(async () => (await screen()) === 'cards', 'cards');
      await until(() => hook.calls.some((c) => c.path === '/start'), 'start hook');
      const start = hook.calls.find((c) => c.path === '/start').body;
      assert.equal(start.event, 'session_started'); assert.equal(start.session_key, 'A');
      await click('openCard');
      await until(async () => (await screen()) === 'ring', 'ring');
      await page.waitForTimeout(450); await click('complete');
      await until(() => hook.calls.some((c) => c.path === '/rest'), 'rest hook', 20000);
      const rest = hook.calls.find((c) => c.path === '/rest').body;
      assert.equal(rest.event, 'rest_end'); assert.equal(rest.logged_slot, 'squat:bar:1');
      assert.equal(rest.next.slot, 'squat:warmup:1'); assert.ok(Array.isArray(rest.next.plates_per_side) && rest.next.plates_per_side.length);
      assert.match(rest.message, /lb x 5.*per side/);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await rig.stop(); hook.close(); }
  });
}
