// End-to-end: the features working together, in Chromium against the REAL api (uvicorn, temp DB), at both Razr sizes.
// Run:  node --test web/e2e/integration.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// One walk per size, with two sessions already logged 100 s apart (so the server has suggestions to show):
//   Today (proposals + suggestions) -> start a workout, end it -> Workout complete (suggestions listed) -> History:
//   correct the squat AMRAP of the oldest session -> the server's e1RM and TM proposal move -> Today shows the new
//   proposal -> Program: the squat chart and the block's "Lifted" line show the corrected result -> Settings: a rest
//   target, a plate count and a Home Assistant toggle -> the next session (and /sessions/next) carry the new settings.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const crypto = require('crypto');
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

/** Two finished sessions (A then B) with every set logged 100 s after the previous one; lateral raise at the top of its range. Returns their ids. */
async function seed(api) {
  const ids = [];
  for (let day = 0; day < 2; day++) {
    const nxt = await (await fetch(api + 'sessions/next')).json();
    const sid = crypto.randomUUID(); ids.push(sid);
    let t = Date.UTC(2026, 10, 18 + day, 9, 0, 0);
    const at = () => new Date((t += 100000)).toISOString();
    const evs = [{ id: crypto.randomUUID(), type: 'session_started', at: at(), session_id: sid, payload: { seq: nxt.seq, session_key: nxt.session_key } }];
    for (const l of nxt.lifts) for (const s of l.sets) evs.push({ id: crypto.randomUUID(), type: 'set_logged', at: at(), session_id: sid, payload: { slot: s.slot, reps: s.reps, weight: s.weight } });
    for (const a of nxt.accessories) for (const slot of a.slots) evs.push({ id: crypto.randomUUID(), type: 'set_logged', at: at(), session_id: sid, payload: { slot, reps: a.key === 'lateral_raise' ? 20 : a.reps, weight: 15 } });
    evs.push({ id: crypto.randomUUID(), type: 'session_ended', at: at(), session_id: sid, payload: {} });
    const r = await (await fetch(api + 'events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: evs }) })).json();
    assert.ok(r.results.every((x) => x.status === 'accepted'), JSON.stringify(r.results.filter((x) => x.status !== 'accepted')));
  }
  return ids;
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`features together: workout, history correction, program, settings, next session, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const cover = vp.height < 700;
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      navigator.vibrate = () => true;
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const s = new EventTarget(); s.release = async () => s.dispatchEvent(new Event('release')); return s; } } });
    });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-int-${name}.png`) });
    const click = (a, extra = '') => page.locator(`[data-a="${a}"]${extra}`).first().click();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const text = () => page.locator('#app').innerText();
    const state = async () => (await fetch(rig.apiUrl + 'state')).json();
    const events = async () => (await (await fetch(rig.apiUrl + 'events?limit=1000')).json()).events;
    const back = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(250); };
    const tab = async (name) => { await click('tab', `[data-tab="${name}"]`); await until(async () => (await view()) === name, name + ' tab'); await page.waitForTimeout(250); };
    /** Click that survives a re-render under the pointer (a state refresh can redraw the screen mid-click). */
    const tap = async (sel) => { for (let i = 0; i < 4; i++) { try { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded({ timeout: 2000 }); await l.click({ timeout: 3000 }); return; } catch (e) { if (i === 3) throw e; await page.waitForTimeout(200); } } };
    /** Tap targets (72 cover / 48 open) and the camera band: only the band's check / Back may sit below y 409 on the cover. */
    const audit = async (label) => {
      const bad = await page.evaluate((cv) => {
        const out = [];
        const sel = '.ez-btn, .ez-ibtn__disc, .ez-step__btn, .ez-tab, .ez-opt, .ez-row, .ez-chip--tap, .hd-set, .ez-tl__item';
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const sc = el.closest('.screen');
          if (sc) { const s = sc.getBoundingClientRect(); if (r.bottom <= s.top + 1 || r.top >= s.bottom - 1) continue; }   // scrolled out of view
          const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 24);
          const min = cv ? 72 : 48;
          if (Math.min(r.width, r.height) < min - 0.5 && !el.closest('.ez-sheet__head') && !el.closest('.ez-toast')) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)} under ${min}`);
          if (cv && r.bottom > 409 && !el.closest('.ez-scrim')) {
            const clipped = sc && sc.getBoundingClientRect().bottom <= 409.5;
            if (!clipped && !(el.closest('.band') && r.left >= 11.5 && r.right <= 206.5)) out.push(`${name}: in the camera band at ${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)}`);
          }
        }
        const sc = document.querySelector('.screen'); if (sc && sc.scrollWidth > sc.clientWidth + 1) out.push('horizontal scroll');
        return out;
      }, cover);
      assert.deepEqual(bad, [], `${label}: tap targets / camera band`);
    };

    try {
      const [sidA] = await seed(rig.apiUrl);
      const st0 = await state();
      const total = st0.pending_proposals.length + st0.pending_suggestions.length;
      assert.ok(st0.pending_suggestions.some((s) => s.kind === 'rest') && st0.pending_suggestions.some((s) => s.kind === 'accessory'), 'server derived rest and accessory suggestions');
      const squat0 = st0.pending_proposals.find((p) => p.lift === 'squat');
      assert.ok(squat0, 'a squat TM proposal exists');

      // ---- Today: proposals and suggestions together ----
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      if (cover) { assert.match(await text(), new RegExp(`Review ${total} proposals`)); await click('reviewOpen'); }
      await until(() => page.locator('[data-review]').count(), 'review rows');
      await shot('01-today'); await audit('today');

      // ---- a workout, ended early -> Workout complete lists what is still pending ----
      await click('start'); await click('openCard');
      await page.waitForTimeout(450); await click('complete'); await page.waitForTimeout(450);
      await click('cards'); await click('endAsk');
      await page.locator('[data-ok="end"]').click();
      await until(async () => (await view()) === 'complete', 'complete');
      await until(async () => /Synced\./.test(await text()), 'synced');
      await until(() => page.locator('[data-proposal-list]').count(), 'pending items listed on Complete');
      const srv1 = await state();
      assert.equal(await page.locator('[data-proposal]').count(), srv1.pending_proposals.length + srv1.pending_suggestions.length, 'Complete lists what the server still has pending');
      await page.waitForTimeout(300); await shot('02-complete'); await audit('complete');
      await click('finishDone');
      await until(async () => (await view()) === 'today', 'today');
      assert.equal((await state()).completed_sessions, 3);

      // ---- History: three sessions, correct the oldest one's squat AMRAP (calibration) set ----
      await tab('history');
      await until(() => page.locator('[data-session]').count().then((n) => n === 3), 'three sessions in History');
      await shot('03-history'); await audit('history list');
      const before = (await (await fetch(rig.apiUrl + 'program/lifts/squat')).json()).points.find((p) => p.session_id === sidA);
      await tap(`[data-session="${sidA}"]`);
      await until(() => page.locator('[data-row="squat:work:3"]').count(), 'detail rows');
      await tap('[data-row="squat:work:3"]');
      await until(() => page.locator('.hd-edit').count(), 'editor');
      await shot('04-editor'); await audit('editor');
      for (let i = 0; i < 3; i++) await page.locator('[data-a="hreps"] .ez-step__btn').nth(1).click();
      await click('hdSave');
      await until(() => page.locator('.hd-edit').count().then((n) => n === 0), 'editor closed');
      const after = await until(async () => {
        const p = (await (await fetch(rig.apiUrl + 'program/lifts/squat')).json()).points.find((x) => x.session_id === sidA);
        return p && p.reps === before.reps + 3 ? p : null;
      }, 'server recomputed the squat result');
      assert.ok(after.e1rm > before.e1rm, `e1RM moved ${before.e1rm} -> ${after.e1rm}`);
      const squat1 = (await state()).pending_proposals.find((p) => p.lift === 'squat');
      assert.notEqual(squat1.proposed_tm, squat0.proposed_tm, `the squat proposal follows the correction (${squat0.proposed_tm} -> ${squat1.proposed_tm})`);
      await shot('05-detail-corrected');
      await back();
      if ((await view()) === 'historyDetail') await back();

      // ---- Today shows the new proposal ----
      await tab('today');
      if (cover && (await page.locator('[data-review]').count()) === 0) await click('reviewOpen').catch(() => {});
      await until(async () => (await text()).includes(String(squat1.proposed_tm)) || (await page.locator('[data-review]').count()) > 0, 'Today shows proposals');
      await shot('06-today-after-correction');

      // ---- Program: the squat chart and the block's Lifted line carry the corrected result ----
      await tab('program');
      await page.waitForTimeout(300);
      await shot('07-program'); await audit('program root');
      await tap('[data-a="progBlock"][data-key="leader_1"]');
      await until(() => page.locator('[data-a="progOpen"]').count(), 'block sessions');
      await tap('[data-a="progOpen"][data-seq="0"]');
      await until(() => page.locator('.pg-exp').count(), 'session open');
      assert.match(await page.locator('.pg-exp').innerText(), new RegExp(`${after.reps}\\b`), 'the corrected reps show in the block');
      assert.ok((await page.locator('.pg-exp').innerText()).includes(String(Math.round(after.e1rm * 100) / 100)), 'the corrected e1RM shows in the block');
      await shot('08-program-block'); await audit('program block');
      await back(); await back();
      assert.equal(await view(), 'program');
      if (cover) await click('progCv');
      await tap('[data-a="progLift"][data-lift="squat"]');
      await until(() => page.locator('[data-chart]').count(), 'chart');
      const label = await page.locator('[data-chart] svg').getAttribute('aria-label');
      assert.ok(label.includes(String(Math.round(after.e1rm * 100) / 100)), `the chart carries the corrected e1RM (${label})`);
      await shot('09-program-lift'); await audit('program lift');
      await back(); if (cover) await back();
      await back(); await until(async () => (await view()) === 'today', 'today again');

      // ---- Settings: rest target, plates, Home Assistant, in one screen ----
      const s0 = (await state()).settings;
      await click('openSettings');
      await until(async () => (await view()) === 'settings', 'settings');
      await page.waitForTimeout(400);
      await shot('10-settings'); await audit('settings');
      assert.match(await text(), /Home Assistant/i);
      await tap('[data-k="rest:deadlift:work"] .ez-step__btn:last-child');
      await tap('[data-k="plate:45"] .ez-step__btn:first-child');
      await tap('[data-a="toggleHaStart"]');
      const p45 = (s) => s.plate_inventory.find((p) => p.plate === 45).count;
      const s1 = await until(async () => {
        const s = (await state()).settings;
        return s.rest_targets['deadlift:work'] !== s0.rest_targets['deadlift:work'] && s.ha_hooks.start === false && p45(s) !== p45(s0) ? s : null;
      }, 'settings reached the server');
      assert.equal(s1.rest_targets['deadlift:work'], s0.rest_targets['deadlift:work'] + 15);
      assert.equal(s1.ha_hooks.rest, true, 'the other hooks stay on');
      await shot('11-settings-changed');
      await back(); await until(async () => (await view()) === 'today', 'today after settings');

      // ---- the next session reflects them ----
      const nxt = await (await fetch(rig.apiUrl + 'sessions/next')).json();
      assert.equal(nxt.settings.rest_targets['deadlift:work'], s1.rest_targets['deadlift:work']);
      assert.equal(nxt.plates.inventory.find((p) => p.plate === 45).count, p45(s1));
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('start');
      await until(() => page.locator('[data-a="openCard"]').count(), 'cards');
      const w = await page.evaluate(() => new Promise((res) => { const q = indexedDB.open('ezgym'); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('workout'); g.onsuccess = () => res(g.result); }; }));
      assert.equal(w.rx.settings.rest_targets['deadlift:work'], s1.rest_targets['deadlift:work'], 'the workout carries the new rest target');
      assert.equal(w.rx.session_key, 'B');
      await shot('12-next-session'); await audit('next session cards');
      assert.ok((await events()).some((e) => e.type === 'settings_changed' && e.payload.changes.ha_hooks), 'HA toggle is an event');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await rig.stop(); }
  });
}
