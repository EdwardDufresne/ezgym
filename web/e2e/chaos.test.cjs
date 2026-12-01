// Chaos / property test of the WHOLE stack: the real UI in Chromium (persistent profile, so a kill keeps IndexedDB) -> a fault-injecting
// route in front of POST /api/v2/events -> the real API (uvicorn, temp SQLite DB).
//
// Each seed is one random "bad day": taps (complete, back, dots, steppers, skip, + Set, delete AUX, swap, undo, pause/resume, cards, swipes,
// end early, Done, review), double taps, offline toggles, reloads, page and browser kills mid-action, slow / failed / dropped-response /
// duplicated / login-redirected POSTs, and clock skew. Then the network heals and the invariants are checked:
//   1  the outbox drains and nothing is parked as rejected
//   2  every event the phone ever queued or sent is in the server's log (no loss), the log only grows, export == GET /events
//   3  the server's projection equals the phone's own view of each session it started (every set: status / reps / weight; AUX; swaps; ended)
//   4  no slot got a second set_logged without a skip in between (a double tap or a replay logging twice)
//   5  GET /history (and /history/<id>) agree with GET /export
//   6  rebuilding the projection from the log reproduces the cached tables, and no event of ours was "ignored" by the projection
//   7  no uncaught page errors
//
// Run:  node --test web/e2e/chaos.test.cjs
//   CHAOS_N=150        number of seeds            CHAOS_SEED=1         first seed (seeds are SEED .. SEED+N-1)
//   CHAOS_SEEDS=3,9    exactly these seeds        CHAOS_WORKERS=4      parallel browsers + APIs
//   CHAOS_REPLAY=f.json  replay {seed,size,ops} from a failure report (what the shrinker prints)
//   CHAOS_SHRINK=0     skip shrinking failing seeds (default: shrink up to 3, at most CHAOS_SHRINK_RUNS=40 replays each)
//   CHAOS_OUT=dir      where the report json goes (default os.tmpdir)
// A seed fixes WHAT the day does, not the exact timing: a failure replays from its recorded op list (the report), which is usually but not
// always enough, so the report says how many of 3 replays failed again.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = process.env.CHAOS_WEB || path.join(__dirname, '..');   // CHAOS_WEB: a mutated copy of web/ (to prove the test catches breakage)
const N = +process.env.CHAOS_N || 150;
const BASE = +process.env.CHAOS_SEED || 1;
const WORKERS = +process.env.CHAOS_WORKERS || 4;
const SEEDS = process.env.CHAOS_SEEDS ? process.env.CHAOS_SEEDS.split(',').map(Number) : Array.from({ length: N }, (_, i) => BASE + i);
const SHRINK = process.env.CHAOS_SHRINK !== '0';
const SHRINK_RUNS = +process.env.CHAOS_SHRINK_RUNS || 40;
const OUT = process.env.CHAOS_OUT || os.tmpdir();
const SIZES = { open: { width: 411, height: 964 }, cover: { width: 480, height: 565 } };

/* ------------------------------------------------------------------ small utils */
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pickOf = (rng, arr) => arr[Math.floor(rng() * arr.length)];
function weighted(rng, list) { const tot = list.reduce((a, [w]) => a + w, 0); let x = rng() * tot; for (const [w, v] of list) { if ((x -= w) < 0) return v; } return list[list.length - 1][1]; }
async function until(fn, ms, step = 100) { const t0 = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch { /* retry */ } if (Date.now() - t0 > ms) return null; await sleep(step); } }
const near = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-6);

const INIT = () => {
  window.__vib = [];
  navigator.vibrate = () => true;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
  // the phone clock can be wrong: the skew lives in localStorage, so it survives reloads and kills, like a bad clock would
  const D = Date;
  const off = () => { try { return +localStorage.getItem('__skew') || 0; } catch { return 0; } };
  class SkewDate extends D { constructor(...a) { if (a.length === 0) super(D.now() + off()); else super(...a); } static now() { return D.now() + off(); } }
  window.Date = SkewDate;
};

const NET_MODES = ['ok', 'ok', 'delay', 'e500', 'e502html', 'dropAfter', 'dropAfter', 'dropBefore', 'dup', 'garbage', 'login302', 'loginHtml', 'slowDrop'];
const SKEWS = [0, 0, 3600e3, -3600e3, 86400e3, -86400e3, 5 * 60e3, -5 * 60e3, -30e3];

/* ------------------------------------------------------------------ one seed */
async function runSeed(seed, opts = {}) {
  const rng = mulberry32(seed * 7919 + 13), netRng = mulberry32(seed * 104729 + 7);
  const size = opts.size || (rng() < 0.5 ? 'open' : 'cover');
  const vp = SIZES[size];
  const rig = await harness.start({ webDir: WEB });
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ezgym-chaos-'));
  const S = {
    seed, size, offline: false, net: { mode: 'ok' }, ctx: null, page: null, trace: [], sent: new Set(), seen: new Set(), rejectedIds: new Set(), results: [],
    snaps: new Map(), pageErrors: [], maxEvents: 0, violations: [], clickFails: 0, notes: [],
  };
  const V = (code, msg) => S.violations.push({ code, msg });
  const prof = { complete: 22 + rng() * 55, env: 0.5 + rng() * 1.6, pace: 40 + rng() * 120 };

  /* ---- browser ---- */
  async function launch() {
    const ctx = await chromium.launchPersistentContext(userDir, { viewport: vp, deviceScaleFactor: 1 });
    await ctx.addInitScript(INIT);
    await ctx.route((u) => u.pathname === '/api/v2/events', async (route) => {
      const req = route.request();
      if (req.method() !== 'POST') return route.continue().catch(() => {});
      try {
        let ids = [];
        try { ids = JSON.parse(req.postData() || '{}').events.map((e) => e.id); } catch { /* not ours */ }
        ids.forEach((i) => S.sent.add(i));
        const mode = S.net.mode, login = `http://localhost:${new URL(rig.url).port}/__login`;
        const note = (r) => r.json().then((j) => { for (const x of (j.results || [])) { S.results.push({ id: x.id, status: x.status, code: x.code }); if (x.status === 'rejected') S.rejectedIds.add(x.id); } }).catch(() => {});
        if (mode === 'e500') return await route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"boom"}' });
        if (mode === 'e502html') return await route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' });
        if (mode === 'dropBefore') return await route.abort('failed');
        if (mode === 'login302') return await route.fulfill({ status: 302, headers: { location: login }, body: '' });
        if (mode === 'loginHtml') return await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><title>login</title>PocketID' });
        if (mode === 'delay') await sleep(300 + netRng() * 1500);
        const r = await route.fetch();           // the server really sees it
        await note(r);
        if (mode === 'dropAfter') return await route.abort('failed');                       // accepted, answer lost: the phone replays
        if (mode === 'slowDrop') { await sleep(1500); return await route.abort('failed'); }
        if (mode === 'garbage') return await route.fulfill({ status: 200, contentType: 'application/json', body: '{"results":[{"id":' });
        if (mode === 'dup') { await route.fetch().catch(() => {}); }                         // the very same batch twice
        return await route.fulfill({ response: r });
      } catch { /* the page or context went away mid-request */ }
    });
    const page = ctx.pages()[0] || await ctx.newPage();
    hook(page);
    S.ctx = ctx; S.page = page;
    if (S.offline) await ctx.setOffline(true).catch(() => {});
  }
  function hook(page) { page.on('pageerror', (e) => S.pageErrors.push(String(e.message || e).slice(0, 200))); }
  async function boot(softMs = 6000) {
    try { await S.page.goto(rig.url, { timeout: 8000 }); } catch { /* offline with no shell yet */ }
    return until(() => S.page.evaluate(() => document.documentElement.dataset.ready === '1'), softMs, 80);
  }

  /* ---- reading the phone ---- */
  const readStore = () => S.page.evaluate(() => new Promise((resolve) => {
    if (document.documentElement.dataset.ready !== '1') return resolve(null);
    const open = indexedDB.open('ezgym');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(['kv', 'outbox']); const a = tx.objectStore('kv').get('workout'); const b = tx.objectStore('outbox').getAll();
        tx.oncomplete = () => { db.close(); resolve({ w: a.result || null, ob: b.result || [] }); };
        tx.onerror = () => { db.close(); resolve(null); };
      } catch { db.close(); resolve(null); }
    };
  })).catch(() => null);
  async function look() {
    const st = await readStore();
    if (!st) return null;
    if (st.w) S.snaps.set(st.w.sessionId, st.w);
    for (const r of st.ob) S.seen.add(r.id || (r.event && r.event.id));
    return st;
  }
  const info = () => S.page.evaluate(() => {
    const app = document.getElementById('app'); if (!app) return null;
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const acts = {};
    for (const e of document.querySelectorAll('[data-a]')) if (vis(e)) acts[e.dataset.a] = (acts[e.dataset.a] || 0) + 1;
    return { view: app.dataset.view, screen: app.dataset.screen, acts, dialog: !!document.querySelector('.ez-dialog'), sheet: !!document.querySelector('.ez-sheet'),
      undo: !!document.querySelector('.ez-toast__act'), dots: document.querySelectorAll('.ez-ring-set').length, picks: document.querySelectorAll('[data-a="pickSwap"],[data-a="pickAdd"]').length,
      ready: document.documentElement.dataset.ready === '1' };
  }).catch(() => null);

  /* ---- ops ---- */
  const clickA = async (a, nth = 0) => {
    const loc = S.page.locator(`[data-a="${a}"]`); const n = await loc.count().catch(() => 0);
    if (!n) return false;
    try { await loc.nth(Math.min(nth, n - 1)).click({ timeout: 900 }); return true; } catch { S.clickFails++; return false; }
  };
  const quickClick = (a, times) => S.page.evaluate(({ a, times }) => { const el = document.querySelector(`[data-a="${a}"]`); if (!el) return false; for (let i = 0; i < times; i++) el.click(); return true; }, { a, times }).catch(() => false);
  async function killPage() { const old = S.page; S.page = await S.ctx.newPage(); hook(S.page); await old.close({ runBeforeUnload: false }).catch(() => {}); await boot(); }
  async function killBrowser() { await S.ctx.close().catch(() => {}); await launch(); await boot(); }
  async function exec(op) {
    switch (op.k) {
      case 'click': {
        if (op.a === 'finishDone' || op.a === 'dlgOk') await look();     // the last look at a session that is about to be closed
        const ok = await clickA(op.a, op.nth || 0);
        if (ok && op.a === 'complete') await sleep(op.settle ? 430 : 30);
        return;
      }
      case 'dbl': await quickClick(op.a, 2); if (op.gap) { await sleep(op.gap); await quickClick(op.a, 1); } return;
      case 'step': { const b = S.page.locator(`[data-a="${op.f}"] .ez-step__btn`); if (await b.count().catch(() => 0) >= 2) for (let i = 0; i < op.n; i++) await b.nth(op.d < 0 ? 0 : 1).click({ timeout: 800 }).catch(() => { S.clickFails++; }); return; }
      case 'dot': await S.page.locator(`.ez-ring-set[data-i="${op.i}"]`).first().click({ timeout: 800 }).catch(() => { S.clickFails++; }); return;
      case 'swipe': { const y = vp.height < 700 ? 200 : 360, p = S.page; await p.mouse.move(op.x0, y); await p.mouse.down(); await p.mouse.move((op.x0 + op.x1) / 2, y, { steps: 3 }); await p.mouse.move(op.x1, y, { steps: 3 }); await p.mouse.up().catch(() => {}); return; }
      case 'pick': { const loc = S.page.locator('[data-a="pickSwap"],[data-a="pickAdd"]'); const n = await loc.count().catch(() => 0); if (n) await loc.nth(op.i % n).click({ timeout: 900 }).catch(() => { S.clickFails++; }); return; }
      case 'dlg': { const ok = op.ok ? '[data-a="dlgOk"]' : '[data-a="closeDialog"]'; if (op.ok) await look(); await S.page.locator(ok).first().click({ timeout: 900 }).catch(() => { S.clickFails++; }); return; }
      case 'undo': await S.page.locator('.ez-toast__act').first().click({ timeout: 800 }).catch(() => {}); return;
      case 'tab': await S.page.locator(`[data-a="tab"][data-tab="${op.tab}"]`).first().click({ timeout: 800 }).catch(() => {}); return;
      case 'note': await S.page.locator('#note').fill(op.text, { timeout: 800 }).catch(() => {}); return;
      case 'offline': S.offline = op.v; await S.ctx.setOffline(op.v).catch(() => {}); if (!op.v) await S.page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {}); return;
      case 'net': S.net.mode = op.mode; return;
      case 'reload': await S.page.reload({ timeout: 8000 }).catch(() => {}); await until(() => S.page.evaluate(() => document.documentElement.dataset.ready === '1'), 5000, 80); return;
      case 'killPage': await killPage(); return;
      case 'killBrowser': await killBrowser(); return;
      case 'mid': {      // a tap and a kill with the write still in flight
        await quickClick(op.a, 1); if (op.delay) await sleep(op.delay);
        if (op.how === 'reload') await S.page.reload({ timeout: 8000, waitUntil: 'commit' }).catch(() => {}); else if (op.how === 'killPage') await killPage(); else await killBrowser();
        await until(() => S.page.evaluate(() => document.documentElement.dataset.ready === '1'), 5000, 80); return;
      }
      case 'skew': await S.page.evaluate((ms) => { try { localStorage.setItem('__skew', String(ms)); } catch { /* none */ } }, op.ms).catch(() => {}); return;
      case 'evt': await S.page.evaluate((n) => { if (n === 'online') window.dispatchEvent(new Event('online')); else document.dispatchEvent(new Event('visibilitychange')); }, op.name).catch(() => {}); return;
      case 'wait': await sleep(op.ms); return;
      default: throw new Error('unknown op ' + JSON.stringify(op));
    }
  }

  /* ---- generating ops from what is on screen ---- */
  function genOp(inf) {
    const A = inf.acts, has = (a) => !!A[a], L = [], add = (w, op) => L.push([w, op]), E = prof.env;
    if (inf.dialog) { add(40, { k: 'dlg', ok: true }); add(60, { k: 'dlg', ok: false }); }
    else if (inf.sheet) { add(55, { k: 'pick', i: Math.floor(rng() * 8) }); add(20, { k: 'click', a: 'closeSheet' }); add(10, { k: 'click', a: 'pickMore' }); add(10, { k: 'click', a: 'pickTab', nth: Math.floor(rng() * 4) }); }
    else if (inf.view === 'today') {
      add(70, { k: 'click', a: 'start' }); add(40, { k: 'click', a: 'resumeWorkout' }); add(6, { k: 'tab', tab: pickOf(rng, ['today', 'history', 'program']) });
      if (has('reviewYes')) { add(8, { k: 'click', a: 'reviewYes' }); add(5, { k: 'click', a: 'reviewNo' }); }
      add(4, { k: 'click', a: 'syncNow' }); add(3, { k: 'click', a: 'retryRejected' });
    } else if (inf.view === 'complete') {
      add(14, { k: 'click', a: 'finishDone' }); add(5, { k: 'note', text: pickOf(rng, ['felt strong', 'knee clicked', 'x'.repeat(30)]) }); add(4, { k: 'click', a: 'syncNow' });
    } else if (inf.screen === 'cards') {
      add(45, { k: 'click', a: 'openCard' }); add(10, { k: 'click', a: 'next' }); add(8, { k: 'click', a: 'prev' }); add(7, { k: 'swipe', x0: 330, x1: 120 }); add(5, { k: 'swipe', x0: 120, x1: 330 });
      add(2.2, { k: 'click', a: 'endAsk' }); add(3, { k: 'click', a: 'resumeWorkout' });
    } else if (inf.screen === 'ring') {
      const c = prof.complete;
      add(c, { k: 'click', a: 'complete', settle: rng() < 0.7 }); add(c * 0.12, { k: 'dbl', a: 'complete', gap: rng() < 0.5 ? 0 : 120 });
      add(9, { k: 'step', f: 'reps', d: rng() < 0.5 ? -1 : 1, n: 1 + Math.floor(rng() * 3) }); add(8, { k: 'step', f: 'weight', d: rng() < 0.5 ? -1 : 1, n: 1 + Math.floor(rng() * 2) });
      add(4, { k: 'click', a: 'cancelEdit' }); if (inf.dots) add(6, { k: 'dot', i: Math.floor(rng() * inf.dots) });
      add(5, { k: 'click', a: 'skip' }); add(2.5, { k: 'click', a: 'skipWarmups' }); add(6, { k: 'click', a: 'addSet' }); add(3.5, { k: 'click', a: 'deleteAux' });
      add(3, { k: 'click', a: 'pause' }); add(3, { k: 'click', a: 'resume' }); add(3.5, { k: 'click', a: 'cards' }); add(2, { k: 'click', a: 'prev' }); add(2, { k: 'click', a: 'next' });
      add(3, { k: 'swipe', x0: 330, x1: 120 }); add(3, { k: 'swipe', x0: 120, x1: 330 }); add(4, { k: 'click', a: 'openSwap' }); add(inf.undo ? 8 : 1, { k: 'undo' }); add(1.6, { k: 'click', a: 'endAsk' });
      if (rng() < 0.3) add(6, { k: 'mid', a: 'complete', how: pickOf(rng, ['reload', 'killPage', 'killPage', 'killBrowser']), delay: pickOf(rng, [0, 0, 5, 20, 60]) });
    }
    add(3 * E, { k: 'offline', v: !S.offline }); add(6 * E, { k: 'net', mode: pickOf(rng, NET_MODES) }); add(2 * E, { k: 'reload' }); add(1.8 * E, { k: 'killPage' }); add(0.5 * E, { k: 'killBrowser' });
    add(2 * E, { k: 'skew', ms: pickOf(rng, SKEWS) }); add(2 * E, { k: 'evt', name: pickOf(rng, ['online', 'visibility']) }); add(3, { k: 'wait', ms: pickOf(rng, [100, 400, 900]) });
    return weighted(rng, L);
  }
  /** The wrap-up: heal nothing, but drive the session to its end and Done (what a real workout does at the end). */
  function finishOp(inf) {
    if (inf.dialog) return { k: 'dlg', ok: true };
    if (inf.sheet) return { k: 'click', a: 'closeSheet' };
    if (inf.view === 'complete') return { k: 'click', a: 'finishDone' };
    if (inf.view === 'today') return null;
    if (inf.screen === 'ring') return { k: 'click', a: 'cards' };
    if (inf.acts.endAsk) return { k: 'click', a: 'endAsk' };
    return { k: 'click', a: 'resumeWorkout' };
  }

  /* ---- run ---- */
  try {
    await launch();
    if (!await boot(10000)) V('boot', 'the app never became ready');
    await until(() => S.page.evaluate(() => !!navigator.serviceWorker.controller), 6000, 100);
    await until(async () => { const st = await readStore(); return st && true; }, 3000);
    await sleep(300);
    const play = async (op) => { S.trace.push(op); try { await exec(op); } catch (e) { S.notes.push(`${op.k}: ${String(e.message).split('\n')[0]}`); } await look(); };

    if (opts.ops) {
      for (const op of opts.ops) { await play(op); await sleep(40); }
    } else {
      const budget = 30 + Math.floor(rng() * 90);
      for (let i = 0; i < budget; i++) {
        const inf = await info();
        if (!inf || !inf.ready) { await play({ k: 'reload' }); continue; }
        await play(genOp(inf));
        await sleep(prof.pace * 0.5);
        if (i % 6 === 0) { const st = await fetch(rig.apiUrl + 'state').then((r) => r.json()).catch(() => null); if (st) { if (st.server.events < S.maxEvents) V('log-shrank', `events ${S.maxEvents} -> ${st.server.events}`); S.maxEvents = Math.max(S.maxEvents, st.server.events); } }
      }
      if (rng() < 0.7) for (let i = 0; i < 30; i++) { const inf = await info(); if (!inf || !inf.ready) break; const op = finishOp(inf); if (!op) break; await play(op); await sleep(120); }
    }

    /* ---- heal and settle ---- */
    S.net.mode = 'ok'; S.offline = false; await S.ctx.setOffline(false).catch(() => {});
    // An added accessory is held for its Undo strip and only sent on the next real action or on the next app load (main.js
    // "dismiss" at boot). A run that stops right after an add is a phone in the pocket: bring the app back, as the lifter would.
    const held = await readStore();
    if (held && held.w && held.w.pendingAdd) { await S.page.reload({ timeout: 8000 }).catch(() => {}); await until(() => S.page.evaluate(() => document.documentElement.dataset.ready === '1'), 5000, 80); }
    let drained = false;
    for (let i = 0; i < 70 && !drained; i++) {
      await S.page.evaluate(() => { window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); }).catch(() => {});
      const st = await look();
      if (st && st.ob.length === 0) { drained = true; break; }
      if (st && st.ob.length && st.ob.every((r) => r.status !== 'pending')) break;       // only parked rows left
      if (i % 12 === 11 || !st) { await S.page.reload({ timeout: 8000 }).catch(() => {}); await until(() => S.page.evaluate(() => document.documentElement.dataset.ready === '1'), 5000, 80); }
      await sleep(500);
    }
    await sleep(400);
    const fin = await look();
    if (!fin) V('outbox', 'could not read the phone store after settling');
    else {
      if (fin.ob.length) V('outbox', `outbox not empty after healing: ${fin.ob.length} rows [${fin.ob.slice(0, 4).map((r) => `${r.event.type}/${r.status}/${r.lastCode}`).join(', ')}]`);
      for (const r of fin.ob) if (r.status !== 'pending') V('rejected', `${r.event.type} parked as ${r.status} (${r.lastCode}: ${r.lastMessage})`);
    }
    for (const r of S.results) if (r.status === 'rejected') V('rejected', `server rejected an event: ${r.code}`);
    for (const e of S.pageErrors) V('pageerror', e);

    await checkServer(S, rig, V);
  } catch (e) {
    V('harness', String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
  } finally {
    await S.ctx && S.ctx.close().catch(() => {});
    await rig.stop().catch(() => {});
    fs.rmSync(userDir, { recursive: true, force: true });
  }
  const stat = { sent: S.sent.size, sessions: S.snaps.size, logged: [...S.snaps.values()].reduce((a, w) => a + w.cards.reduce((b, c) => b + Object.values(c.log).filter((l) => l.status !== 'skipped').length, 0), 0), ended: [...S.snaps.values()].filter((w) => w.ended).length, replays: S.results.filter((r) => r.status === 'duplicate').length, clickFails: S.clickFails, pageErrors: S.pageErrors.length };
  return { seed, size, ops: S.trace, violations: S.violations, notes: S.notes.slice(0, 5), stat };
}

/* ------------------------------------------------------------------ the invariants on the server side */
async function checkServer(S, rig, V) {
  const get = async (p) => { const r = await fetch(rig.apiUrl + p); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
  const exp = await get('export'), hist = (await get('history?include_deleted=true&limit=1000')).sessions, evs = (await get('events?limit=1000')).events;
  const events = exp.events, ids = new Set(events.map((e) => e.id));
  const P = exp.projection;

  // 2: nothing lost, the log is the log
  for (const id of new Set([...S.sent, ...S.seen])) if (id && !ids.has(id) && !S.rejectedIds.has(id)) V('lost-event', `event ${id} was queued/sent by the phone but is not in the server log`);
  if (events.length < S.maxEvents) V('log-shrank', `final ${events.length} < seen ${S.maxEvents}`);
  if (JSON.stringify(evs.map((e) => e.id)) !== JSON.stringify(events.map((e) => e.id))) V('export-vs-events', 'GET /export events differ from GET /events');
  for (let i = 1; i < events.length; i++) if (events[i].ord <= events[i - 1].ord) { V('ord', 'event ord is not increasing'); break; }

  // 4: one set_logged per slot unless a skip came between (fold order = at, id)
  const bySlot = new Map();
  for (const e of [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1))) {
    if (!e.session_id || !e.payload || !e.payload.slot) continue;
    const key = e.session_id + '|' + e.payload.slot;
    if (e.type === 'set_logged') { if (bySlot.get(key) === 'logged') V('duplicate-set_logged', `slot ${e.payload.slot} of ${e.session_id.slice(0, 8)} logged twice without a skip between`); bySlot.set(key, 'logged'); }
    else if (e.type === 'set_skipped' || e.type === 'set_unskipped') bySlot.set(key, e.type);
  }
  for (const [k, n] of Object.entries(events.reduce((m, e) => { if (e.type === 'session_started') m[e.session_id] = (m[e.session_id] || 0) + 1; return m; }, {}))) if (n > 1) V('duplicate-session_started', `${k} started ${n} times`);

  // 3: the phone's own view of each session == the projection
  for (const w of S.snaps.values()) comparePhone(w, P, V);

  // 5: history == export
  const logs = (sid) => P.set_logs.filter((r) => r.session_id === sid);
  const sessById = new Map(P.sessions.map((s) => [s.id, s]));
  if (hist.length !== P.sessions.length) V('history-count', `history lists ${hist.length} sessions, export has ${P.sessions.length}`);
  for (const h of hist) {
    const s = sessById.get(h.id); if (!s) { V('history-session', `history session ${h.id} missing from export`); continue; }
    const L = logs(h.id), logged = L.filter((r) => !r.skipped && r.reps != null).length, skipped = L.filter((r) => r.skipped).length;
    const status = s.deleted ? 'deleted' : s.ended ? 'done' : 'in_progress';
    if (h.sets_logged !== logged || h.sets_skipped !== skipped || h.status !== status || h.ended_early !== !!s.ended_early || (h.note || null) !== (s.note || null)) V('history-vs-export', `session ${h.id.slice(0, 8)}: history ${JSON.stringify({ l: h.sets_logged, s: h.sets_skipped, st: h.status, e: h.ended_early })} vs export ${JSON.stringify({ l: logged, s: skipped, st: status, e: !!s.ended_early })}`);
    try {
      const d = await get('history/' + h.id), m = new Map();
      for (const lift of d.prescription.lifts) for (const x of lift.sets) m.set(x.slot, x.log);
      for (const a of d.prescription.accessories) for (const x of a.logs) m.set(x.slot, x);
      for (const a of d.added_accessories) for (const x of a.logs) m.set(x.slot, x);
      for (const r of L) { const g = m.get(r.slot); if (!g) { V('detail-slot', `slot ${r.slot} has a log row but is not in /history/<id>`); continue; } const want = r.skipped ? 'skipped' : r.reps != null ? 'logged' : 'unlogged'; if (g.status !== want || (want === 'logged' && (!near(g.weight, r.weight) || g.reps !== r.reps))) V('detail-vs-export', `slot ${r.slot}: detail ${g.status}/${g.weight}/${g.reps} vs export ${want}/${r.weight}/${r.reps}`); }
      if (d.aux_sets.length !== P.aux_sets.filter((a) => a.session_id === h.id).length) V('detail-aux', `session ${h.id.slice(0, 8)}: aux count differs between detail and export`);
    } catch (e) { V('detail', String(e.message)); }
  }

  // 6: rebuild == cache, nothing ignored
  try {
    const out = JSON.parse(execFileSync(path.join(rig.apiDir, '.venv', 'bin', 'python'), ['-I', path.join(__dirname, 'chaos_check.py'), rig.apiDir, rig.dbPath], { encoding: 'utf8' }).trim().split('\n').pop());
    if (Object.keys(out.diff).length) V('rebuild-differs', `rebuild from the log != cached tables: ${JSON.stringify(out.diff).slice(0, 400)}`);
    for (const g of out.ignored) V('ignored-event', `projection ignored event ${g.event_id}: ${g.reason}`);
    if (out.events !== events.length) V('rebuild-count', `db has ${out.events} events, export ${events.length}`);
  } catch (e) { V('rebuild-check', String(e.message).slice(0, 300)); }
}

/** The phone's session w against the server's projection. */
function comparePhone(w, P, V) {
  const tag = `session ${w.sessionId.slice(0, 8)}`;
  const s = P.sessions.find((x) => x.id === w.sessionId);
  if (!s) { V('phone-session-missing', `${tag}: the phone started it but the server has no such session`); return; }
  if (!!w.ended !== !!s.ended) V('phone-ended', `${tag}: phone ended=${!!w.ended}, server ended=${!!s.ended}`);
  if (w.ended && !!w.endedEarly !== !!s.ended_early) V('phone-ended-early', `${tag}: phone endedEarly=${w.endedEarly}, server ${!!s.ended_early}`);
  const rows = new Map(P.set_logs.filter((r) => r.session_id === w.sessionId).map((r) => [r.slot, r]));
  const auxIds = new Set(); const seenSlots = new Set();
  for (const c of w.cards) for (const st of c.steps) {
    const lg = c.log[st.id];
    if (st.aux) {
      if (lg && lg.status !== 'skipped') {
        if (!st.auxId) { V('phone-aux-noid', `${tag}: AUX set logged on the phone with no aux id (${c.name})`); continue; }
        auxIds.add(st.auxId);
        const a = P.aux_sets.find((x) => x.session_id === w.sessionId && x.aux_id === st.auxId);
        if (!a) V('phone-aux', `${tag}: AUX ${st.auxId.slice(0, 8)} (${c.name}) is on the phone, not on the server`);
        else if (a.reps !== lg.reps || (lg.weight != null && !near(a.weight, lg.weight))) V('phone-aux-values', `${tag}: AUX ${c.name} phone ${lg.weight}x${lg.reps} server ${a.weight}x${a.reps}`);
      }
      continue;
    }
    if (!st.slot || seenSlots.has(st.slot)) continue;
    seenSlots.add(st.slot);
    const r = rows.get(st.slot);
    if (!lg) { if (r && (r.skipped || r.reps != null)) V('phone-slot-extra', `${tag}: ${st.slot} is untouched on the phone but the server has it ${r.skipped ? 'skipped' : `logged ${r.weight}x${r.reps}`}`); continue; }
    if (lg.status === 'skipped') { if (!r || !r.skipped) V('phone-slot-skip', `${tag}: ${st.slot} skipped on the phone, server ${!r ? 'has no row' : `logged ${r.weight}x${r.reps}`}`); continue; }
    if (!r || r.skipped || r.reps == null) V('phone-slot-missing', `${tag}: ${st.slot} logged ${lg.weight}x${lg.reps} on the phone, server ${!r ? 'has no row' : r.skipped ? 'has it skipped' : 'has no reps'}`);
    else if (r.reps !== lg.reps || (lg.weight != null && !near(r.weight, lg.weight))) V('phone-slot-values', `${tag}: ${st.slot} phone ${lg.weight}x${lg.reps} server ${r.weight}x${r.reps}`);
  }
  for (const a of P.aux_sets.filter((x) => x.session_id === w.sessionId)) if (!auxIds.has(a.aux_id)) V('server-aux-extra', `${tag}: server has AUX ${a.aux_id.slice(0, 8)} (${a.exercise}) that the phone does not`);
  for (const [slot, r] of rows) if (!seenSlots.has(slot) && (r.skipped || r.reps != null)) V('server-slot-extra', `${tag}: server has ${slot} (${r.skipped ? 'skipped' : `${r.weight}x${r.reps}`}) which is not on the phone`);
  const accRows = new Map(P.session_accessories.filter((x) => x.session_id === w.sessionId).map((x) => [x.key, x]));
  for (const c of w.cards) {
    const key = c.key, row = accRows.get(key);
    if (c.added && !row) V('phone-added-acc', `${tag}: added accessory ${c.name} is missing on the server`);
    else if (row && c.accessory && row.name !== c.name) V('phone-swap', `${tag}: accessory ${key} is "${c.name}" on the phone, "${row.name}" on the server`);
  }
}

/* ------------------------------------------------------------------ shrinking */
async function shrink(fail) {
  const sig = fail.violations[0].code;
  let ops = fail.ops, runs = 0;
  const fails = async (cand) => { runs++; const r = await runSeed(fail.seed, { ops: cand, size: fail.size }); return r.violations.some((v) => v.code === sig); };
  let chunk = Math.ceil(ops.length / 2);
  while (chunk >= 1 && runs < SHRINK_RUNS) {
    let progressed = false;
    for (let i = 0; i < ops.length && runs < SHRINK_RUNS;) {
      const cand = ops.slice(0, i).concat(ops.slice(i + chunk));
      if (cand.length && await fails(cand)) { ops = cand; progressed = true; } else i += chunk;
    }
    if (!progressed) chunk = chunk === 1 ? 0 : Math.ceil(chunk / 2);
  }
  let again = 0; for (let i = 0; i < 3; i++) if (await runSeed(fail.seed, { ops, size: fail.size }).then((r) => r.violations.some((v) => v.code === sig))) again++;
  return { seed: fail.seed, size: fail.size, signature: sig, ops, reproducedOf3: again, shrinkRuns: runs };
}

/* ------------------------------------------------------------------ the test */
test('chaos: random bad days against the whole stack keep every invariant', { timeout: 6 * 3600e3 }, async () => {
  if (process.env.CHAOS_REPLAY) {
    const rep = JSON.parse(fs.readFileSync(process.env.CHAOS_REPLAY, 'utf8'));
    const r = await runSeed(rep.seed, { ops: rep.ops, size: rep.size });
    assert.deepEqual(r.violations, [], 'replay violations');
    return;
  }
  const fails = [], queue = SEEDS.slice(); let done = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    while (queue.length) {
      const seed = queue.shift();
      const r = await runSeed(seed);
      done++;
      console.log(`# seed ${seed} ${r.size} ops=${r.ops.length} ${JSON.stringify(r.stat)} ${r.violations.length ? 'FAIL ' + [...new Set(r.violations.map((v) => v.code))].join(',') : 'ok'} (${done}/${SEEDS.length}, ${Math.round((Date.now() - t0) / 1000)}s)`);
      if (r.violations.length) fails.push(r);
    }
  }));
  const report = { n: SEEDS.length, failures: fails.map((f) => ({ seed: f.seed, size: f.size, violations: f.violations.slice(0, 12), ops: f.ops.length })), shrunk: [] };
  if (SHRINK) for (const f of fails.slice(0, 3)) report.shrunk.push(await shrink(f));
  else report.full = fails.map((f) => ({ seed: f.seed, size: f.size, ops: f.ops }));
  const file = path.join(OUT, `ezgym-chaos-report-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  if (fails.length) console.log(`# ${fails.length}/${SEEDS.length} seeds failed; report: ${file}\n` + JSON.stringify(report.failures.map((f) => ({ seed: f.seed, v: f.violations.slice(0, 3) })), null, 1));
  assert.equal(fails.length, 0, `${fails.length} of ${SEEDS.length} seeds broke an invariant (report ${file})`);
});
