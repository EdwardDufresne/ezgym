// UX review rig core: page plumbing, in-page measurement and the floor definitions. states.cjs (the walk) builds on it.
//
// Geometry facts, taken from the app (src/app.css, src/ui/ring.js) and docs/design/design-system/README.md:
//   open  = 411 x 964 CSS px.   cover = 480 x 565, the app is told apart by window.innerHeight < 700.
//   Cover camera band = the BOTTOM 156 px of the cover screen (y 409..565, `cover-safe-h` 409); only x 12..206 may hold a control, and
//   only the ring's check / Back. (The brief says "top 156 px"; the build and the design system put it at the bottom. measure() reports
//   both so nothing is lost, the assertion follows the build.)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const harness = require('../harness.cjs');
const { seedHistory } = require('./seed.cjs');

const WEB = path.join(__dirname, '..', '..');
const API = path.join(WEB, '..', 'api');
const FIXTURES = path.join(API, 'tests', 'fixtures', 'programs');
const VIEWPORTS = { open: { width: 411, height: 964 }, cover: { width: 480, height: 565 } };
const BAND = { top: 409, bottom: 565, x0: 12, x1: 206 };
const REQUIRED_TAP = { open: 48, cover: 72 };

/* ------------------------------------------------------------------------------------------------ small helpers */
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function idb(p, fn, arg) {
  return p.evaluate(({ fnSrc, arg }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('ezgym');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const db = open.result; Promise.resolve(eval('(' + fnSrc + ')')(db, arg)).then((v) => { db.close(); resolve(v); }, reject); };
  }), { fnSrc: fn.toString(), arg });
}
const kvGet = (p, key) => idb(p, (db, k) => new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); }), key);
const kvPut = (p, key, val) => idb(p, (db, a) => new Promise((r) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(a.val, a.key); tx.oncomplete = () => r(); }), { key, val });
const outboxRows = (p) => idb(p, (db) => new Promise((r) => { const q = db.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => r(q.result); }));

const INIT = () => {
  window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(p); return true; };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
};

/* ------------------------------------------------------------------------------------------------ in-page measurement */
/** Runs in the page. Everything the floors need, for whatever is on screen right now. Pure DOM reads, nothing is changed. */
function measureInPage({ cover, band }) {
  const vw = innerWidth, vh = innerHeight, cs = (e) => getComputedStyle(e);
  const SEL = 'button, a[href], [role="button"], input, textarea, select, [tabindex]:not([tabindex="-1"])';
  const parse = (c) => {
    if (!c) return null;
    let m = c.match(/^rgba?\(([^)]+)\)$/);
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    m = c.match(/^color\(srgb ([^)]+)\)$/);
    if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; }
    return null;
  };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, bottom) => { const a = top[3]; return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1]; };
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const opacityOf = (el) => { let o = 1; for (let a = el; a && a.nodeType === 1; a = a.parentElement) o *= parseFloat(cs(a).opacity); return o; };
  /** the part of `r` that is really on screen: the viewport, and every clipping ancestor (the scroll area, the deck, the sheet). */
  const clipTo = (el, r) => {
    let x0 = Math.max(0, r.left), y0 = Math.max(0, r.top), x1 = Math.min(vw, r.right), y1 = Math.min(vh, r.bottom);
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = cs(a);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const b = a.getBoundingClientRect(); x0 = Math.max(x0, b.left); y0 = Math.max(y0, b.top); x1 = Math.min(x1, b.right); y1 = Math.min(y1, b.bottom); }
    }
    return { x0, y0, x1, y1, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  };
  const hidden = (el) => { for (let a = el; a && a.nodeType === 1; a = a.parentElement) { const s = cs(a); if (s.display === 'none' || s.visibility === 'hidden') return true; } return opacityOf(el) < 0.02; };
  const topIs = (el, cl) => {
    const t = document.elementsFromPoint((cl.x0 + cl.x1) / 2, (cl.y0 + cl.y1) / 2)[0];
    return !!t && (t === el || el.contains(t) || t.contains(el));
  };
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.className || el.tagName).toString().replace(/\s+/g, ' ').trim().slice(0, 40);
  const round = (n) => Math.round(n * 10) / 10;
  const inBandZone = (cl) => cl.x0 >= band.x0 - 0.5 && cl.x1 <= band.x1 + 0.5;
  const out = { viewport: { w: vw, h: vh }, interactive: [], skipped: { disabled: 0, occluded: 0, offscreen: 0, hidden: 0, partial: 0 }, mainNumbers: [],
    contrast: { tested: 0, fails: [], unresolved: [], disabledSkipped: 0 }, band: { hits: [], topHits: [] }, chalk: { count: 0, names: [] } };

  /* ---- interactive elements: button, a, [role=button], input, [tabindex]; only the innermost one of a nest (the one a finger lands on) */
  const seen = new Set();
  for (const el of document.querySelectorAll(SEL)) {
    if (el.querySelector(SEL)) continue;                       // a wrapper around a real control: the control is what counts
    if (hidden(el)) { out.skipped.hidden++; continue; }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) { out.skipped.hidden++; continue; }
    if (cs(el).pointerEvents === 'none') { out.skipped.disabled++; continue; }     // .dis / .pk-off: dimmed, inert, not a control right now
    const cl = clipTo(el, r);
    if (cl.w < 1 || cl.h < 1) { out.skipped.offscreen++; continue; }
    if (!topIs(el, cl)) { out.skipped.occluded++; continue; }  // behind a scrim / sheet
    const partial = cl.w < r.width - 1 || cl.h < r.height - 1;
    if (partial) out.skipped.partial++;
    const rec = { tag: el.tagName.toLowerCase(), name: name(el), x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height), partial,
      cls: (el.className && el.className.baseVal === undefined ? el.className : '').toString().slice(0, 50), vis: { y0: round(cl.y0), y1: round(cl.y1) } };
    out.interactive.push(rec);
    seen.add(el);
    if (cover && cl.y1 > band.top && cl.y0 < band.bottom) {
      const ok = !!el.closest('.band') && inBandZone(cl);
      if (!ok) out.band.hits.push({ kind: 'control', name: rec.name, x0: round(cl.x0), x1: round(cl.x1), y0: round(cl.y0), y1: round(cl.y1) });
    }
    if (cover && cl.y0 < 156) out.band.topHits.push({ kind: 'control', name: rec.name, y0: round(cl.y0), y1: round(cl.y1) });
  }

  /* ---- ring overlap: the ring's centre content (caption, AMRAP label, weight box) must never cross a set marker (dot / star) */
  {
    const marks = [...document.querySelectorAll('.ez-ring-set')].map((g) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const c of g.children) { if (c.classList.contains('ez-ring-hit')) continue; const r = c.getBoundingClientRect(); if (!r.width) continue; x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); }
      return { i: g.getAttribute('data-i'), x0, y0, x1, y1 };
    }).filter((m) => m.x1 > m.x0);
    const centreBox = [...document.querySelectorAll('div.abs')].find((d) => /^2[12]%/.test(d.style.inset || '') && !hidden(d));
    out.ringOverlap = [];
    if (centreBox && marks.length && !document.querySelector('.ez-sheet, .ez-scrim, .toast-wrap .ez-toast')) {
      const subs = [...centreBox.querySelectorAll('.caps, .wt-btn, [data-amrap-label]')].filter((e) => !hidden(e) && (e.textContent.trim() || e.classList.contains('wt-btn')));   // the timer is measured by its leaf text (a block's union box spans the corner gaps)
      for (const e of subs) {
        // text spans: use the text's own box (a block span is as wide as its parent)
        const rg = document.createRange(); rg.selectNodeContents(e);
        const r = e.classList.contains('wt-btn') ? e.getBoundingClientRect() : rg.getBoundingClientRect();
        if (!r.width) continue;
        for (const m of marks) { const cx = (m.x0 + m.x1) / 2, cy = (m.y0 + m.y1) / 2, rad = Math.min(m.x1 - m.x0, m.y1 - m.y0) / 2, rr = e.classList.contains('wt-btn') ? 12 : 0, dx = Math.max(r.left + rr - cx, 0, cx - (r.right - rr)), dy = Math.max(r.top + rr - cy, 0, cy - (r.bottom - rr)); if (Math.hypot(dx, dy) - rr < rad) out.ringOverlap.push({ name: name(e), mark: m.i }); }
      }
    }
  }

  /* ---- chalk: the primary style (--chalk #ece8dd, pressed #c9c4b6) on a visible control. --ink (#f4f2ec) is the same cream to the eye, so a control
   *      filled with it (the old active Resume disc, the Undo toast button, the sign-in pill) counts too; for the icon buttons it is the disc that is filled. */
  const chalkBg = new Set(['rgb(236, 232, 221)', 'rgb(201, 196, 182)', 'rgb(244, 242, 236)']);
  for (const el of document.querySelectorAll('.ez-btn, button, [role="button"], a, .ez-chip, .ez-tab, .ez-toast__act')) {
    if (hidden(el)) continue;
    const disc = el.querySelector(':scope > .ez-ibtn__disc');
    const INK = 'rgb(244, 242, 236)', selected = el.matches('.ez-chip, .ez-tab, [aria-selected="true"], [aria-pressed="true"], [aria-current]');   // a chosen tab / chip is a state, not a button
    const own = cs(el).backgroundColor, filled = (chalkBg.has(own) && !(own === INK && selected)) || (disc && chalkBg.has(cs(disc).backgroundColor));
    if (!filled) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cl = clipTo(el, r); if (cl.w < 1 || cl.h < 1 || !topIs(el, cl)) continue;
    out.chalk.count++; out.chalk.names.push(name(el));
  }

  /* ---- sync indicator vs rest chip: the pill / badge must never sit under (or over) the chip */
  out.syncOverlap = [];
  {
    const chip = document.querySelector('[data-rest-chip]');
    const syncEls = [...document.querySelectorAll('.sync-pill, [data-sync-dot]')].filter((e) => !hidden(e));
    if (chip && !hidden(chip)) {
      const c = chip.getBoundingClientRect();
      for (const e of syncEls) { const r = e.getBoundingClientRect(); if (r.width && r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top) out.syncOverlap.push({ name: name(e) }); }
    }
  }

  /* ---- main numbers: weight / reps / rest / next set on workout screens, the big number on cards and results */
  const addNum = (role, el) => {
    if (!el || hidden(el)) return;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
    const cl = clipTo(el, r); if (cl.w < 1 || cl.h < 1) return;
    if (cs(el).pointerEvents === 'none' && opacityOf(el) < 0.9) return;
    out.mainNumbers.push({ role, text: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 24), fontSize: round(parseFloat(cs(el).fontSize)) });
  };
  const wt = document.querySelector('[data-weight].num-hero, [data-weight] .num-xl');
  if (wt && !wt.closest('.is-next')) {
    addNum('weight', wt);
    const centre = (wt.closest('[data-weight]').parentElement || document.body);
    for (const n of centre.querySelectorAll('.ez-num')) if (n !== wt && !wt.contains(n) ) addNum('reps', n);
  }
  // the rest chip above the ring (digits read at 1 m: elapsed, and the overtime once it is READY)
  addNum('rest', document.querySelector('[data-rest-chip] [data-rc="elapsed"]'));
  addNum('rest', document.querySelector('[data-rest-chip].is-over [data-rc="over"]'));
  for (const n of document.querySelectorAll('.ez-card .ez-num')) addNum('card', n);
  addNum('amrap-target', document.querySelector('[data-amrap-target]'));       // "beat N" in the ring centre (open and cover)
  for (const n of document.querySelectorAll('.cp-res .ez-num.num-lg, .cp-res .ez-num.num-md')) addNum('result', n);

  /* ---- text contrast: every visible text node, colour vs the background it really sits on */
  const seenC = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const p = n.parentElement;
    if (!p || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(p.tagName) || hidden(p)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const rects = [...rg.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
    if (!rects.length) continue;
    const q = rects[0], cl = clipTo(p, q);
    if (cl.w < 1 || cl.h < 1) continue;
    const t = document.elementsFromPoint((cl.x0 + cl.x1) / 2, (cl.y0 + cl.y1) / 2)[0];
    if (!t || !(t === p || p.contains(t) || t.contains(p))) continue;          // under a scrim / sheet
    const s = cs(p), fsz = parseFloat(s.fontSize);
    if (!(fsz >= 1)) continue;
    if (cover && cl.y1 > band.top && cl.y0 < band.bottom && !(p.closest('.band') && inBandZone(cl))) out.band.hits.push({ kind: 'text', name: text.slice(0, 40), x0: round(cl.x0), x1: round(cl.x1), y0: round(cl.y0), y1: round(cl.y1) });
    if (cover && cl.y0 < 156) out.band.topHits.push({ kind: 'text', name: text.slice(0, 40), y0: round(cl.y0), y1: round(cl.y1) });
    const op = opacityOf(p);
    if (cs(p).pointerEvents === 'none' && op < 0.9) { out.contrast.disabledSkipped++; continue; }   // inert and dimmed (.dis, .pk-off): inactive UI
    const isSvg = p instanceof SVGElement;
    let fg = parse(isSvg ? s.fill : s.color);
    if (!fg) { out.contrast.unresolved.push({ text: text.slice(0, 30), why: 'colour not parsed: ' + (isSvg ? s.fill : s.color) }); continue; }
    // background: composite the translucent layers over the first opaque one, walking up from the text
    const layers = []; let base = null, unresolved = null;
    for (let a = p; a && a.nodeType === 1; a = a.parentElement) {
      const as = cs(a);
      const bg = parse(as.backgroundColor);
      if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 0.999) { base = bg; break; } }
      if (as.backgroundImage && as.backgroundImage !== 'none') { unresolved = 'background-image on ' + (a.className && a.className.baseVal === undefined ? a.className : a.tagName); break; }
    }
    if (unresolved) { out.contrast.unresolved.push({ text: text.slice(0, 30), why: unresolved }); continue; }
    if (!base) base = [0, 0, 0, 1];
    let bgc = base;
    for (let i = layers.length - 1; i >= 0; i--) if (layers[i] !== base) bgc = over(layers[i], bgc);
    fg = [fg[0], fg[1], fg[2], fg[3] * op];
    const fgc = over(fg, bgc);
    const cr = ratio(fgc, bgc);
    out.contrast.tested++;
    if (cr < 4.5) {
      const key = text.slice(0, 30) + hex(fgc) + hex(bgc);
      if (seenC.has(key)) continue; seenC.add(key);
      out.contrast.fails.push({ text: text.slice(0, 40), fg: hex(fgc), bg: hex(bgc), ratio: Math.round(cr * 100) / 100, fontSize: round(fsz), where: (p.closest('[class]') || p).className.toString().slice(0, 40) });
    }
  }
  return out;
}

async function measure(page, size) {
  return page.evaluate(measureInPage, { cover: size === 'cover', band: BAND });
}

/* ------------------------------------------------------------------------------------------------ the floors */
/** The thresholds (see ux-floors.test.cjs for how they were chosen). Font floors in rendered CSS px, per size. */
const FONT_FLOOR = {
  open: { weight: 40, reps: 28, rest: 28, card: 28, result: 28, 'amrap-target': 28 },
  cover: { weight: 40, reps: 28, rest: 28, card: 28, result: 28, 'amrap-target': 28 },
};
const CONTRAST_FLOOR = 4.5;

/** Failures for one measured state: [{ floor, element, measured, required }]. */
function evaluate(m, size) {
  const f = [], need = REQUIRED_TAP[size];
  for (const e of m.interactive) {
    if (e.partial) continue;
    const small = Math.min(e.w, e.h);
    if (small < need - 0.5) f.push({ floor: 'tap-target', element: `${e.tag} "${e.name}"`, measured: `${Math.round(e.w)}x${Math.round(e.h)}`, required: `>= ${need}x${need}` });
  }
  for (const n of m.mainNumbers) {
    const need2 = FONT_FLOOR[size][n.role];
    if (need2 && n.fontSize < need2 - 0.01) f.push({ floor: 'font-size', element: `${n.role} "${n.text}"`, measured: `${n.fontSize}px`, required: `>= ${need2}px` });
  }
  for (const c of m.contrast.fails) f.push({ floor: 'contrast', element: `"${c.text}" (${c.fontSize}px, ${c.fg} on ${c.bg})`, measured: `${c.ratio}:1`, required: `>= ${CONTRAST_FLOOR}:1` });
  if (size === 'cover' && m.band.hits.length) {
    const b = m.band.hits, y0 = Math.min(...b.map((x) => x.y0)), y1 = Math.max(...b.map((x) => x.y1));
    f.push({ floor: 'camera-band', element: `${b.length} item${b.length > 1 ? 's' : ''} in the band, e.g. ${b.slice(0, 3).map((x) => `${x.kind} "${x.name}"`).join(', ')}`, measured: `y ${y0}-${y1}`, required: `nothing in y ${BAND.top}-${BAND.bottom} (except ring check/Back, x ${BAND.x0}-${BAND.x1})` });
  }
  for (const o of m.ringOverlap || []) f.push({ floor: 'ring-overlap', element: `"${o.name}" over ring marker ${o.mark}`, measured: 'boxes intersect', required: 'ring centre content clear of every set marker' });
  for (const o of m.syncOverlap || []) f.push({ floor: 'sync-overlap', element: `"${o.name}" over the rest chip`, measured: 'boxes intersect', required: 'the sync indicator clear of the rest chip' });
  if (m.chalk.count > 1) f.push({ floor: 'one-chalk', element: m.chalk.names.map((x) => `"${x}"`).join(', '), measured: `${m.chalk.count} chalk controls`, required: '<= 1' });
  return f;
}

/* ------------------------------------------------------------------------------------------------ rig / page plumbing */
function bigProgram() {
  // newborn_531 with three very long accessory names, for the long-name states. Written next to the other temp files, never in the repo.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ezgym-ux-prog-'));
  let t = fs.readFileSync(path.join(API, 'programs', 'newborn_531.toml'), 'utf8');
  t = t.replace('name = "Pulley face pull"\nsets = 5', 'name = "Single-arm incline chest-supported PowerBlock row, neutral grip"\nsets = 5')
    .replace('name = "One-arm PowerBlock row"\nsets = 5', 'name = "Pulley face pull to external rotation with a pause at the top"\nsets = 5')
    .replace('name = "PowerBlock lateral raise"\nsets = 3', 'name = "Seated leaning PowerBlock lateral raise, slow negatives"\nsets = 3');
  fs.writeFileSync(path.join(dir, 'long.toml'), t);
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'ezgym-ux-empty-'));
  return { file: path.join(dir, 'long.toml'), empty };
}

async function openApp(page, rig, ready = '[data-a="start"], [data-a="resumeWorkout"], [data-a="retryLoad"], [data-waiting]') {
  await page.goto(rig.url);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  if (ready) await until(() => page.locator(ready).count(), 'app content');
}

/** A scenario owns a rig + browser context; `fn(ctx)` navigates and reports states through ctx.state(). */
async function scenario(name, { size, onState, onMissing, rigOpts = {}, init = INIT, seed = null, ready }, fn) {
  const vp = VIEWPORTS[size];
  const rig = await harness.start({ webDir: WEB, ...rigOpts });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: +process.env.DSF || 1 });
  const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const reported = [];
  const api = {
    page, rig, ctx, size, vp, cover: size === 'cover', errors,
    async state(screen, state, o = {}) {
      await page.waitForTimeout(o.wait == null ? 380 : o.wait);     // 320 ms is the longest app animation
      reported.push(`${screen}/${state}`);
      await onState({ page, rig, size, vp, screen, state, workout: !!o.workout, notes: o.notes || '', floors: o.floors !== false });
    },
    missing(screen, state, reason, o = {}) { reported.push(`${screen}/${state}`); onMissing({ size, screen, state, workout: !!o.workout, reason }); },
    click: (a, extra = '') => page.locator(`[data-a="${a}"]${extra}`).first().click(),
    text: () => page.locator('#app').innerText(),
    view: () => page.evaluate(() => document.getElementById('app').dataset.view),
    screen: () => page.evaluate(() => document.getElementById('app').dataset.screen),
    open: (r) => openApp(page, rig, r === undefined ? ready : r),
    back: async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(300); },
  };
  try {
    if (seed) await seed(rig);
    await fn(api);
  } catch (e) {
    onMissing({ size, screen: name, state: 'scenario aborted', workout: false, reason: `scenario "${name}" stopped after [${reported.slice(-1)[0] || 'start'}]: ${String(e && e.message || e).split('\n')[0].slice(0, 300)}` });
    try { await page.screenshot({ path: path.join(os.tmpdir(), `ux-abort-${name}-${size}.png`) }); } catch { /* best effort */ }
  } finally {
    await browser.close(); await rig.stop();
  }
  return { errors, reported };
}

module.exports = { VIEWPORTS, BAND, REQUIRED_TAP, FONT_FLOOR, CONTRAST_FLOOR, WEB, API, FIXTURES, until, sleep, idb, kvGet, kvPut, outboxRows, INIT, measure, evaluate, scenario, openApp, bigProgram, seedHistory, harness, crypto };
