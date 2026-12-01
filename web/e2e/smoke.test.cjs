// End-to-end smoke test: the real shell in Chromium against the REAL api (uvicorn, temp DB).
// Run:  node --test web/e2e/smoke.test.cjs        (SHOTS=/some/dir to also save screenshots)
// Proves: offline launch from cache, logging offline then syncing on reconnect, killing the tab mid-set
// and coming back to the same set and rest timer, login-redirect handling, back trap, wake lock re-acquire,
// rest buzz, and that a new version waits until the workout has ended.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS;
let tmpWeb, rig, browser, ctx, page;

const INIT = () => {
  window.__vib = []; window.__wl = [];
  navigator.vibrate = (p) => { window.__vib.push(p); return true; };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); window.__wl.push('req'); s.release = async () => { window.__wl.push('rel'); s.dispatchEvent(new Event('release')); }; return s; } } });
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
const kvPut = (p, key, val) => idb(p, (db, a) => new Promise((r) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(a.val, a.key); tx.oncomplete = () => r(); }), { key, val });
const pendingCount = async (p) => (await outboxRows(p)).filter((e) => e.status === 'pending').length;
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}
async function open(p) { await p.goto(rig.url); await p.waitForFunction(() => document.documentElement.dataset.ready === '1'); }
const root = (p) => p.locator('#app');
const view = (p) => p.evaluate(() => document.getElementById('app').dataset.view);
const version = (p) => p.evaluate(() => document.documentElement.dataset.version);
const serverEvents = async () => (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events || [];
const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
async function newPage(opts) { const p = await ctx.newPage(); await p.addInitScript(INIT); if (opts) await p.setViewportSize(opts); return p; }
/** The sync state as words wherever the screen says it: the pill, or (a rest chip owns the pill's slot while a rest runs) the open header line / the cover's count badge. */
const syncText = (p) => p.evaluate(() => { const e = document.querySelector('.sync-pill'); if (e) return e.innerText; const d = document.querySelector('[data-sync-dot]'); if (d) return d.getAttribute('aria-label'); const m = document.querySelector('.wk-head .mid'); return m ? m.innerText : ''; });
const click = (p, a) => p.locator(`[data-a="${a}"]`).first().click();

before(async () => {
  tmpWeb = fs.mkdtempSync(path.join(os.tmpdir(), 'ezgym-web-'));
  fs.cpSync(WEB, tmpWeb, { recursive: true, filter: (s) => !/node_modules|\/e2e\//.test(s) });
  rig = await harness.start({ webDir: tmpWeb });
  browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 411, height: 964 }, deviceScaleFactor: 1 });
  page = await newPage();
});
after(async () => { await browser.close(); await rig.stop(); fs.rmSync(tmpWeb, { recursive: true, force: true }); });

test('first launch online: the shell is cached, the service worker controls the page, /state is stored locally', async () => {
  await open(page);
  await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker control');
  await until(() => kvGet(page, 'state'), 'cached state');
  await until(() => page.locator('[data-a="start"]').count(), 'Start button');
  assert.match(await root(page).innerText(), /Session A/);
  const caches = await page.evaluate(async () => (await window.caches.keys()));
  assert.ok(caches.some((c) => c.startsWith('ezgym-shell-')), String(caches));
  await shot(page, '01-today');
});

test('offline launch: the app starts from the cache and still offers the session', async () => {
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await until(() => page.locator('[data-a="start"]').count(), 'Start button offline');
  assert.equal(await view(page), 'today');
});

let nextLabel;
const centreText = (pg) => pg.evaluate(() => document.querySelector('[data-weight]').closest('[data-weight]').parentElement.innerText.replace(/\s+/g, ' ').trim());
test('logging offline, then killing the tab mid-set: same set, same draft, same rest timer', async () => {
  await click(page, 'start');
  await until(async () => (await view(page)) === 'workout', 'workout view');
  await click(page, 'openCard');
  await until(() => page.locator('[data-a="complete"]').count(), 'ring screen');
  for (let i = 0; i < 3; i++) { await click(page, 'complete'); await page.waitForTimeout(450); }
  await until(async () => (await outboxRows(page)).length === 4, '4 queued events');
  assert.match(await syncText(page), /4 not synced/i);
  await click(page, 'reps'); // no-op area click: nothing happens outside the buttons
  await page.locator('[data-a="reps"] .ez-step__btn').nth(1).click();   // draft reps +1 (not logged)
  await page.waitForTimeout(1200);
  const before = await root(page).innerText();
  assert.equal(await page.locator('[data-rest-chip]').count(), 1, 'the rest chip is up: ' + before);
  nextLabel = await centreText(page);   // the ring shows the NEXT set exactly as the set screen does
  assert.match(nextLabel, /\d/, 'the ring shows the next set: ' + nextLabel);
  const restBefore = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText();
  await page.close();                                     // the tab is killed
  page = await newPage();
  await open(page);
  assert.equal(await view(page), 'workout');
  assert.equal(await centreText(page), nextLabel, 'same set after the tab was killed');
  const restAfter = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText();
  const sec = (t) => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };
  assert.ok(sec(restAfter) >= sec(restBefore) && sec(restAfter) - sec(restBefore) < 20, `rest timer continued: ${restBefore} -> ${restAfter}`);
  assert.equal(await pendingCount(page), 4);
});

test('reconnect: the outbox drains in order and the server has every event once', async () => {
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => (await pendingCount(page)) === 0, 'outbox drained');
  const ev = await serverEvents();
  assert.deepEqual(ev.map((e) => e.type), ['session_started', 'set_logged', 'set_logged', 'set_logged']);
  assert.equal(await page.locator('.sync-pill').count(), 0);
});

test('login redirect: queue kept, "Sign in to sync" shown, sign-in round trip then drains', async () => {
  rig.flags.auth = false;                                  // the forward-auth session expired
  await page.waitForTimeout(450); await click(page, 'complete');
  await until(async () => (await outboxRows(page)).length === 1, 'event queued');
  await until(async () => /Sign in to sync/i.test(await syncText(page)), 'Sign in to sync');
  assert.equal((await outboxRows(page)).length, 1);
  assert.equal((await serverEvents).length === undefined, false);
  await shot(page, '03-sign-in');
  await click(page, 'cards'); await until(() => page.locator('.sync-pill').count(), 'the pill on the cards screen (the ring has the rest chip in its slot)');
  await page.locator('.sync-pill').click();                // full-page navigation: the SSO flow runs
  await page.waitForURL('**/__login');
  assert.ok(rig.flags.loginHits >= 1);
  rig.flags.auth = true;                                   // logged in at the identity provider
  await page.goto(rig.url + '?signin=back');
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  assert.equal(await view(page), 'workout');               // the workout is exactly where it was
  await until(async () => (await pendingCount(page)) === 0, 'queue drained after sign-in');
  assert.equal((await serverEvents()).filter((e) => e.type === 'set_logged').length, 4);
  await click(page, 'openCard');                           // back on the ring (the pill was tapped from the cards screen)
  await until(() => page.locator('[data-a="complete"]').count(), 'ring again');
});

test('a login page served with 200 (HTML) also counts as not synced', async () => {
  const p = page;
  await p.route('**/api/v2/events', (r) => r.request().method() === 'POST' ? r.fulfill({ status: 200, contentType: 'text/html', body: '<html>login</html>' }) : r.continue());
  await p.waitForTimeout(450); await click(p, 'complete');
  await until(async () => /Sign in to sync/i.test(await syncText(p).catch(() => '')), 'Sign in to sync (html)');
  assert.equal(await pendingCount(p), 1);
  await p.unroute('**/api/v2/events');
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => (await pendingCount(p)) === 0, 'drained after the wall is gone');
});

test('wake lock is re-acquired on every return to visible; rest buzz fires at the target and at target + offset', async () => {
  const wl = () => page.evaluate(() => window.__wl.filter((x) => x === 'req').length);
  const n0 = await wl();
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await until(async () => (await wl()) === n0 + 1, 'wake lock re-requested');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await until(async () => (await wl()) === n0 + 2, 'wake lock re-requested again');
  // buzz: pretend the rest is 2 s from its target, restore, and watch for the vibration
  const w = await kvGet(page, 'workout');
  assert.ok(w.rest, 'a rest is running after the last set');
  w.rest.startedAt = Date.now() - (w.rest.target - 2) * 1000; w.rest.buzzes = 0; w.rest.pausedAt = null; w.rest.pausedMs = 0;
  await kvPut(page, 'workout', w);
  await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await until(() => page.evaluate(() => window.__vib.length === 1), 'first buzz at the target');
  const w2 = await kvGet(page, 'workout'); assert.equal(w2.rest.buzzes, 1);
  w2.rest.startedAt = Date.now() - (w2.rest.target + 180 - 2) * 1000; await kvPut(page, 'workout', w2);
  await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await until(() => page.evaluate(() => window.__vib.length === 1), 'second buzz (fresh page counts again)');
  assert.equal((await kvGet(page, 'workout')).rest.buzzes, 2);
});

test('android back never closes silently: dialogs first, then Today asks before closing', async () => {
  const back = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(250); };
  await page.close(); page = await newPage(); await open(page);     // a fresh tab: history is [blank, app, trap], like a PWA launch
  assert.equal(await view(page), 'workout');
  await back();                                            // on the ring: asks before going back to the cards
  assert.match(await root(page).innerText(), /Back to the cards\?/);
  await back();                                            // closes the dialog
  assert.equal(await page.locator('.ez-dialog').count(), 0);
  assert.equal(await view(page), 'workout');
  await back();
  await page.locator('[data-ok="leaveRing"]').click();
  await until(() => page.evaluate(() => document.getElementById('app').dataset.screen === 'cards'), 'cards');
  await back();                                            // on the cards: asks before leaving the workout
  assert.match(await root(page).innerText(), /Leave the workout\?/);
  await back();
  assert.equal(await page.locator('.ez-dialog').count(), 0);
  await back();
  await page.locator('[data-ok="goHome"]').click();
  await until(async () => (await view(page)) === 'today', 'Today after leaving the workout');
  assert.match(await root(page).innerText(), /Resume workout/);
  await back();
  assert.match(await root(page).innerText(), /Close ezgym\?/);
  await back();
  assert.equal(await page.locator('.ez-dialog').count(), 0);
  assert.equal(page.url().startsWith(rig.url), true);
  await back();
  await page.locator('[data-ok="exitApp"]').click();      // only now may it leave
  await until(() => !page.url().startsWith(rig.url), 'left the app after the confirm');
  page = await newPage(); await open(page);
  assert.equal(await view(page), 'today');                 // the workout is still in progress
  if (!(await page.locator('[data-a="resumeWorkout"]').count())) assert.fail('no Resume: ' + await root(page).innerText() + ' | ' + JSON.stringify(await kvGet(page, 'workoutActive')));
  await click(page, 'resumeWorkout');
  await until(async () => (await view(page)) === 'workout', 'resumed');
  await click(page, 'openCard');                           // the ring again, for the tests that follow
  await until(() => page.locator('[data-a="complete"]').count(), 'ring after resume');
});

test('update waits: a new version installs mid-workout but is not applied, not even after killing the tab', async () => {
  const v1 = await version(page);
  fs.appendFileSync(path.join(tmpWeb, 'src/app.css'), '\n/* v2 */\n');
  await (await import('../tools/stamp.mjs')).stamp(tmpWeb);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await until(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting)), 'new worker waiting');
  // back from the background: the gate says wait
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting)), true, 'still waiting');
  assert.equal(await version(page), v1);
  assert.equal(await view(page), 'workout');
  await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  assert.equal(await version(page), v1, 'a reload mid-workout keeps the old version');
  assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting)), true);
  // kill the tab: the waiting worker takes over, but the workout keeps being served its own version
  await page.close();
  await new Promise((r) => setTimeout(r, 1500));
  page = await newPage(); await open(page);
  assert.equal(await version(page), v1, 'workout still runs on the version it started on');
  assert.equal(await view(page), 'workout');
});

test('after End the next launch gets the new version; a waiting version at a launch with no workout is applied', async () => {
  const v1 = await version(page);
  await click(page, 'cards');
  await click(page, 'endAsk');
  await page.locator('[data-ok="end"]').click();
  await until(async () => (await view(page)) === 'complete', 'complete screen');
  await shot(page, '04-complete');
  assert.match(await root(page).innerText(), /Workout complete/);
  assert.equal(await version(page), v1, 'End does not reload the page');
  await click(page, 'finishDone');
  await until(async () => (await view(page)) === 'today', 'today');
  await until(async () => (await pendingCount(page)) === 0, 'all synced');
  const types = (await serverEvents()).map((e) => e.type);
  assert.equal(types.at(-1), 'session_ended');
  await page.close(); await new Promise((r) => setTimeout(r, 800));
  page = await newPage(); await open(page);
  const v2 = await version(page);
  assert.notEqual(v2, v1, 'next launch after End runs the new version');
  // the next session was derived by the server and arrived with the refresh
  await until(async () => /Session B/.test(await root(page).innerText()), 'Session B offered');
  // a second update, found while idle on Today: applied by the next launch/foreground, with an automatic reload
  fs.appendFileSync(path.join(tmpWeb, 'src/app.css'), '\n/* v3 */\n');
  await (await import('../tools/stamp.mjs')).stamp(tmpWeb);
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await until(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting)), 'v3 waiting');
  assert.equal(await version(page), v2, 'not applied while idle on Today');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // coming back to the foreground
  await until(async () => (await version(page)) !== v2, 'v3 applied at the foreground return, no workout in progress', 20000);
  await until(() => page.locator('[data-a="start"]').count(), 'Start after reload');
});

test('cover screen 480x565: workout controls sit in the camera-band zone and work', async () => {
  const p = await newPage({ width: 480, height: 565 });
  await open(p);
  await until(() => p.locator('[data-a="start"]').count(), 'Start (cover)');
  await shot(p, '05-today-cover');
  await click(p, 'start');
  await until(async () => (await view(p)) === 'workout', 'workout cover');
  await click(p, 'openCard');
  await until(() => p.locator('.band [data-a="complete"]').count(), 'ring cover');
  const box = await p.locator('.band [data-a="complete"]').boundingBox();
  assert.ok(box.x >= 12 && box.x + box.width <= 206 + 1 && box.y >= 409, `Done button inside the band zone: ${JSON.stringify(box)}`);
  const n0 = (await serverEvents()).length;
  await p.waitForTimeout(450); await click(p, 'complete');
  await until(async () => (await serverEvents()).length >= n0 + 1, 'the set reached the server from the cover screen').catch(async (e) => { throw new Error(e.message + ' | outbox ' + JSON.stringify((await outboxRows(p)).map((r) => [r.event.type, r.status, r.lastCode, r.lastMessage])) + ' n0=' + n0 + ' now=' + (await serverEvents()).length); });
  await click(p, 'cards');
  await click(p, 'endAsk');
  await p.locator('[data-ok="end"]').click();
  await until(async () => (await view(p)) === 'complete', 'complete (cover)');
  await click(p, 'finishDone');
  await until(async () => (await view(p)) === 'today', 'today (cover)');
  await p.close();
});

test('settings screen shows sync state and version', async () => {
  const p = await newPage();
  await open(p);
  await until(() => p.locator('[data-a="openSettings"]').count(), 'gear');
  await click(p, 'openSettings');
  await until(async () => (await view(p)) === 'settings', 'settings');
  assert.match(await root(p).innerText(), /Version 1\.0\.0\+/);
  await shot(p, '07-settings');
  await p.close();
});
