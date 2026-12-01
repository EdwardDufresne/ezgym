// End-to-end: the whole workout UI in Chromium against the REAL api (uvicorn, temp DB), at both Razr sizes.
// Run:  node --test web/e2e/workout.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// Per size: Start -> every squat and bench set (AMRAP beaten) -> + Set / swap / undo / add accessory -> lateral raise ->
// Workout complete -> Done -> the server shows session 1 done and calibration TM proposals -> review on Today.
// Plus: offline mid-workout then reconnect (every event once, none rejected), reload mid-rest keeps the timer and set.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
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
  test(`workout UI end to end, ${size} screen ${vp.width}x${vp.height}`, async (t) => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    let page = await ctx.newPage(); await page.addInitScript(INIT);
    const errors = [];
    const hook = (p) => { p.on('pageerror', (e) => errors.push(e.message)); };
    hook(page);
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-${name}.png`) });
    const serverEvents = async () => (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events || [];
    const serverState = async () => (await fetch(rig.apiUrl + 'state')).json();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const pending = async () => (await outboxRows(page)).filter((e) => e.status === 'pending').length;
    const curSlot = async () => { const w = await kvGet(page, 'workout'); const c = w.cards[w.focus]; return c.steps[c.cur].slot || c.steps[c.cur].id; };
    const logged = async () => { const w = await kvGet(page, 'workout'); return Object.values(w.cards.map((c) => Object.keys(c.log).length)).reduce((a, b) => a + b, 0); };
    const open = async () => { await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1'); };
    const tap = async (a) => { if (a === 'complete') await page.waitForTimeout(450);   // a second Complete inside 400 ms is a double tap and is ignored
      const n = await logged(); const s = await curSlot().catch(() => null); await click(a); await until(async () => (await logged()) !== n || (await curSlot().catch(() => null)) !== s || (await screen()) === 'cards', 'persisted ' + a); };
    /** On the cover the plate chips are the only loading shown: every plate must be on screen and add up to the set's weight. */
    const platesAddUp = async (slot) => {
      if (vp.height >= 700 || !/^(squat|bench):/.test(slot)) return;
      const w = await kvGet(page, 'workout'), c = w.cards[w.focus], weight = c.draft.weight;
      const panel = page.locator('[data-a="none"] .ez-plates, .abs .ez-plates').first();
      const chips = await page.evaluate(() => [...document.querySelectorAll('.ez-plates .ez-pp')].map((e) => { const r = e.getBoundingClientRect(); return { t: parseFloat(e.textContent), l: r.left, r: r.right, top: r.top, b: r.bottom }; }));
      void panel;
      if (!chips.length) { assert.ok(weight <= 45, `no plates for ${weight}`); return; }
      const sum = chips.reduce((a, x) => a + x.t, 0) * 2 + 45;
      assert.equal(sum, weight, `${slot}: plate chips add up to ${weight}`);
      for (const x of chips) assert.ok(x.l >= 314 && x.r <= 473 && x.b <= 306 && x.top >= 198, `${slot}: plate ${x.t} fully inside the plate panel [${chips.map((y) => y.t).join(" ")} for ${weight}] (${Math.round(x.l)}-${Math.round(x.r)} x ${Math.round(x.top)}-${Math.round(x.b)})`);
    };
    /** Log the card on screen to its end; the AMRAP set gets +7 reps. */
    async function logCard(stopAt) {
      const start = (await kvGet(page, 'workout')).focus;
      for (let g = 0; g < 60; g++) {
        if ((await screen()) !== 'ring') return;
        if ((await kvGet(page, 'workout')).focus !== start) return;     // the lift is finished: the ring has moved on to the next lift
        const slot = await curSlot();
        if (slot === stopAt) return;
        await platesAddUp(slot);
        if (/^(squat|bench):work:3$/.test(slot)) for (let i = 0; i < 7; i++) await page.locator('[data-a="reps"] .ez-step__btn').nth(1).click();
        await tap('complete');
      }
      throw new Error('card did not finish');
    }

    /** Tap targets (56/48 open, 72 cover) and the camera band: only the check and Back may sit in the bottom-left zone x 12-206. */
    const audit = async (label) => {
      const bad = await page.evaluate((cover) => {
        const out = [];
        const sel = '.ez-btn, .ez-ibtn__disc, .ez-step__btn, .ez-tab, .ez-opt, .ez-chip--tap, .ez-toast__act';
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
          let a = el; while (a && a !== document.body) { if (getComputedStyle(a).opacity === '0') break; a = a.parentElement; }
          const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 24);
          const min = cover ? 72 : 48;
          const small = Math.min(r.width, r.height) < min - 0.5;
          const toast = el.closest('.ez-toast') && !el.classList.contains('ez-toast__act');
          if (small && !toast && !el.closest('.ez-sheet__head') ) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)} under ${min}`);
          if (cover && r.bottom > 409 && !el.closest('.ez-scrim')) {
            const inZone = r.left >= 12 - 0.5 && r.right <= 206 + 0.5;
            const ok = el.closest('.band') || el.closest('.ez-dialog') && false;
            if (!inZone || !ok) out.push(`${name}: in the camera band at ${Math.round(r.left)}-${Math.round(r.right)} x ${Math.round(r.top)}-${Math.round(r.bottom)}`);
          }
        }
        return out;
      }, vp.height < 700);
      assert.deepEqual(bad, [], `${label}: tap targets / camera band`);
    };

    try {
      await open();
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await shot('01-today'); await audit('today');
      assert.match(await page.locator('#app').innerText(), /Session A/);

      // ---- start: the cards ----
      await click('start');
      await until(async () => (await screen()) === 'cards', 'cards');
      await shot('02-cards-squat'); await audit('cards');
      // swipe the deck with the finger (mouse drag): one card to the left, then back
      const dragY = vp.height < 700 ? 200 : 360;
      const drag = async (x0, x1) => { await page.mouse.move(x0, dragY); await page.mouse.down(); await page.mouse.move((x0 + x1) / 2, dragY, { steps: 4 }); await page.mouse.move(x1, dragY, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(500); };
      const focus = async () => (await kvGet(page, 'workout')).focus;
      await drag(330, 120); assert.equal(await focus(), 1, 'swipe left moves to the next card');
      await drag(120, 330); assert.equal(await focus(), 0, 'swipe right moves back');
      await drag(120, 330); assert.equal(await focus(), 0, 'the first card rubber-bands and stays');
      await click('next'); await page.waitForTimeout(350); await shot('03-cards-bench');
      await click('next'); await click('next'); await page.waitForTimeout(350); await shot('04-cards-add-accessory');
      await click('prev'); await click('prev'); await click('prev'); await page.waitForTimeout(350);

      // ---- squat: every set ----
      await click('openCard');
      await until(async () => (await screen()) === 'ring', 'ring');
      await shot('05-ring-empty-bar'); await audit('ring');
      await tap('complete'); await tap('complete');
      await page.waitForTimeout(1200);
      await shot('06-ring-rest');
      // reload mid-rest keeps the set and the timer
      const centreText = () => page.evaluate(() => document.querySelector('[data-weight]').closest('[data-weight]').parentElement.innerText.replace(/\s+/g, ' ').trim());
      const nextBefore = await centreText();
      const t1 = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText();
      assert.ok(/\d/.test(nextBefore) && await page.locator('[data-rest-chip]').count() === 1, 'the next set is the screen, the rest is a chip: ' + nextBefore);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      assert.equal(await view(), 'workout'); assert.equal(await screen(), 'ring');
      assert.equal(await centreText(), nextBefore, 'same set after reload');
      const sec = (x) => { const [m, s] = x.split(':').map(Number); return m * 60 + s; };
      const t2 = await page.locator('[data-rest-chip] [data-rc="elapsed"]').innerText();
      assert.ok(sec(t2) >= sec(t1) && sec(t2) - sec(t1) < 15, `timer continued ${t1} -> ${t2}`);
      // the rest timer is a hero number on the cards too (and Print is not in the in-workout header)
      await click('cards'); await until(async () => (await screen()) === 'cards', 'cards mid-rest');
      const chip = page.locator('[data-rest-chip]').first();
      assert.match((await chip.innerText()).replace(/\s+/g, ' '), /^(REST|Rest) \d:\d\d/i, 'rest shows on the cards, in the ring\'s own chip');
      assert.ok(parseFloat(await chip.locator('[data-rc="elapsed"]').evaluate((e) => getComputedStyle(e).fontSize)) >= 28, 'rest on the cards is 28 px or larger');
      assert.equal(await page.locator('[data-a="openPrint"]').count(), 0, 'no Print button while a workout runs');
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'ring after the cards check');

      // ---- offline mid-workout ----
      await ctx.setOffline(true);
      await tap('complete');                                    // warm-up 3
      await tap('complete');                                    // work 1
      await until(async () => (await pending()) >= 2, 'queued offline');
      // a rest is running here, so the chip owns the pill's slot: the state is said in the header (open) or as the small count badge (cover)
      const syncSaid = () => page.evaluate(() => { const e = document.querySelector('.sync-pill'); if (e) return e.innerText; const d = document.querySelector('[data-sync-dot]'); if (d) return d.getAttribute('aria-label'); const m = document.querySelector('.wk-head .mid'); return m ? m.innerText : ''; });
      await until(async () => /not synced/i.test(await syncSaid()), 'not synced said on the ring');
      await shot('07-ring-offline');
      await ctx.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await until(async () => (await pending()) === 0, 'drained after reconnect');
      assert.equal((await serverEvents()).filter((e) => e.type === 'set_logged').length, 4);

      // ---- + Set, swap-free squat ----
      await tap('complete'); await tap('complete');             // work 1, work 2
      for (let i = 0; i < 7; i++) await page.locator('[data-a="reps"] .ez-step__btn').nth(1).click();
      await page.waitForTimeout(100); await shot('08-ring-amrap');
      await click('addSet'); await page.waitForTimeout(200);
      await shot('09-ring-aux-added');
      await tap('complete');                                    // the AMRAP set itself (12 reps)
      // continue to the squat FSL, then correct the previous set by tapping its dot
      await logCard('squat:supplemental:1');
      { const w0 = await kvGet(page, 'workout'); await page.locator(`.ez-ring-set[data-i="${w0.cards[w0.focus].cur - 1}"]`).click(); }   // tap the previous set's ring dot
      await page.waitForTimeout(200); await shot('10-ring-correcting'); await audit('ring correcting');
      await click('cancelEdit');                                // dot + Cancel leaves it alone
      await page.locator('.ez-ring-set[data-i="6"]').click(); // tapping a ring dot opens that set (the AMRAP set) for correcting
      await page.locator('[data-a="reps"] .ez-step__btn').nth(0).click();
      await tap('complete');
      assert.equal(await curSlot(), 'squat:supplemental:1');
      await logCard();                                          // rest of squat incl. the AUX set and the rows
      // U32: the last squat set opens the bench ring in place, the rest timer carries on and names the lift
      await until(async () => (await screen()) === 'ring' && (await kvGet(page, 'workout')).focus === 1, 'bench ring straight after squat');
      assert.match((await kvGet(page, 'workout')).cards[1].name, /bench/i, 'the focused card is the bench');
      assert.match(await centreText(), /(EMPTY BAR|BAR|WARM-UP 1|WARM 1)/i, 'the rest left over from squat sits on the bench ring\'s first set');
      assert.equal(await page.locator('[data-rest-chip] [data-rc="elapsed"]').count(), 1, 'the rest timer carries on');
      await shot('11-ring-bench-opens-after-squat'); await audit('ring after the lift hand-over');
      // the deck is one tap away (Cards) and bench is the centred card
      await click('cards'); await until(async () => (await screen()) === 'cards', 'cards after squat');
      await shot('11-cards-squat-done');
      assert.equal((await kvGet(page, 'workout')).focus, 1);
      assert.equal(await page.evaluate(() => document.getElementById('app').dataset.view), 'workout');

      // ---- bench: swap the face pull partner, undo, swap again ----
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'bench ring');
      await logCard('bench:supplemental:1');
      await tap('complete'); await tap('complete');             // FSL 1 into the face pull 1 (stay)
      await logCard('face_pull:2').catch(() => {});
      await click('openSwap');
      await until(() => page.locator('.ez-sheet').count(), 'swap sheet');
      await page.waitForTimeout(450); await shot('12-swap-sheet');
      await page.locator('[data-a="pickMore"]').click(); await page.waitForTimeout(250); await shot('13-swap-more');
      await page.locator('[data-a="pickTab"][data-slot="Pull"]').click(); await page.waitForTimeout(150);
      await page.locator('[data-a="pickSwap"][data-name="Pulley pulldown"]').click();
      await until(() => page.locator('.ez-toast--slim').count(), 'undo strip');
      await shot('14-ring-undo-strip');
      await page.locator('.ez-toast__act').click();
      await until(async () => !(await page.locator('.ez-toast--slim').count()), 'undo applied');
      await click('openSwap'); await page.locator('[data-a="pickSwap"]').first().click();   // best alternative
      await until(() => page.locator('.ez-toast--slim').count(), 'undo strip 2');
      await page.locator('.ez-toast__x').click();
      await logCard();
      await until(async () => (await screen()) === 'ring' && (await kvGet(page, 'workout')).focus === 2, 'lateral raise opens after bench');
      await click('cards'); await until(async () => (await screen()) === 'cards', 'cards after bench');
      await shot('15-cards-bench-done');

      // ---- add an accessory, log it, then the lateral raise ----
      await click('openCard');                                  // focus is the lateral raise (next undone)
      await until(async () => (await screen()) === 'ring', 'lateral raise');
      await shot('16-ring-powerblock'); await audit('powerblock ring');
      await logCard();
      await until(async () => (await screen()) === 'cards', 'cards after lateral raise');
      await click('openCard');                                  // all done: Add accessory card
      await until(() => page.locator('.ez-sheet').count(), 'add sheet');
      await page.waitForTimeout(450); await shot('17-add-sheet');
      await page.locator('[data-a="pickTab"][data-slot="Arms"]').click(); await page.waitForTimeout(150);
      await shot('17b-add-sheet-arms');
      await page.locator('[data-a="pickAdd"][data-name="Hammer curl"]').click();
      await until(async () => (await screen()) === 'cards', 'cards with the new card');
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'curl ring');
      await logCard();
      await shot('18-cards-all-done');

      // ---- end -> complete ----
      await click('endAsk');
      await until(() => page.locator('.ez-dialog').count(), 'end dialog');
      await shot('19-end-dialog');
      await page.locator('[data-ok="end"]').click();
      await until(async () => (await view()) === 'complete', 'complete');
      await until(async () => (await pending()) === 0, 'synced after end');
      await page.waitForTimeout(500);
      await shot('20-complete'); await audit('complete');
      const text = await page.locator('#app').innerText();
      assert.match(text, /Workout complete/); assert.match(text, /Beat 5/);
      if (size === 'open') { await page.locator('#note').fill('Felt strong'); await page.waitForTimeout(100); await shot('21-complete-note'); }
      else assert.equal(await page.locator('#note').count(), 0, 'note only on the open screen');
      await click('finishDone');
      await until(async () => (await view()) === 'today', 'today');
      await until(async () => (await pending()) === 0, 'all synced');

      // ---- the server's view ----
      const st = await until(async () => { const s = await serverState(); return s.completed_sessions === 1 && s.pending_proposals.length >= 2 ? s : null; }, 'session 1 done with proposals');
      assert.equal(st.current_session, null);
      assert.equal(st.next_session.session_key, 'B');
      assert.deepEqual(st.pending_proposals.map((p) => p.reason).sort(), ['calibration', 'calibration']);
      const ev = await serverEvents();
      const types = ev.map((e) => e.type);
      for (const k of ['session_started', 'set_logged', 'set_corrected', 'aux_set_added', 'accessory_swapped', 'accessory_added', 'session_ended']) assert.ok(types.includes(k), 'event ' + k);
      assert.equal(types.filter((x) => x === 'accessory_swapped').length, 3);          // swap, undo, swap again
      assert.equal(types.filter((x) => x === 'session_ended').length, size === 'open' ? 2 : 1);   // the note rides a second session_ended
      if (size === 'open') assert.equal(ev.filter((e) => e.type === 'session_ended').at(-1).payload.note, 'Felt strong');
      const rows = await outboxRows(page);
      assert.deepEqual(rows.filter((r) => r.status !== 'pending').map((r) => [r.event.type, r.lastCode]), [], 'nothing rejected');
      assert.equal(rows.length, 0);
      await page.waitForTimeout(400);
      await shot('22-today-done-review');
      const today = await page.locator('#app').innerText();
      assert.match(today, /Session A done/); assert.match(today, /Session B/);
      // the next session leads: its Start is above the one-line check-mark summary of the finished one
      assert.match(await page.locator('[data-done-line]').innerText(), /^✓ Session A done · \d+ work( · \d+ acc)?( · \d+ skipped)?$/);
      assert.ok(today.indexOf('Session B') < today.indexOf('Session A done'), 'next session first, finished session folded below');
      assert.ok((await page.locator('[data-a="start"]').first().boundingBox()).y < (await page.locator('[data-done-line]').boundingBox()).y, 'Start above the done line');
      if (size !== 'cover') assert.match(await page.locator('[data-top-sets]').innerText(), /^(Deadlift|Squat|Bench|Press) [\d.]+ × \d+\+?( · .+)?$/, 'top sets line under the title');
      assert.ok(await page.locator('[data-a="start"]').first().isVisible(), 'Start stays visible');
      if (size === 'cover') {
        // the review row sits in the first view, with its title and values, above the tab strip
        const sb = await page.locator('[data-a="start"]').first().boundingBox(); assert.ok(sb.y + sb.height <= 337, 'Start above the tab strip');
        const rb = await page.locator('[data-review]').first().boundingBox(); assert.ok(rb.y + rb.height <= 337, 'the review row is above the tab strip');
        assert.match(today, /2 left/i);
      }
      assert.match(today, /\bTM\b/);
      const lab = await page.locator('[data-review]').first().innerText();
      assert.match(lab, /\bTM\b/);                                                        // the row title is the lift; 'training max' lives in the aria-label
      assert.match(await page.locator('[data-a="reviewYes"]').first().getAttribute('aria-label'), /training max/i);
      assert.equal(await page.locator('[data-a="reviewYes"]').first().getAttribute('aria-label') !== null, true);
      assert.match(await page.locator('[data-a="reviewNo"]').first().getAttribute('aria-label'), /^Hold /);

      // ---- review: Accept squat, Hold bench; they reach the server and the rows go ----
      await page.locator('[data-a="reviewYes"]').first().click();
      await until(async () => (await serverEvents()).some((e) => e.type === 'tm_proposal_decided' && e.payload.decision === 'accept'), 'accept reached the server');
      if (size === 'open') {
        await page.locator('[data-a="reviewNo"]').first().click();
        await until(async () => (await serverEvents()).some((e) => e.type === 'tm_proposal_decided' && e.payload.decision === 'hold'), 'hold reached the server');
      }
      await shot('23-today-after-review');
      assert.equal(await page.locator('[data-review]').count(), size === 'open' ? 0 : 1);
      await page.locator('[data-a="tab"][data-tab="history"]').click();
      await until(async () => (await page.locator('[data-session]').count()) === 1, 'history row');
      await shot('24-history');
      await page.locator('[data-a="tab"][data-tab="program"]').click();
      await page.waitForTimeout(200); await shot('25-program');
      if (vp.height < 700) await page.locator('[data-a="progCv"]').click();   // on the cover the training maxes sit behind "Maxes"
      assert.match(await page.locator('#app').innerText(), /Squat/);
      await page.locator('[data-a="tab"][data-tab="today"]').click();
      assert.deepEqual(errors, [], 'no page errors');
    } finally {
      await browser.close(); await rig.stop();
    }
  });
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`a whole workout offline, ended early, then sync: "Proposals after sync", skipped sets, ${size} screen`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-early-${name}.png`) });
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const pending = async () => (await outboxRows(page)).filter((e) => e.status === 'pending').length;
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker');
      await until(() => kvGet(page, 'state'), 'cached state');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await ctx.setOffline(true);
      await click('start'); await click('openCard');
      for (let i = 0; i < 3; i++) { await click('complete'); await page.waitForTimeout(450); }
      await click('cards'); await click('endAsk');
      await page.waitForTimeout(300); await shot('1-end-dialog');
      assert.match(await page.locator('.ez-dialog').innerText(), /marked skipped/);
      await page.locator('[data-ok="end"]').click();
      await until(async () => (await view()) === 'complete', 'complete');
      await page.waitForTimeout(300); await shot('2-complete-offline');
      const text = await page.locator('#app').innerText();
      assert.match(text, /Proposals after sync/); assert.match(text, /ended early/); assert.match(text, /skipped sets/i);
      assert.match(text, /not synced/);
      await ctx.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await until(async () => (await pending()) === 0, 'drained');
      await until(async () => /All synced/.test(await page.locator('#app').innerText()), 'synced line');
      await click('finishDone');
      await until(async () => (await view()) === 'today', 'today');
      const ev = (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events;
      assert.equal(ev.filter((e) => e.type === 'set_logged').length, 3);
      assert.ok(ev.filter((e) => e.type === 'set_skipped').length > 20);
      assert.equal(ev.filter((e) => e.type === 'session_ended')[0].payload.ended_early, true);
      const st = await (await fetch(rig.apiUrl + 'state')).json();
      assert.equal(st.completed_sessions, 1); assert.equal(st.current_session, null);
      assert.equal((await outboxRows(page)).length, 0);
      await page.waitForTimeout(300); await shot('3-today');
      assert.match(await page.locator('#app').innerText(), /Session A done/);
    } finally { await browser.close(); await rig.stop(); }
  });
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`double taps: Start makes one session, Complete set logs one set, ${size} screen`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const serverEvents = async () => (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events || [];
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      // two taps on Start inside the same task: one session
      await page.evaluate(() => { const b = document.querySelector('[data-a="start"]'); b.click(); b.click(); });
      await until(() => page.evaluate(() => document.getElementById('app').dataset.screen === 'cards'), 'cards');
      await page.waitForTimeout(600);
      await page.locator('[data-a="start"]').count();
      await page.locator('[data-a="openCard"]').first().click();
      await until(() => page.evaluate(() => document.getElementById('app').dataset.screen === 'ring'), 'ring');
      // two taps on Complete set inside the same task: one set_logged
      await page.evaluate(() => { const b = document.querySelector('[data-a="complete"]'); b.click(); b.click(); });
      await page.waitForTimeout(800);
      const w = await kvGet(page, 'workout');
      assert.equal(Object.keys(w.cards[0].log).length, 1, 'only the first set is logged');
      await until(async () => (await outboxRows(page)).length === 0, 'drained');
      const ev = await serverEvents();
      assert.equal(ev.filter((e) => e.type === 'session_started').length, 1);
      assert.equal(ev.filter((e) => e.type === 'set_logged').length, 1);
    } finally { await browser.close(); await rig.stop(); }
  });
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`ring: every Skip has an undo strip, there is no back-a-set button, the cover shows a fourth action only where it applies, ${size} screen`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); await page.addInitScript(INIT);
    const cover = size === 'cover';
    const screen = () => page.evaluate(() => document.getElementById('app').dataset.screen);
    const click = async (a) => { await page.waitForTimeout(450); await page.locator(`[data-a="${a}"]`).first().click(); };
    const text = async () => (await page.locator('#app').innerText()).replace(/\s+/g, ' ');
    const wk = () => kvGet(page, 'workout');
    try {
      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      await click('start'); await until(async () => (await screen()) === 'cards', 'cards');
      await click('openCard'); await until(async () => (await screen()) === 'ring', 'ring');
      // Edward 11-30: no back-a-set button (a ring dot reopens a set); its slot stays empty so Done / Complete set does not move
      assert.equal(await page.locator('[data-a="back"]').count(), 0, 'no back-a-set button');
      assert.equal(await page.locator('.slot-empty').count(), cover ? 1 : 0, cover ? 'cover: the slot beside Done stays empty so Done never moves' : 'open: Complete set runs the full width, no empty slot');
      await click('complete'); await until(async () => (await wk()).cards[0].cur === 1, 'bar logged');
      assert.equal(await page.locator('[data-a="back"]').count(), 0);
      await click('complete'); await until(async () => (await wk()).cards[0].cur === 2, 'warm-up 1 logged');
      // U34: the cover has Pause, Skip and + Set always, and Skip warm-ups here (warm-ups are left); no dimmed Delete set / Swap
      if (cover) {
        assert.equal(await page.locator('.acts [data-a="skipWarmups"]').count(), 1);
        for (const a of ['deleteAux', 'openSwap']) assert.equal(await page.locator(`.acts [data-a="${a}"]`).count(), 0, a + ' is absent, not dimmed');
        assert.match(await text(), /(Then|Next) · Warm-up 3/i, 'the set after this one');
      } else assert.equal(await page.locator('.acts [data-a="deleteAux"]').count(), 1, 'open keeps the six fixed slots');
      // U2: Skip warm-ups shows "Skipped N warm-ups · Undo"; Undo puts them back to not-done
      await click('skipWarmups');
      await until(() => page.locator('.ez-toast--slim').count(), 'undo strip after Skip warm-ups');
      assert.match(await page.locator('.ez-toast--slim').innerText(), /Skipped 2 warm-ups/);
      if (cover) assert.equal(await page.locator('.acts [data-a="skipWarmups"]').count(), 0, 'no warm-ups left: the slot is gone');
      await page.locator('.ez-toast__act').click();
      await until(async () => { const w = await wk(); return w.cards[0].cur === 2 && !w.cards[0].log['squat:warmup:2']; }, 'warm-ups back to not-done');
      assert.equal(await page.locator('.ez-toast--slim').count(), 0);
      // a plain Skip: "Skipped Warm-up 2 · Undo"
      await click('skip');
      await until(() => page.locator('.ez-toast--slim').count(), 'undo strip after Skip');
      assert.match(await page.locator('.ez-toast--slim').innerText(), /Skipped Warm-up 2/);
      await page.locator('.ez-toast__act').click();
      await until(async () => !(await wk()).cards[0].log['squat:warmup:2'], 'set back to not-done');
      // the events: skipped, unskipped, in the log (append-only); nothing was deleted
      await until(async () => (await outboxRows(page)).length === 0, 'drained');
      const ev = (await (await fetch(rig.apiUrl + 'events?limit=500')).json()).events;
      assert.equal(ev.filter((e) => e.type === 'set_skipped').length, 3); assert.equal(ev.filter((e) => e.type === 'set_unskipped').length, 3);
      // the slot on a work set (no warm-ups left to skip): none of the three optional actions applies
      await click('skipWarmups'); await until(async () => (await wk()).cards[0].cur === 4, 'on work set 1');
      if (cover) assert.deepEqual(await page.locator('.acts').first().locator('[data-a]').evaluateAll((els) => els.map((e) => e.dataset.a)), ['pause', 'skip', 'addSet'], 'Pause, Skip, + Set only');
    } finally { await browser.close(); await rig.stop(); }
  });
}
