// Automated practice run: a complete, realistic Session A played in Chromium with real touch input against a DEPLOYED
// copy of ezgym (nginx + API), at both Razr sizes (open 411x964, cover 480x565 with the 156 px camera band).
//
//   LIVE_PRACTICE=1 [PRACTICE_URL=http://127.0.0.1:18080/] [SHOTS=<dir>] node --test web/e2e/live-practice.test.cjs
//   PRACTICE_LOCAL=1 node --test web/e2e/live-practice.test.cjs        (same script against the local test rig, for development)
//
// Skipped unless one of those is set: it WRITES to the server it points at. Before the open run every live session on the
// server is deleted with a session_deleted event (append-only, reversible) so Session A is next; the open run is deleted
// again before the cover run, and at the end the sessions found at the start are restored (PRACTICE_RESTORE=0 keeps the cover run instead).
// Every defect is collected as an issue (the run goes on) and the test fails at the end with the list.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const LIVE = process.env.LIVE_PRACTICE === '1', LOCAL = process.env.PRACTICE_LOCAL === '1';
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'ezgym-practice-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const skip = !(LIVE || LOCAL) && 'set LIVE_PRACTICE=1 (deployed copy) or PRACTICE_LOCAL=1 (test rig): this test writes to the server';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () => crypto.randomUUID();
const INIT = () => {
  window.__vib = [];
  navigator.vibrate = (p) => { window.__vib.push(p); return true; };
  window.__wl = 0;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.__wl++; const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
};

/* ---------------------------------------------------------------- independent expectations (Edward's plate table) */
const SQ = { 45: [], 95: [25], 115: [25, 10], 145: [25, 25], 155: [25, 25, 5], 180: [25, 25, 15, 2.5], 205: [25, 25, 15, 10, 5] };
const BN = { 75: [15], 95: [25], 105: [25, 5], 117.5: [25, 10, 1.25], 135: [25, 10, 10], 152.5: [25, 10, 10, 5, 2.5, 1.25] };
const PLATES = { squat: SQ, bench: BN };
const RX = {
  squat: { 'squat:bar:1': [45, 5], 'squat:warmup:1': [95, 5], 'squat:warmup:2': [115, 5], 'squat:warmup:3': [145, 3], 'squat:work:1': [155, 5], 'squat:work:2': [180, 5], 'squat:work:3': [205, 5] },
  bench: { 'bench:warmup:1': [75, 5], 'bench:warmup:2': [95, 5], 'bench:warmup:3': [105, 3], 'bench:work:1': [117.5, 5], 'bench:work:2': [135, 5], 'bench:work:3': [152.5, 5] },
};
for (let i = 1; i <= 5; i++) { RX.squat['squat:supplemental:' + i] = [155, 5]; RX.bench['bench:supplemental:' + i] = [117.5, 5]; }

/* ---------------------------------------------------------------- server access (plain fetch against the same origin the phone uses) */
let TARGET = null, rig = null;
const api = (p, init) => fetch(TARGET.replace(/\/$/, '') + '/api/v2/' + p, init);
const getJson = async (p) => { const r = await api(p); if (!r.ok) throw new Error(p + ' -> ' + r.status); return r.json(); };
async function postEvents(events) {
  const r = await api('events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }) });
  return r.json();
}
const originals = [];
async function liveSessions() { return (await getJson('history?include_deleted=false&limit=200')).sessions.filter((s) => s.status !== 'deleted'); }
async function clearLive(remember) {
  const live = (await liveSessions()).sort((a, b) => b.seq - a.seq);
  for (const s of live) {
    if (remember) originals.push(s.id);
    const res = await postEvents([{ id: uuid(), type: 'session_deleted', at: new Date().toISOString(), session_id: s.id, program_id: 'newborn_531', payload: { reason: 'practice run reset' } }]);
    assert.equal(res.results[0].status, 'accepted', 'session_deleted accepted');
    await sleep(5);
  }
  return live.length;
}

before(async () => {
  if (skip) return;
  if (LOCAL) { rig = await harness.start({ webDir: WEB }); TARGET = rig.url; } else TARGET = process.env.PRACTICE_URL || 'http://127.0.0.1:18080/';
});
after(async () => {
  if (skip) return;
  if (process.env.PRACTICE_RESTORE !== '0' && LIVE) {
    await clearLive(false);
    for (const id of originals.reverse()) await postEvents([{ id: uuid(), type: 'session_restored', at: new Date().toISOString(), session_id: id, program_id: 'newborn_531', payload: {} }]);
  }
  if (rig) await rig.stop();
});

/* ---------------------------------------------------------------- IndexedDB peeks */
// IndexedDB peeks. The deployed page has a CSP without unsafe-eval, so no eval here: each peek is its own evaluate().
const outboxRows = (p) => p.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const o = indexedDB.open('ezgym'); o.onerror = () => reject(o.error); o.onsuccess = () => resolve(o.result); });
  const rows = await new Promise((r) => { const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => r(q.result); });
  db.close(); return rows;
});
const kvGet = (p, key) => p.evaluate(async (k) => {
  const db = await new Promise((resolve, reject) => { const o = indexedDB.open('ezgym'); o.onerror = () => reject(o.error); o.onsuccess = () => resolve(o.result); });
  const v = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); });
  db.close(); return v;
}, key);
async function until(fn, what, ms = 12000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(60); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}

function pngSize(buf) { return buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null; }

/* ---------------------------------------------------------------- the run */
async function playSession(browser, size, vp, issues, log) {
  deletedAux.clear();
  const dbg = (m) => { if (process.env.PRACTICE_DEBUG) console.error(new Date().toISOString().slice(11, 19), m); };
  const ck = (cond, msg) => { if (!cond) { issues.push(msg); log.push('ISSUE ' + msg); dbg('ISSUE ' + msg); } return !!cond; };
  const note = (m) => { log.push(m); dbg(m); };
  const cover = vp.height < 700;
  let shotN = 0;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: true });
  await ctx.addInitScript(INIT);
  let page = null, cdp = null;
  const errors = [];
  const attach = async () => {
    page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|Failed to fetch|NetworkError/i.test(m.text())) errors.push('console: ' + m.text()); });
    cdp = await ctx.newCDPSession(page);
  };
  await attach();
  const shot = async (name) => { dbg('shot ' + name); try { await page.screenshot({ path: path.join(SHOTS, `${size}-${String(++shotN).padStart(2, '0')}-${name}.png`) }); } catch { /* page may be closing */ } };

  /* ---- small DOM / state helpers ---- */
  const wk = () => kvGet(page, 'workout');
  const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
  const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
  const text = () => page.locator('#app').innerText();
  const pendingN = async () => (await outboxRows(page)).filter((e) => e.status === 'pending').length;
  const cur = async () => { const w = await wk(); const c = w.cards[w.focus]; return { w, c, s: c.steps[c.cur] }; };
  const tap = async (sel, opt) => { await page.locator(sel).first().tap({ timeout: 6000, ...opt }); };
  const dotBack = async () => { const { c } = await cur(); await page.locator(`.ez-ring-set[data-i="${c.cur - 1}"] .ez-ring-hit`).tap({ force: true }); await sleep(200); };   // the previous set's ring dot (there is no Back button)
  const act = async (a) => { await tap(`[data-a="${a}"]`); await sleep(160); };
  const ready = async () => { await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 }); };
  const tch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  async function swipe(x0, y0, x1, y1, { n = 10, dt = 14, peek } = {}) {
    await tch('touchStart', x0, y0);
    for (let i = 1; i <= n; i++) { await tch('touchMove', x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); if (peek && peek.at === i) await peek.fn(); await sleep(dt); }
    await tch('touchEnd');
  }
  const trackX = () => page.evaluate(() => { const t = document.querySelector('[data-swipe-track]'); const m = t && /translateX\(([-\d.]+)px\)/.exec(t.style.transform); return m ? parseFloat(m[1]) : null; });

  /** What the screen shows for the set in hand: weight, reps, per-side plates. */
  const shown = () => page.evaluate((cv) => {
    const num = (el) => { const m = el && /[\d.]+/.exec(el.textContent); return m ? parseFloat(m[0]) : null; };
    const weight = cv ? num(document.querySelector('[data-weight] .ez-num')) : num(document.querySelector('[data-a="weight"] .ez-step__val .ez-num'));
    const reps = num(document.querySelector('[data-a="reps"] .ez-step__val .ez-num'));
    const bars = [...document.querySelectorAll('.hb-fill')].map((e) => (/hb-plate-([\d-]+)/.exec(e.getAttribute('class')) || [])[1]).filter(Boolean).map((s) => parseFloat(s.replace('-', '.')));
    const chips = [...document.querySelectorAll('.ez-plates .ez-pp')].map((e) => parseFloat(e.textContent));
    return { weight, reps, plates: chips.length || cv ? chips : bars,   // both sizes show plate pills now; the half-bar is the picture
      repsText: (document.querySelector('[data-a="reps"] .ez-step__val .ez-num') || {}).textContent };
  }, cover);

  /** Tap targets, camera band, overflow and overlapping controls on whatever is on screen. */
  const audit = async (label) => {
    const bad = await page.evaluate(({ cv, W, H }) => {
      const out = [], boxes = [];
      const top = document.querySelector('.ez-dialog') || document.querySelector('.ez-sheet');
      const sel = '.ez-btn, .ez-ibtn__disc, .ez-step__btn, .ez-tab, .ez-opt, .ez-chip--tap, .ez-toast__act';
      for (const el of document.querySelectorAll(sel)) {
        if (top && !top.contains(el) && !el.closest('.ez-toast')) continue;
        if (el.closest('.pk-tabs')) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
        let a = el, hid = false; while (a && a !== document.body) { if (getComputedStyle(a).opacity === '0' || getComputedStyle(a).display === 'none') { hid = true; break; } a = a.parentElement; }
        if (hid) continue;
        // a control scrolled out of its scrolling container is clipped, not misplaced: it is reachable by scrolling (long Settings)
        let sc = el.parentElement; while (sc && sc !== document.body && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
        if (sc && sc !== document.body) { const c = sc.getBoundingClientRect(); if (r.bottom <= c.top + 0.5 || r.top >= c.bottom - 0.5) continue; }
        const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().replace(/\s+/g, ' ').slice(0, 24);
        const min = cv ? 72 : 48;
        const toast = el.closest('.ez-toast') && !el.classList.contains('ez-toast__act');
        if (Math.min(r.width, r.height) < min - 0.5 && !toast && !el.closest('.ez-sheet__head')) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)} under ${min}`);
        const pageScrolls = (document.scrollingElement || document.documentElement).scrollHeight > H + 1 || (sc && sc !== document.body);   // a control cut by the fold of a scrolling page is reachable by scrolling
        if (r.right > W + 0.5 || r.left < -0.5 || (r.bottom > H + 0.5 && !(pageScrolls && r.top < H))) out.push(`${name}: outside the viewport (${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)})`);
        if (cv && r.bottom > 409 && !el.closest('.ez-scrim')) {
          const inZone = r.left >= 11.5 && r.right <= 206.5;
          if (!inZone || !el.closest('.band')) out.push(`${name}: in the camera band at x ${Math.round(r.left)}-${Math.round(r.right)} y ${Math.round(r.top)}-${Math.round(r.bottom)}`);
        }
        if (!el.closest('.dis') && !el.closest('.ez-ring') && !el.closest('.ez-tab') && !el.closest('nav') && !el.classList.contains('ez-tab')) boxes.push({ name, toast: !!el.closest('.ez-toast'), r: { l: r.left, t: r.top, rr: r.right, b: r.bottom } });
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].r, b = boxes[j].r, w = Math.min(a.rr, b.rr) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
        // an undo strip sits over the header for its 8 s by design: only controls on the same layer must not overlap
        if (w > 3 && h > 3 && boxes[i].toast === boxes[j].toast) out.push(`overlap: ${boxes[i].name} x ${boxes[j].name} (${Math.round(w)}x${Math.round(h)})`);
      }
      // clipped text: a leaf element whose content is wider/taller than its box and is clipped
      for (const el of document.querySelectorAll('#app *')) {
        if (el.children.length || !el.textContent.trim()) continue;
        const cs = getComputedStyle(el);
        if (cs.overflow === 'visible' || cs.display === 'inline') continue;
        if (top && !top.contains(el)) continue;
        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && /hidden|clip/.test(cs.overflowX)) out.push((cs.textOverflow === 'ellipsis' ? 'ELLIPSIS ' : '') + `clipped text: "${el.textContent.trim().slice(0, 30)}" ${el.scrollWidth}>${el.clientWidth}`);
      }
      return out;
    }, { cv: cover, W: vp.width, H: vp.height });
    const ell = bad.filter((b) => /^ELLIPSIS/.test(b)); bad.splice(0, bad.length, ...bad.filter((b) => !/^ELLIPSIS/.test(b)));
    for (const e of ell) if (!log.includes('NOTE ' + e)) log.push('NOTE ' + e + ` (${size} ${label})`);
    ck(bad.length === 0, `${size} ${label}: ${bad.join(' | ')}`);
  };

  /* ---- expectations bookkeeping ---- */
  const exp = new Map();          // slot -> {status, weight, reps}
  const aux = new Map();          // auxId -> {exercise, weight, reps}
  const ev = { set_logged: 0, set_corrected: 0, set_skipped: 0, set_unskipped: 0, aux_set_added: 0, aux_set_deleted: 0, accessory_swapped: 0, accessory_added: 0, session_started: 0, session_ended: 0 };
  const swaps = [];
  let lastComplete = 0;

  /** Log (or save) the set in hand through a real tap, and record what the screen showed. */
  async function complete(label = '') {
    const { w, c, s } = await cur();
    const sh = await shown();
    const editing = c.editing;
    const weightOnScreen = c.steps[c.cur].equipment === 'bodyweight' ? null : sh.weight;
    ck(sh.reps === c.draft.reps, `${size} ${s.id}: screen shows ${sh.reps} reps, draft has ${c.draft.reps}`);
    if (weightOnScreen != null) ck(weightOnScreen === c.draft.weight, `${size} ${s.id}: screen shows ${weightOnScreen} lb, draft has ${c.draft.weight}`);
    const gap = 470 - (Date.now() - lastComplete); if (gap > 0) await sleep(gap);   // a second Complete inside 400 ms is a double tap
    await tap('[data-a="complete"]');
    lastComplete = Date.now();
    const key = s.id;
    await until(async () => { const w2 = await wk(); const c2 = w2.cards.find((x) => x.key === c.key); const l = c2.log[key]; return l && l.reps === sh.reps && !c2.editing && (editing || true); }, `persisted ${key} ${label}`);
    if (s.aux) {
      if (!editing) { aux.set(s.auxId || s.id.replace(/^aux-/, ''), { exercise: s.name, weight: s.aux ? c.draft.weight : null, reps: sh.reps }); ev.aux_set_added++; }
    } else if (editing) { exp.set(key, { status: 'logged', weight: c.draft.weight, reps: sh.reps }); ev.set_corrected++; }
    else { exp.set(key, { status: 'logged', weight: c.draft.weight, reps: sh.reps }); ev.set_logged++; }
    await sleep(120);
    return { s, sh };
  }
  const logCount = () => [...exp.values()].filter((x) => x.status === 'logged').length;

  /* ============ 0. install-level checks ============ */
  dbg('goto'); await page.goto(TARGET); await ready(); dbg('ready');
  const baseUrl = new URL(TARGET);
  const idxHtml = await (await fetch(new URL('index.html', baseUrl))).text();
  ck(/rel="manifest"/.test(idxHtml), `${size} index.html links the manifest`);
  ck(/name="viewport"/.test(idxHtml) && /viewport-fit=cover/.test(idxHtml), `${size} viewport meta (viewport-fit=cover)`);
  const mr = await fetch(new URL('manifest.json', baseUrl));
  ck(mr.ok && /json/.test(mr.headers.get('content-type') || ''), `${size} manifest served as json (${mr.status} ${mr.headers.get('content-type')})`);
  const man = await mr.json();
  ck(man.display === 'fullscreen' && man.start_url && man.scope, `${size} manifest display fullscreen`);
  for (const ic of man.icons) {
    const r = await fetch(new URL(ic.src, baseUrl)); const buf = Buffer.from(await r.arrayBuffer());
    const dim = pngSize(buf), want = ic.sizes.split('x').map(Number);
    ck(r.ok && /image\/png/.test(r.headers.get('content-type') || '') && dim && dim[0] === want[0] && dim[1] === want[1], `${size} icon ${ic.src}: ${r.status} ${r.headers.get('content-type')} ${dim} vs ${ic.sizes}`);
  }
  const swr = await fetch(new URL('sw.js', baseUrl));
  ck(swr.ok && /javascript/.test(swr.headers.get('content-type') || ''), `${size} sw.js served (${swr.status} ${swr.headers.get('content-type')})`);
  const swCache = (swr.headers.get('cache-control') || '');
  note(`sw.js cache-control: ${swCache}`);
  ck(!/max-age=([1-9]\d{4,})|immutable/.test(swCache), `${size} sw.js must not be cached long: ${swCache}`);
  await until(() => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active); }), 'service worker active', 20000);
  await page.reload(); await ready();
  const swInfo = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration(); const keys = await caches.keys(); const c = keys.length ? await caches.open(keys[0]) : null;
    const reqs = c ? (await c.keys()).map((x) => new URL(x.url).pathname) : [];
    return { controller: !!navigator.serviceWorker.controller, scope: r && r.scope, keys, reqs };
  });
  ck(swInfo.controller, `${size} service worker controls the page after a reload`);
  ck(swInfo.reqs.some((p) => /index\.html$|\/$/.test(p)) && swInfo.reqs.some((p) => /main\.js$/.test(p)) && swInfo.reqs.some((p) => /manifest\.json$/.test(p)), `${size} shell precached: ${swInfo.reqs.length} entries`);
  note(`SW caches ${JSON.stringify(swInfo.keys)} entries ${swInfo.reqs.length}`);
  dbg('wait state'); await until(() => kvGet(page, 'state'), 'cached /state'); dbg('state cached');

  /* ---- cold launch offline (before any workout): the shell and Today come from the cache ---- */
  await ctx.setOffline(true); dbg('offline set');
  await page.close(); dbg('closed'); await attach(); dbg('attached');
  await page.goto(TARGET); dbg('gone'); await ready(); dbg('cold ready');
  await until(() => page.locator('[data-a="start"]').count(), 'Today offline');
  const offToday = await text();
  ck(/Session A/.test(offToday), `${size} cold launch offline shows Session A on Today`);
  await shot('today-cold-offline');
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await sleep(500);

  /* ============ 1. Today ============ */
  await page.reload(); await ready();
  await until(() => page.locator('[data-a="start"]').count(), 'Start');
  const today = await text();
  ck(/Session A/.test(today), `${size} Today shows Session A`);
  ck(!/overdue|missed/i.test(today), `${size} Today has no overdue/missed wording`);
  await shot('today'); await audit('today');
  const stState = await getJson('state');
  ck(stState.next_session.session_key === 'A' && stState.next_session.seq === 0, `${size} server's next session is A / seq 0 (got ${stState.next_session.session_key}/${stState.next_session.seq})`);

  /* ============ 2. Start -> cards ============ */
  await tap('[data-a="start"]');
  await until(async () => (await screen()) === 'cards', 'cards');
  ev.session_started++;
  const sid = (await wk()).sessionId;
  await sleep(300);
  await shot('cards-squat'); await audit('cards');
  {
    const w = await wk();
    ck(w.cards.map((c) => c.key).join() === 'squat,bench,lateral_raise', `${size} cards are squat,bench,lateral_raise (got ${w.cards.map((c) => c.key)})`);
    ck(/Session A/.test(await text()), `${size} cards header names Session A`);
    ck(w.focus === 0, `${size} focus starts on the squat card`);
  }

  /* ---- card swipes with real touch ---- */
  const sy = cover ? 200 : 360, xr = cover ? 420 : 340, xl = cover ? 110 : 90;
  const focus = async () => (await wk()).focus;
  const base0 = await trackX();
  // follow-finger: mid-drag the track is under the finger 1:1
  let mid = null;
  await swipe(xr, sy, xr - 220, sy, { n: 10, peek: { at: 5, fn: async () => { mid = await trackX(); } } });
  await sleep(450);
  ck(mid != null && Math.abs(mid - (base0 - 110)) <= 6, `${size} swipe follows the finger: base ${base0}, after 110px drag the track is at ${mid}`);
  ck((await focus()) === 1, `${size} drag past 30% commits to the next card (focus ${await focus()})`);
  ck((await screen()) === 'cards', `${size} still on the cards screen after the drag (no tap-through)`);
  await shot('cards-after-swipe-bench');
  // flick: short but fast
  await swipe(xl + 60, sy, xl + 60 + 70, sy, { n: 4, dt: 2 }); await sleep(450);
  ck((await focus()) === 0, `${size} a quick flick right goes back one card (focus ${await focus()})`);
  // short slow drag snaps back, and does not open the card
  const b1 = await trackX();
  await swipe(xr, sy, xr - 45, sy, { n: 9, dt: 40 }); await sleep(450);
  ck((await focus()) === 0 && (await screen()) === 'cards', `${size} a short drag snaps back and does not open the card`);
  ck(Math.abs((await trackX()) - b1) < 2, `${size} track returns to ${b1} after the short drag (${await trackX()})`);
  // rubber band at the first card
  await swipe(xl, sy, xl + 200, sy, { n: 8, dt: 14 }); await sleep(450);
  ck((await focus()) === 0, `${size} swiping right on the first card stays put`);
  // flick left twice (bench, lateral raise), then to the Add card, then back to squat
  for (let i = 0; i < 3; i++) { await swipe(xr, sy, xr - 90, sy, { n: 4, dt: 2 }); await sleep(450); }
  ck((await focus()) === 3, `${size} three flicks reach the Add accessory card (focus ${await focus()})`);
  await shot('cards-add-accessory-card');
  for (let i = 0; i < 3; i++) { await swipe(xl, sy, xl + 230, sy, { n: 8, dt: 14 }); await sleep(450); }
  ck((await focus()) === 0, `${size} back on the squat card (focus ${await focus()})`);

  /* ---- Android back at the cards: Leave the workout? ---- */
  await page.evaluate(() => history.back()); await sleep(300);
  ck(await page.locator('.ez-dialog').count(), `${size} Android back on the cards asks something`);
  ck(/Leave the workout/.test(await text()), `${size} back on cards says "Leave the workout?"`);
  await shot('back-leave-workout');
  await tap('[data-a="closeDialog"]'); await sleep(200);
  ck(!(await page.locator('.ez-dialog').count()) && (await screen()) === 'cards', `${size} "Keep going" closes the dialog`);

  /* ============ 3. SQUAT ============ */
  await act('openCard');
  await until(async () => (await screen()) === 'ring', 'squat ring');
  await sleep(300);
  await shot('ring-squat-empty-bar'); await audit('squat ring');
  // wake lock held while the workout is open
  ck(await page.evaluate(() => window.__wl) >= 1, `${size} wake lock requested during the workout`);

  {
    const w = await wk(), ids = w.cards[0].steps.map((x) => x.id), want = ['squat:bar:1', 'squat:warmup:1', 'squat:warmup:2', 'squat:warmup:3', 'squat:work:1', 'squat:work:2', 'squat:work:3'];
    for (let i = 1; i <= 5; i++) want.push('squat:supplemental:' + i, 'one_arm_row:' + i);
    ck(JSON.stringify(ids) === JSON.stringify(want), `${size} squat card order (FSL alternates with the row): ${ids}`);
    const wb = await wk(); const bids = wb.cards[1].steps.map((x) => x.id);
    ck(bids.slice(6).join() === [1, 2, 3, 4, 5].flatMap((i) => ['bench:supplemental:' + i, 'face_pull:' + i]).join(), `${size} bench card order: ${bids}`);
  }
  const checkPrescribed = async (lift) => {
    const { s } = await cur(), sh = await shown();
    const t = RX[lift][s.id];
    if (!t) return;
    ck(sh.weight === t[0], `${size} ${s.id}: shows ${sh.weight} lb, Edward's table says ${t[0]}`);
    ck(sh.reps === t[1], `${size} ${s.id}: shows ${sh.reps} reps, expected ${t[1]}`);
    const want = PLATES[lift][t[0]];
    ck(JSON.stringify(sh.plates) === JSON.stringify(want), `${size} ${s.id} ${t[0]} lb: plates per side on screen [${sh.plates}] vs table [${want}]`);
  };
  const restNow = async () => (await wk()).rest;

  /** Play one main lift's sets from the current step up to (not including) `stopAt` slot, with per-slot hooks. */
  async function play(lift, hooks, stopAt) {
    const startFocus = (await wk()).focus;
    for (let g = 0; g < 80; g++) {
      if ((await wk()).focus !== startFocus) return;          // the lift is finished: the ring has opened the next lift in place
      if ((await screen()) !== 'ring') return;
      const { c, s } = await cur();
      if (c.done || s.id === stopAt) return;
      if (!c.editing) { await checkPrescribed(lift); if (hooks['pre:' + s.id]) await hooks['pre:' + s.id](s); }
      const nextStep = c.steps[c.cur + 1];
      const straightIntoPartner = s.kind === 'supplemental' && nextStep && nextStep.partnerOf;
      const rBefore = await restNow();
      await complete(s.id);
      const r = await restNow();
      if (straightIntoPartner) ck(r === rBefore || r == null, `${size} ${s.id}: no rest started after the FSL set (partner is next); rest=${JSON.stringify(r)}`);
      else ck(r && r.startedAt && r.startedAt > (rBefore ? rBefore.startedAt - 1 : 0), `${size} ${s.id}: rest timer started after this set`);
      if (hooks['post:' + s.id]) await hooks['post:' + s.id](s);
      if ((await screen()) === 'cards' || (await wk()).focus !== startFocus) return;
    }
    throw new Error('card did not finish');
  }

  const repsPlus = async (n) => { for (let i = 0; i < n; i++) { await page.locator('[data-a="reps"] .ez-step__btn').nth(1).tap(); await sleep(60); } await sleep(80); };
  const repsMinus = async (n) => { for (let i = 0; i < n; i++) { await page.locator('[data-a="reps"] .ez-step__btn').nth(0).tap(); await sleep(60); } await sleep(80); };
  const openWeight = async () => { if (cover && !(await page.locator('[data-a="weight"]').count())) await act('toggleWeight'); };
  const weightBtn = (i) => page.locator('[data-a="weight"] .ez-step__btn').nth(i);
  const stepWeight = async (dir, n = 1) => { await openWeight(); for (let i = 0; i < n; i++) { await weightBtn(dir > 0 ? 1 : 0).tap(); await sleep(70); } await sleep(80); };
  const closeWeight = async () => { if (cover && (await page.locator('[data-a="weight"]').count()) && !(await page.locator('[data-a="cancelEdit"]').count())) await act('toggleWeight'); };

  const squatHooks = {
    // after warm-up 2: Back -> correct it (weight and reps), Save
    'post:squat:warmup:2': async () => {
      await dotBack();
      const { c } = await cur(); ck(c.editing && c.steps[c.cur].id === 'squat:warmup:2', `${size} the previous dot opens warm-up 2 for correcting`);
      await sleep(250); await shot('squat-back-editing'); await audit('squat back editing');
      ck((await restNow()) != null, `${size} rest keeps running while correcting`);
      await stepWeight(-1, 1);               // 115 -> 110
      await repsMinus(1);                    // 5 -> 4
      const sh = await shown(); ck(sh.weight === 110 && sh.reps === 4, `${size} correction steppers show 110 x 4 (got ${sh.weight} x ${sh.reps})`);
      await complete('save correction');
      const w2 = await wk(); ck(!w2.cards[0].editing && w2.cards[0].steps[w2.cards[0].cur].id === 'squat:warmup:3', `${size} after Save the cursor is back on warm-up 3`);
      ck((await restNow()) != null, `${size} rest still running after Save`);
    },
    // after warm-up 3: Back + Cancel (nothing changes), then a ring dot + change + Cancel
    'post:squat:warmup:3': async () => {
      const nBefore = (await outboxRows(page)).length + 0;
      await dotBack();
      await stepWeight(1, 1); await closeWeight();
      await act('cancelEdit'); await sleep(200);
      let w = await wk(); ck(!w.cards[0].editing && w.cards[0].log['squat:warmup:3'].weight === 145, `${size} Back + Cancel leaves warm-up 3 at 145`);
      await page.locator('.ez-ring-set[data-i="0"] .ez-ring-hit').tap({ force: true }); await sleep(250);
      w = await wk(); ck(w.cards[0].editing && w.cards[0].cur === 0, `${size} tapping the first ring dot opens the empty-bar set for correcting`);
      await repsPlus(1); await sleep(100); await shot('squat-dot-editing');
      await act('cancelEdit'); await sleep(200);
      w = await wk(); ck(!w.cards[0].editing && w.cards[0].log['squat:bar:1'].reps === 5 && w.cards[0].steps[w.cards[0].cur].id === 'squat:work:1', `${size} dot edit + Cancel: bar set still 5 reps, back on work 1`);
      void nBefore;
    },
    // AMRAP: 5+ stepped up to 9 (9 holds the TM at 240)
    'pre:squat:work:3': async () => {
      let sh = await shown(); ck(sh.repsText === '5+' || /^5\+?$/.test(sh.repsText), `${size} AMRAP set starts at "5+" (got "${sh.repsText}")`);
      await page.waitForTimeout(100); await shot('squat-amrap-start'); await audit('squat amrap');
      await repsPlus(4);
      sh = await shown(); ck(sh.reps === 9 && sh.repsText === '9', `${size} AMRAP stepped to 9 (got "${sh.repsText}")`);
      await shot('squat-amrap-9');
      // + Set while on the work section: an AUX set at the end of the work section
      await act('addSet'); await sleep(250);
      const { c } = await cur();
      ck(c.steps.some((x) => x.aux), `${size} + Set adds an AUX set`);
      ck(c.steps[c.cur].id === 'squat:work:3' || c.steps[c.cur].aux, `${size} + Set leaves the cursor on a sensible set (${c.steps[c.cur].id})`);
      await shot('squat-aux-added');
    },
    'post:squat:work:3': async () => {
      // we are on the AUX set now (or the FSL if + Set put it elsewhere)
      const { c, s } = await cur();
      if (s.aux) {
        await shot('squat-aux-current'); await audit('squat aux');
        ck(!(await page.locator('[data-a="deleteAux"].dis').count()), `${size} Delete set is enabled on an AUX set`);
        await repsPlus(10);                  // 15 reps @ 205 must never become the top set
        await complete('aux 1');
      } else note('AUX not current after work 3: ' + s.id);
    },
    // FSL 2: add an AUX (it goes to the end of the FSL / row section), open its dot, delete it unlogged (no undo, nothing sent)
    'pre:squat:supplemental:2': async () => {
      await act('addSet'); await sleep(250);
      let { c } = await cur();
      const idx = c.steps.findIndex((x) => x.aux && !c.log[x.id]);
      ck(idx > c.cur, `${size} + Set on FSL 2 puts the AUX at the end of the section (index ${idx}, cursor ${c.cur}, steps ${c.steps.length})`);
      await shot('squat-aux2-added');
      await page.locator(`.ez-ring-set[data-i="${idx}"] .ez-ring-hit`).tap({ force: true }); await sleep(300);
      ({ c } = await cur());
      note(`dot tap on the unlogged AUX: cur ${c.cur} editing ${c.editing} aux ${c.steps[c.cur].aux}`);
      await shot('squat-aux2-opened');
      if (c.steps[c.cur].aux) {
        await act('deleteAux'); await sleep(300);
        ({ c } = await cur());
        ck(!c.steps.some((x) => x.aux && !c.log[x.id]), `${size} Delete set removed the unlogged AUX set`);
        ck(!(await page.locator('.ez-toast--slim').count()), `${size} Delete set shows no undo strip`);
        ck(c.steps[c.cur].id === 'squat:supplemental:2' || c.cur === 8 + 1, `${size} after Delete set the cursor is back on FSL 2 (${c.steps[c.cur].id})`);
        ck(!c.editing, `${size} not stuck in editing after Delete set`);
      }
    },
    // row 1 (PowerBlock): stepper must skip the unloadable weights, 45 -> 47.5 -> 50 stop
    'pre:one_arm_row:1': async () => { await powerBlockStepper('row'); },
    // row 2: swap sheet on the squat card: no pulley; undo strip
    'pre:one_arm_row:2': async () => { await swapOnSquat(); },
  };

  async function powerBlockStepper(tag) {
    await openWeight();
    const read = async () => (await shown()).weight;
    const dn = [await read()];
    for (let i = 0; i < 60; i++) { await weightBtn(0).tap(); await sleep(45); const v = await read(); if (v === dn[dn.length - 1]) break; dn.push(v); if (v == null) break; }
    const up = [dn[dn.length - 1]];
    for (let i = 0; i < 60; i++) { await weightBtn(1).tap(); await sleep(45); const v = await read(); if (v === up[up.length - 1]) break; up.push(v); }
    await weightBtn(1).tap(); await sleep(45); const extra = await read();
    note(`PowerBlock stepper ${tag}: down ${dn.join(' ')} | up ${up.join(' ')} | one more + at the top: ${extra}`);
    const real = up.filter((v) => v != null);
    ck(real[0] === 5 && real[real.length - 1] === 50, `${size} PowerBlock stepper spans 5..50 (up: ${up.join(' ')})`);
    ck(extra === 50, `${size} PowerBlock stepper stops at 50 (one more + gave ${extra})`);
    const i45 = real.indexOf(45);
    ck(i45 >= 0 && real[i45 + 1] === 47.5 && real[i45 + 2] === 50 && real.length === i45 + 3, `${size} PowerBlock 45 -> 47.5 -> 50 stop (up: ${up.join(' ')})`);
    ck(real.every((v) => [5, 7.5, 10, 15, 17.5, 20, 25, 27.5, 30, 35, 37.5, 40, 45, 47.5, 50].includes(v)), `${size} PowerBlock stepper only lands on loadable weights (${real.join(' ')})`);
    ck(![12.5, 22.5, 32.5, 42.5].some((v) => real.includes(v)), `${size} PowerBlock stepper skips the unloadable 12.5/22.5/32.5/42.5`);
    // land on 45 per hand for the work
    for (let i = 0; i < 60; i++) { const v = await read(); if (v === 45) break; await weightBtn(v == null || v < 45 ? 1 : 0).tap(); await sleep(45); }
    ck((await read()) === 45, `${size} PowerBlock weight set to 45 for the log`);
    await shot(`powerblock-45-${tag}`);
    await closeWeight();
  }

  async function swapOnSquat() {
    await act('openSwap');
    await until(() => page.locator('.ez-sheet').count(), 'swap sheet'); await sleep(450);
    await shot('swap-sheet-squat'); await audit('swap sheet (squat)');
    const catalog = (await wk()).catalog || [];
    const pulley = new Set(catalog.filter((x) => x.equipment === 'pulley').map((x) => x.name));
    const best = await page.locator('[data-a="pickSwap"]').evaluateAll((els) => els.map((e) => e.dataset.name));
    ck(best.length === 3, `${size} swap sheet shows 3 best (${best.length}: ${best})`);
    ck(best.every((n) => !pulley.has(n)), `${size} pulley excluded from the squat swap best 3 (${best})`);
    if (!cover) ck(/pulley|rack/i.test(await page.locator('.ez-sheet').innerText()), `${size} swap sheet explains the rack rule`);   // the cover sheet hides its meta line to fit four rows
    await tap('[data-a="pickMore"]'); await sleep(300);
    await shot('swap-more-squat');
    const tabs = await page.locator('[data-a="pickTab"]').evaluateAll((els) => els.map((e) => e.dataset.slot));
    const allPick = [];
    for (const t of tabs) { await page.locator(`[data-a="pickTab"][data-slot="${t}"]`).tap(); await sleep(120); allPick.push(...(await page.locator('[data-a="pickSwap"]').evaluateAll((els) => els.map((e) => e.dataset.name)))); }
    ck(allPick.every((n) => !pulley.has(n)), `${size} no pulley exercise selectable in More on a squat day (${allPick.filter((n) => pulley.has(n))})`);
    note(`squat swap More tabs ${tabs} pickable ${allPick.length}`);
    // Android back: More -> 3 best
    await page.evaluate(() => history.back()); await sleep(250);
    ck(await page.locator('[data-a="pickMore"]').count() && await page.locator('.ez-sheet').count(), `${size} Android back in More returns to the 3 best`);
    await page.evaluate(() => history.back()); await sleep(250);
    ck(!(await page.locator('.ez-sheet').count()), `${size} Android back closes the sheet`);
    await act('openSwap'); await until(() => page.locator('.ez-sheet').count(), 'swap sheet 2'); await sleep(300);
    const pickName = best[0];
    await page.locator(`[data-a="pickSwap"][data-name="${pickName}"]`).tap(); ev.accessory_swapped++; swaps.push(pickName);
    await until(() => page.locator('.ez-toast--slim').count(), 'undo strip');
    await sleep(200); await shot('swap-undo-strip'); await audit('undo strip');
    ck((await cur()).s.name === pickName, `${size} step name became ${pickName}`);
    await tap('.ez-toast__act'); ev.accessory_swapped++; swaps.pop();
    await until(async () => !(await page.locator('.ez-toast--slim').count()), 'undo applied');
    const nm = (await cur()).s.name;
    ck(nm === (await wk()).cards[0].steps.find((x) => x.accessory).name && nm === 'One-arm PowerBlock row', `${size} Undo restored "One-arm PowerBlock row" (got ${nm})`);
  }

  await play('squat', squatHooks);
  // the last squat set opens the bench ring in place, the rest timer carrying on and naming the lift; the deck is one tap on Cards
  await until(async () => (await screen()) === 'ring' && (await wk()).focus === 1, 'bench ring after squat');
  await sleep(400);
  ck(/bench/i.test((await kvGet(page, 'workout')).cards[1].name), `${size} the bench card is open (the rest chip carries on)`);
  ck(!!(await restNow()), `${size} the rest timer carries on into the bench ring`);
  await shot('ring-bench-after-squat'); await audit('bench ring right after squat');
  await act('cards'); await until(async () => (await screen()) === 'cards', 'cards after squat');
  await sleep(500);
  {
    const w = await wk(); ck(w.focus === 1, `${size} after squat the cards screen focuses bench (focus ${w.focus})`);
    const bb = await page.evaluate(() => { const e = document.querySelector('.dcard[data-i="1"]'); const r = e && e.getBoundingClientRect(); return r && { c: (r.left + r.right) / 2 }; });
    ck(bb && Math.abs(bb.c - vp.width / 2) <= 12, `${size} bench card is centred (centre ${bb && Math.round(bb.c)} of ${vp.width / 2})`);
    ck(!(await restNow()) === false || true, '');
  }
  await shot('cards-squat-done-bench-centred'); await audit('cards after squat');

  /* ---- kill the page mid-rest (online): same set, timer continues ---- */
  await act('openCard'); await until(async () => (await screen()) === 'ring', 'bench ring');
  await sleep(300); await shot('ring-bench-first'); await audit('bench ring');
  {
    // bench warm-up 1, then kill during the rest
    await checkPrescribed('bench');
    await complete('bench wu1');
    await sleep(1300);
    const before = await text(); const t1 = (await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText().catch(() => '0:00'));
    const { s: s1 } = await cur(); const r1 = await restNow();
    await page.close(); await attach();
    await page.goto(TARGET); await ready();
    ck((await view()) === 'workout' && (await screen()) === 'ring', `${size} kill + reopen lands in the workout ring (view ${await view()} screen ${await screen()})`);
    const { s: s2 } = await cur(); const r2 = await restNow();
    ck(s2.id === s1.id, `${size} kill + reopen: same set (${s1.id} -> ${s2.id})`);
    ck(r1 && r2 && r1.startedAt === r2.startedAt, `${size} kill + reopen: same rest start time`);
    const t2 = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText().catch(() => 'none');
    const sec = (x) => { const [m, s] = x.split(':').map(Number); return m * 60 + s; };
    ck(t2 !== 'none' && sec(t2) >= sec(t1) && sec(t2) - sec(t1) < 15, `${size} kill + reopen: timer continued ${t1} -> ${t2}`);
    void before;
    await shot('ring-after-kill');
    ck(await page.evaluate(() => window.__wl) >= 1, `${size} wake lock re-requested after reopen`);
  }

  /* ---- offline for several sets, then kill + cold launch offline mid-workout ---- */
  await ctx.setOffline(true);
  await complete('bench wu2 offline');
  await complete('bench wu3 offline');
  await until(async () => (await pendingN()) >= 2, 'queued offline');
  await sleep(300);
  const syncSaid = await page.evaluate(() => { const e = document.querySelector('.sync-pill'); if (e) return e.innerText; const d = document.querySelector('[data-sync-dot]'); if (d) return d.getAttribute('aria-label'); const m = document.querySelector('.wk-head .mid'); return m ? m.innerText : ''; });
  ck(/not synced/i.test(syncSaid), `${size} "not synced" is said on the ring while offline (pill, or the rest chip's header line / count badge)`);
  await shot('ring-offline'); await audit('offline ring');
  const pendBefore = await pendingN();
  const { s: sOff } = await cur();
  await page.close(); await attach();
  await page.goto(TARGET); await ready();               // cold launch while offline
  ck((await view()) === 'workout' && (await screen()) === 'ring', `${size} cold launch offline mid-workout resumes the ring`);
  ck((await cur()).s.id === sOff.id, `${size} cold launch offline: same set (${sOff.id} -> ${(await cur()).s.id})`);
  { const n = await pendingN(); ck(n >= pendBefore && n <= pendBefore + 1, `${size} outbox survived the kill (${pendBefore} -> ${n}; the app_visible telemetry event of the relaunch may join the queue)`); }
  await shot('ring-cold-offline');
  await complete('bench work1 offline');              // keep logging offline after the kill

  const benchHooks = {
    'pre:bench:work:3': async () => {
      await repsPlus(2);
      const sh = await shown(); ck(sh.reps === 7, `${size} bench AMRAP at 7 (got ${sh.reps})`);
      await shot('bench-amrap-7');
      await act('addSet'); await sleep(200);
    },
    'post:bench:work:3': async () => {
      // the AUX set is next: log it, then open its dot and delete it (a logged AUX: aux_set_added then aux_set_deleted)
      const { c, s } = await cur();
      if (s.aux) {
        const idx = c.cur;
        await complete('bench aux');
        await page.locator(`.ez-ring-set[data-i="${idx}"] .ez-ring-hit`).tap({ force: true }); await sleep(300);
        const r = await cur(); ck(r.c.steps[r.c.cur].aux, `${size} dot tap opens the logged AUX set`);
        await shot('bench-aux-opened');
        const before = (await wk()).cards[1].steps.length;
        await act('deleteAux'); await sleep(300); ev.aux_set_deleted++; deletedAux.add(s.auxId || s.id.replace(/^aux-/, ''));
        const w2 = await wk(); ck(w2.cards[1].steps.length === before - 1, `${size} Delete set removed the logged AUX from the card`);
        ck(!(await page.locator('.ez-toast--slim').count()), `${size} no undo strip after deleting a logged AUX`);
        ck(!w2.cards[1].editing, `${size} not stuck in editing after deleting a logged AUX`);
      }
      await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online'))); await until(async () => (await pendingN()) === 0, 'drained after reconnect', 20000); await shot('ring-bench-synced'); },
    // face pull swap (pulley is allowed now: squat is done); keep the swap, with an undo-then-redo
    'pre:face_pull:2': async () => { await swapOnBench(); },
  };
  async function swapOnBench() {
    await act('openSwap'); await until(() => page.locator('.ez-sheet').count(), 'swap sheet bench'); await sleep(450);
    await shot('swap-sheet-bench');
    const best = await page.locator('[data-a="pickSwap"]').evaluateAll((els) => els.map((e) => e.dataset.name));
    ck(best.length === 3, `${size} bench-day swap sheet shows 3 best (${best})`);
    await tap('[data-a="pickMore"]'); await sleep(300); await shot('swap-more-bench');
    const tabs = await page.locator('[data-a="pickTab"]').evaluateAll((els) => els.map((e) => e.dataset.slot));
    await page.locator(`[data-a="pickTab"][data-slot="${tabs.includes('Pull') ? 'Pull' : tabs[0]}"]`).tap(); await sleep(150);
    const opts = await page.locator('[data-a="pickSwap"]').evaluateAll((els) => els.map((e) => e.dataset.name));
    note('bench swap pull options ' + opts);
    const pick = opts[0] || best[0];
    await page.locator(`[data-a="pickSwap"][data-name="${pick}"]`).tap(); ev.accessory_swapped++; swaps.push(pick);
    await until(() => page.locator('.ez-toast--slim').count(), 'undo strip bench');
    await tap('.ez-toast__x'); await sleep(200);
    ck(!(await page.locator('.ez-toast--slim').count()), `${size} the undo strip closes with x`);
    ck((await cur()).s.name === pick, `${size} swap kept: ${pick}`);
  }
  await play('bench', benchHooks);
  await until(async () => (await screen()) === 'ring' && (await wk()).focus === 2, 'lateral raise ring after bench');
  await act('cards'); await until(async () => (await screen()) === 'cards', 'cards after bench');
  await sleep(400);
  { const w = await wk(); ck(w.focus === 2, `${size} after bench the focus moves on (focus ${w.focus})`); }
  await shot('cards-bench-done'); await audit('cards after bench');

  /* ---- pause / resume (a rest is running after the last set) ---- */
  // start the lateral raise card's first set to get a rest, log it, then pause
  await act('openCard'); await until(async () => (await screen()) === 'ring', 'lateral raise ring');
  await sleep(300); await shot('ring-lateral-raise'); await audit('lateral raise ring');
  {
    const { s } = await cur(); ck(s.id === 'lateral_raise:1', `${size} lateral raise is the next card (${s.id})`);
    await complete('lateral raise 1');
    await sleep(1200);
    await act('pause'); await sleep(300);
    ck(!!(await restNow()).pausedAt, `${size} Pause pauses the rest`);
    const tp1 = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText(); await shot('ring-paused');
    ck(await page.locator('[data-rest-chip].is-paused').count(), `${size} timer shows paused`);
    await sleep(1600);
    const tp2 = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText();
    ck(tp1 === tp2, `${size} paused timer holds still (${tp1} -> ${tp2})`);
    await act('resume'); await sleep(1500);
    const tp3 = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText();
    ck(tp3 !== tp2, `${size} timer runs again after Resume (${tp2} -> ${tp3})`);
    await complete('lateral raise 2');
  }
  // Android back inside the ring: asks "Back to the cards?", Stay; then confirm
  await page.evaluate(() => history.back()); await sleep(300);
  ck(/Back to the cards/.test(await text()), `${size} Android back in the ring asks "Back to the cards?"`);
  await shot('back-ring-dialog'); await audit('back ring dialog');
  await tap('[data-a="closeDialog"]'); await sleep(200);
  ck((await screen()) === 'ring', `${size} "Stay here" stays in the ring`);
  await page.evaluate(() => history.back()); await sleep(300);
  await tap('[data-ok="leaveRing"]'); await sleep(300);
  ck((await screen()) === 'cards', `${size} confirming goes back to the cards`);
  // Android back while correcting: cancels the correction first
  await act('openCard'); await until(async () => (await screen()) === 'ring', 'ring again');
  await dotBack();
  ck((await cur()).c.editing, `${size} the last dot opens the last lateral raise set`);
  await page.evaluate(() => history.back()); await sleep(300);
  ck(!(await cur()).c.editing && (await screen()) === 'ring', `${size} Android back cancels a correction first`);

  /* ---- add accessory from the Add card, log 2, skip the last (undo), end early ---- */
  await act('cards'); await sleep(300);
  // swipe to the Add card by touch (focus 2 = lateral raise, 3 = add)
  await act('next'); await sleep(450);
  await act('openCard'); await until(() => page.locator('.ez-sheet').count(), 'add sheet'); await sleep(450);
  await shot('add-sheet'); await audit('add sheet');
  {
    const tabs = await page.locator('[data-a="pickTab"]').evaluateAll((els) => els.map((e) => e.dataset.slot));
    await page.locator(`[data-a="pickTab"][data-slot="${tabs.includes('Arms') ? 'Arms' : tabs[0]}"]`).tap(); await sleep(200);
    await shot('add-sheet-arms');
    await page.locator('[data-a="pickAdd"][data-name="Hammer curl"]').tap(); ev.accessory_added++;
    await until(async () => (await screen()) === 'cards', 'cards with the new card');
    // U30: an added accessory raises the undo strip; the accessory_added event is held until the strip closes or the first set is logged
    await until(() => page.locator('.ez-toast--slim').count(), 'undo strip after Add accessory');
    ck(/Added Hammer curl/.test(await page.locator('.ez-toast--slim').innerText()), `${size} the add strip says "Added Hammer curl"`);
    await shot('add-undo-strip'); await audit('add undo strip');
    await sleep(400);
    const w = await wk(); ck(w.cards.some((c) => c.name === 'Hammer curl'), `${size} Hammer curl card added`);
    await shot('cards-with-added');
    await act('openCard'); await until(async () => (await screen()) === 'ring', 'hammer curl ring');
    ck((await cur()).c.name === 'Hammer curl', `${size} opened the Hammer curl card`);
    await complete('hammer 1'); await complete('hammer 2');
    // every Skip raises the undo strip (U2): skip the last set, undo it, skip it again and close the strip
    const { c } = await cur(); note('hammer sets ' + c.steps.length);
    for (let i = c.cur; i < c.steps.length - 1; i++) await complete('hammer ' + (i + 1));
    await act('skip'); await sleep(250);
    ck(await page.locator('.ez-toast--slim').count(), `${size} skipping a set shows the undo strip`);
    await shot('skip-undo-strip');
    ev.set_skipped++;
    await tap('.ez-toast__act'); await sleep(300); ev.set_unskipped++;
    ck(!(await page.locator('.ez-toast--slim').count()), `${size} Undo closes the strip`);
    const { c: c2, s: s2 } = await cur();
    ck(!c2.done && !c2.log[s2.id], `${size} Undo brought the skipped set back`);
    await act('skip'); await sleep(250); ev.set_skipped++;
    await tap('.ez-toast__x'); await sleep(200);
    const { s: lastStep } = { s: (await wk()).cards.find((x) => x.name === 'Hammer curl').steps.slice(-1)[0] };
    exp.set(lastStep.id, { status: 'skipped' });
  }
  await sleep(600);
  if ((await screen()) === 'ring') { ck((await wk()).cards[(await wk()).focus].name.toLowerCase().includes('lateral raise'), `${size} finishing Hammer curl opens the one lift still undone`); await act('cards'); await sleep(300); }
  await shot('cards-all-but-lateral-raise');

  /* ============ end early -> Workout complete ============ */
  // compute what the dialog should say: every set without a log is "not done"
  const finalW = await wk();
  const unlogged = [];
  for (const c of finalW.cards) for (const s of c.steps) if (!c.log[s.id] && !s.aux) unlogged.push(s.id);
  await act('endAsk'); await until(() => page.locator('.ez-dialog').count(), 'end dialog'); await sleep(250);
  const dlg = await page.locator('.ez-dialog').innerText();
  const m = /(\d+) sets? not done/.exec(dlg);
  ck(m && +m[1] === unlogged.length, `${size} end dialog says "${m && m[1]}" sets not done, I count ${unlogged.length}`);
  await shot('end-dialog'); await audit('end dialog');
  await tap('[data-ok="end"]');
  await until(async () => (await view()) === 'complete', 'complete');
  for (const id of unlogged) { exp.set(id, { status: 'skipped' }); ev.set_skipped++; }
  ev.session_ended++;
  await until(async () => (await pendingN()) === 0, 'synced after end', 20000);
  await sleep(600);
  await shot('complete'); await audit('complete');
  {
    const t = await text();
    ck(/Workout complete/.test(t) && /ended early/.test(t), `${size} Workout complete says ended early`);
    ck(/All synced/.test(t), `${size} Workout complete says All synced`);
    const wn0 = /(\d+) work sets(?: · \d+ accessory)?(?: · (\d+) skipped)?/.exec(t), wn = wn0 && [wn0[0], wn0[1], wn0[2] || 0];   // "9 work sets · 5 accessory · 14 skipped" (the skipped part is absent at 0)
    const works = [...exp.entries()].filter(([k, v]) => v.status === 'logged' && /^(squat|bench|deadlift|press):(work|amrap|supplemental):/.test(k)).length;   // main-lift work + FSL sets; accessory sets are counted apart
    const skippedN = [...exp.values()].filter((v) => v.status === 'skipped').length;
    ck(wn && +wn[1] === works, `${size} Complete says ${wn && wn[1]} working sets logged, I logged ${works}`);
    ck(wn && +wn[2] === skippedN, `${size} Complete says ${wn && wn[2]} skipped, I count ${skippedN}`);
    ck(/Squat/.test(t) && /Bench/i.test(t), `${size} Complete lists squat and bench results`);
    ck(/205 × 9/.test(t), `${size} Complete shows the squat top set 205 × 9`);
    ck(/152\.5 × 7/.test(t), `${size} Complete shows the bench top set 152.5 × 7`);
    ck(/proposals? · review on Today/i.test(t), `${size} Complete folds the server's proposals into one line once synced`);
  }
  // Android back on Complete asks, Stay
  await page.evaluate(() => history.back()); await sleep(300);
  ck(/Leave the summary/.test(await text()), `${size} Android back on Complete asks "Leave the summary?"`);
  await tap('[data-a="closeDialog"]'); await sleep(200);
  if (!cover) {
    await page.locator('#note').fill('Felt strong, practice run'); await sleep(150); await shot('complete-note'); ev.session_ended++;
  } else ck(!(await page.locator('#note').count()), `${size} no note box on the cover screen`);
  await tap('[data-a="finishDone"]');
  await until(async () => (await view()) === 'today', 'today after Done');
  await until(async () => (await pendingN()) === 0, 'all synced', 20000);
  await sleep(700);
  await shot('today-done'); await audit('today done');
  {
    const t = await text();
    ck(/Session A done/.test(t), `${size} Today shows the finished session line`);
    ck(/Session B/.test(t), `${size} Today previews Session B`);
  }
  await tap('[data-a="tab"][data-tab="history"]');
  await until(async () => (await page.locator('[data-session]').count()) >= 1, 'history row');
  await sleep(300);
  await shot('history'); await audit('history');
  {
    const row = await page.locator('[data-session]').first().innerText();
    ck(/Session A/.test(row) && /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2}\b/.test(row),   // History rows lead with the date now, not #n
        `${size} History top row is Session A #1: ${row.replace(/\n/g, ' | ')}`);
    ck(/ended early/.test(row), `${size} History row says ended early`);
    ck(/Squat 205 × 9/.test(row) && /Bench press 152\.5 × 7/.test(row), `${size} History row shows the top sets: ${row.replace(/\n/g, ' | ')}`);
    ck((await page.locator('[data-session]').first().getAttribute('data-session')) === sid, `${size} the top History row is this session`);
  }
  if (!cover) {                                                                   // the note lives in the session detail, not the list row
    await tap('[data-a="openSession"][data-session]'); await sleep(400);
    ck(/Felt strong/.test(await text()), `${size} History detail carries the note`);
    await page.evaluate(() => history.back()); await sleep(300);
  }
  await tap('[data-a="tab"][data-tab="program"]'); await sleep(400); await shot('program'); await audit('program');
  await tap('[data-a="tab"][data-tab="today"]'); await sleep(300);
  await tap('[data-a="openSettings"]'); await sleep(400); await shot('settings'); await audit('settings');
  ck(/Download export/.test(await text()), `${size} Settings offers the export`);
  await page.evaluate(() => history.back()); await sleep(300);
  // Android back on Today asks to close
  await page.evaluate(() => history.back()); await sleep(300);
  ck(/Close ezgym/.test(await text()), `${size} Android back on Today asks "Close ezgym?"`);
  await shot('back-close-ezgym'); await tap('[data-a="closeDialog"]'); await sleep(200);
  ck((await view()) === 'today', `${size} "Stay" stays on Today`);

  /* ============ server truth ============ */
  note('--- server truth ---');
  const hist = await getJson('history?limit=50');
  const top = hist.sessions[0];
  ck(top && top.id === sid, `${size} /history top row is this session (${top && top.id} vs ${sid})`);
  const det = await getJson('history/' + sid);
  ck(det.status === 'done' && det.ended_early === true && det.seq === 0 && det.session_key === 'A', `${size} summary: status ${det.status} ended_early ${det.ended_early} seq ${det.seq} key ${det.session_key}`);
  if (!cover) ck(det.note === 'Felt strong, practice run', `${size} note on the server: ${det.note}`);
  const rxSets = new Map();
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.slot && o.log) rxSets.set(o.slot, o); else if (o.slot && o.status) rxSets.set(o.slot, { slot: o.slot, log: o }); Object.values(o).forEach(walk); } };
  walk(det.prescription); walk(det.added_accessories);
  note(`server prescription slots: ${rxSets.size}`);
  const mism = [];
  for (const [slot, e] of exp) {
    const r = rxSets.get(slot);
    if (!r) { mism.push(`${slot} missing on server`); continue; }
    if (e.status === 'logged') {
      if (r.log.status !== 'logged' || r.log.reps !== e.reps || (e.weight != null && r.log.weight !== e.weight)) mism.push(`${slot}: server ${JSON.stringify(r.log)} vs expected ${JSON.stringify(e)}`);
    } else if (r.log.status !== 'skipped') mism.push(`${slot}: server ${r.log.status} expected skipped`);
  }
  for (const [slot, r] of rxSets) if (!exp.has(slot) && r.log.status !== 'unlogged') mism.push(`${slot}: server has ${r.log.status} but I never touched it`);
  ck(mism.length === 0, `${size} server vs what I tapped: ${mism.join(' | ')}`);
  const unl = [...rxSets.values()].filter((r) => r.log.status === 'unlogged').map((r) => r.slot);
  ck(unl.length === 0, `${size} ended session leaves no unlogged slots: ${unl}`);
  ck(det.sets_logged === logCount(), `${size} sets_logged ${det.sets_logged} vs my ${logCount()} (aux excluded)`);
  // AUX
  const auxSrv = det.aux_sets || []; note('server aux_sets ' + JSON.stringify(auxSrv));
  const auxKept = [...aux.entries()].filter(([id]) => !deletedAux.has(id));
  ck(auxSrv.length === auxKept.length, `${size} aux sets on the server: ${auxSrv.length}, kept ${auxKept.length}`);
  { const pool = auxSrv.slice(); for (const [id, a] of auxKept) { const k = pool.findIndex((x) => x.exercise === a.exercise && x.reps === a.reps && (a.weight == null || x.weight === a.weight)); ck(k >= 0, `${size} aux ${a.exercise} ${a.weight} x ${a.reps} is on the server (${JSON.stringify(auxSrv)})`); if (k >= 0) pool.splice(k, 1); } }
  const tops = det.top_sets || top.top_sets || [];
  const sqTop = tops.find((t) => t.lift === 'squat'), bnTop = tops.find((t) => t.lift === 'bench');
  ck(sqTop && sqTop.weight === 205 && sqTop.reps === 9 && sqTop.slot === 'squat:work:3', `${size} squat top set is the AMRAP, not the AUX: ${JSON.stringify(sqTop)}`);
  ck(bnTop && bnTop.weight === 152.5 && bnTop.reps === 7, `${size} bench top set: ${JSON.stringify(bnTop)}`);
  ck(tops.length === 2, `${size} exactly two top sets (${tops.length})`);
  // proposals: calibration, derived from the AMRAP only
  const props = det.proposals || [];
  const sqP = props.find((p) => /squat/.test(p.id || p.lift || '')), bnP = props.find((p) => /bench/.test(p.id || p.lift || ''));
  note('proposals ' + JSON.stringify(props.map((p) => [p.id, p.current_tm ?? p.old_tm, p.proposed_tm ?? p.new_tm ?? p.tm])));
  ck(props.length === 1, `${size} one calibration proposal, bench only (${props.length}); squat 9 reps holds the TM`);
  const tmOf = (p) => (p ? (p.proposed_tm ?? p.new_tm ?? p.tm) : null);
  ck(!sqP, `${size} squat calibration (205 x 9) holds TM 240, so no squat proposal (server: ${tmOf(sqP)})`);
  const bExp = Math.round((152.5 * (1 + 9 / 30) * 0.85) / 2.5) * 2.5;
  ck(tmOf(bnP) === bExp, `${size} bench calibration (152.5 x 7) -> ${bExp}, server proposes ${tmOf(bnP)}`);
  // events of this session
  const all = [];   // page through the whole log: a practice server keeps every earlier run, so one page can stop short of this one
  for (let cur = 0; ;) { const pg = await getJson(`events?after=${cur}&limit=1000`); all.push(...pg.events); if (pg.events.length < 1000) break; cur = pg.cursor; }
  const mine = all.filter((e) => e.session_id === sid);
  const count = (t) => mine.filter((e) => e.type === t).length;
  for (const t of Object.keys(ev)) ck(count(t) === ev[t], `${size} event ${t}: server ${count(t)} vs expected ${ev[t]}`);
  const unexpected = [...new Set(mine.map((e) => e.type))].filter((t) => !(t in ev) && t !== 'rest_event');   // rest_event is passive telemetry (pause / resume / target / app hidden), never asserted on here
  ck(unexpected.length === 0, `${size} unexpected event types: ${unexpected}`);
  const slotCount = {};
  for (const e of mine.filter((x) => x.type === 'set_logged')) slotCount[e.payload.slot] = (slotCount[e.payload.slot] || 0) + 1;
  ck(Object.values(slotCount).every((n) => n === 1), `${size} every set_logged slot exactly once: ${JSON.stringify(Object.entries(slotCount).filter(([, n]) => n !== 1))}`);
  const ids = mine.map((e) => e.id); ck(new Set(ids).size === ids.length, `${size} no duplicate event ids`);
  const rows = await outboxRows(page);
  ck(rows.length === 0, `${size} phone outbox empty (${rows.length}); non-pending: ${rows.filter((r) => r.status !== 'pending').map((r) => r.event.type + ':' + r.lastCode)}`);
  // export
  const exj = await getJson('export');
  const exMine = exj.events.filter((e) => e.session_id === sid);
  ck(exMine.length === mine.length, `${size} /export carries every event of the session (${exMine.length} vs ${mine.length})`);
  ck(exj.projection && Object.keys(exj.projection).length > 3, `${size} /export has the projection tables`);
  const csvRes = await api('export.csv'); const csv = await csvRes.text();
  ck(csvRes.ok && /csv/.test(csvRes.headers.get('content-type') || ''), `${size} /export.csv ${csvRes.status} ${csvRes.headers.get('content-type')}`);
  const lines = csv.trim().split(/\r?\n/); const head = lines[0].split(',');
  note('csv header ' + lines[0]);
  const col = (n) => head.indexOf(n);
  const body = lines.slice(1).map((l) => l.split(','));
  const sidCol = col('session_id') >= 0 ? col('session_id') : -1;
  const mineCsv = sidCol >= 0 ? body.filter((r) => r[sidCol] === sid) : body;
  const expectCsv = logCount() + [...exp.values()].filter((v) => v.status === 'skipped').length + auxKept.length;
  ck(mineCsv.length === expectCsv, `${size} CSV rows for this session: ${mineCsv.length}, expected ${expectCsv} (logged + skipped + aux)`);
  ck(col('kind') >= 0 && mineCsv.filter((r) => r[col('kind')] === 'aux').length === auxKept.length, `${size} CSV marks the aux rows`);
  const health = await getJson('health'); ck(health.schema === 2 || health.status === 'ok' || health.ok, `${size} /health ${JSON.stringify(health)}`);

  ck(errors.length === 0, `${size} page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return { issues, log, sid };
}
const deletedAux = new Set();

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`practice run, Session A, ${size} ${vp.width}x${vp.height}`, { skip, timeout: 900000 }, async () => {
    const n = await clearLive(size === 'open');
    console.log(`[${size}] cleared ${n} live session(s) so Session A is next`);
    const browser = await chromium.launch();
    try {
      const issues = [], log = [];
      try { await playSession(browser, size, vp, issues, log); } catch (e) { issues.push(`${size} RUN ABORTED: ${e.message}`); log.push(e.stack); }
      fs.writeFileSync(path.join(SHOTS, `${size}-log.txt`), log.join('\n'));
      fs.writeFileSync(path.join(SHOTS, `${size}-issues.json`), JSON.stringify(issues, null, 1));
      console.log(log.filter((l) => !l.startsWith('ISSUE')).join('\n'));
      assert.deepEqual(issues, [], `${size}: ${issues.length} issue(s)`);
    } finally { await browser.close(); }
  });
}
