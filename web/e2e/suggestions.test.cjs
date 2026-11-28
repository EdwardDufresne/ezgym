// End-to-end: server-derived suggestions (accessory bump, rest targets) reviewed on Today with swipe and buttons, and
// listed on Workout complete once synced. Real API on a temp DB, seeded with two sessions logged 100 s apart.
// Run:  node --test web/e2e/suggestions.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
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

/** Two finished sessions (A, B) with every set logged 100 s after the previous one; session A's lateral raise at the top of its range. */
async function seed(api) {
  const post = async (events) => {
    const r = await (await fetch(api + 'events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }) })).json();
    assert.ok(r.results.every((x) => x.status === 'accepted'), JSON.stringify(r.results.filter((x) => x.status !== 'accepted')));
  };
  for (let day = 0; day < 2; day++) {
    const nxt = await (await fetch(api + 'sessions/next')).json();
    const sid = crypto.randomUUID();
    let t = Date.UTC(2026, 10, 18 + day, 9, 0, 0);
    const at = () => new Date((t += 100000)).toISOString();
    const evs = [{ id: crypto.randomUUID(), type: 'session_started', at: at(), session_id: sid, payload: { seq: nxt.seq, session_key: nxt.session_key } }];
    for (const l of nxt.lifts) for (const s of l.sets) evs.push({ id: crypto.randomUUID(), type: 'set_logged', at: at(), session_id: sid, payload: { slot: s.slot, reps: s.reps, weight: s.weight } });
    for (const a of nxt.accessories) for (const slot of a.slots) evs.push({ id: crypto.randomUUID(), type: 'set_logged', at: at(), session_id: sid, payload: { slot, reps: a.key === 'lateral_raise' ? 20 : a.reps, weight: 15 } });
    evs.push({ id: crypto.randomUUID(), type: 'session_ended', at: at(), session_id: sid, payload: {} });
    await post(evs);
  }
}

/** A finger drag with the mouse, in steps, so the swipe helper sees a real gesture. */
async function drag(page, loc, dx) {
  await page.waitForTimeout(350); await loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  const b = await loc.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y, { steps: 2 });
  await page.mouse.up();
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`suggestions: swipe to review on Today, listed on Workout complete, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-sg-${name}.png`) });
    const click = (a) => page.locator(`[data-a="${a}"]`).first().click();
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const events = async () => (await (await fetch(rig.apiUrl + 'events?limit=1000')).json()).events;
    const decisions = async () => (await events()).filter((e) => e.type === 'suggestion_decided' || e.type === 'tm_proposal_decided').map((e) => ({ suggestion: e.payload.suggestion || e.payload.proposal, decision: e.payload.decision === 'hold' ? 'keep' : e.payload.decision, apply: e.payload.apply }));
    const rows = () => page.locator('[data-review]');
    try {
      await seed(rig.apiUrl);
      const st = await (await fetch(rig.apiUrl + 'state')).json();
      const kinds = st.pending_suggestions.map((s) => s.kind);
      assert.ok(kinds.includes('rest') && kinds.includes('accessory'), 'server derived both kinds: ' + kinds);
      const lat = st.pending_suggestions.find((s) => s.title === 'PowerBlock lateral raise');
      assert.deepEqual([lat.was, lat.now], ['15 lb', '17.5 lb']);
      const total = st.pending_suggestions.length + st.pending_proposals.length;

      await page.goto(rig.url); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="start"]').count(), 'Start');
      if (size === 'cover') { assert.match(await page.locator('#app').innerText(), new RegExp(`Review ${total} proposals`)); await click('reviewOpen'); }
      await until(() => rows().count(), 'review rows');
      await shot('1-today-review');
      if (size === 'open') assert.match(await page.locator('[data-swipe-hint]').innerText(), /Swipe/);
      let decided = 0;
      const countDecided = async () => (await decisions()).length;
      /** Bring the first row with this id prefix on screen: Show more (open), or hold the rows before it with the button (cover). */
      const rowFor = async (prefix) => {
        const loc = page.locator(`[data-review^="${prefix}"]`).first();
        if (size === 'open') { if (!(await loc.count())) await click('reviewMore'); }
        else while (!(await rows().first().getAttribute('data-id')).startsWith(prefix)) { await click('reviewNo'); decided++; await until(async () => (await countDecided()) >= decided, 'hold reached the server'); await page.waitForTimeout(250); }

        return loc;
      };

      // swipe right on a rest suggestion: accept, and its target lands in the settings
      let loc = await rowFor('rest:');
      const restId = await loc.getAttribute('data-id');
      await drag(page, loc, 220); decided++;
      await until(async () => (await decisions()).some((d) => d.suggestion === restId && d.decision === 'accept'), 'swipe right accepted');
      const acc = (await decisions()).find((d) => d.suggestion === restId);
      const [k, v] = Object.entries(acc.apply.rest_targets)[0];
      await until(async () => (await (await fetch(rig.apiUrl + 'state')).json()).settings.rest_targets[k] === v, 'rest target applied');
      await until(async () => (await page.locator(`[data-review="${restId}"]`).count()) === 0, 'row gone');

      // a short drag snaps back and decides nothing
      loc = await rowFor('rest:');
      const accId = await loc.getAttribute('data-id');
      const before = await countDecided();
      await drag(page, loc, -30); await page.waitForTimeout(400);
      assert.equal(await page.locator(`[data-review="${accId}"]`).count(), 1);
      assert.equal(await countDecided(), before);
      await shot('2-after-short-drag');

      // swipe left: keep
      await drag(page, loc, -220); decided++;
      await until(async () => (await decisions()).some((d) => d.suggestion === accId && d.decision === 'keep'), 'swipe left kept');
      await shot('3-after-swipes');

      // the buttons still work: Accept whichever row is first now
      if (size === 'open') {
      const nextId = await rows().first().getAttribute('data-id');
      await page.locator('[data-a="reviewYes"]').first().click(); decided++;
      await until(async () => (await decisions()).some((d) => d.suggestion === nextId && d.decision === 'accept'), 'button accept');
      }

      // a workout, ended early: Workout complete lists what is still undecided once synced
      await page.waitForTimeout(300);
      const left = total - decided;
      await click('start'); await click('openCard');
      await page.waitForTimeout(450); await click('complete'); await page.waitForTimeout(450);
      await click('cards'); await click('endAsk');
      await page.locator('[data-ok="end"]').click();
      await until(async () => (await view()) === 'complete', 'complete');
      await until(async () => /Synced\./.test(await page.locator('#app').innerText()), 'synced');
      assert.ok(left > 0, 'something is left to list: ' + left);
      {
        await until(() => page.locator('[data-proposal-list]').count(), 'suggestions listed on Complete');
        const srv = await (await fetch(rig.apiUrl + 'state')).json();
        assert.equal(await page.locator('[data-proposal]').count(), srv.pending_proposals.length + srv.pending_suggestions.length, 'Complete lists what the server still has pending');
        assert.ok(await page.locator('[data-proposal]').count() >= 1);
        assert.match(await page.locator('[data-proposal-list]').innerText(), /proposed for next time/i);
      }
      await page.waitForTimeout(300); await shot('5-complete');
      await click('finishDone');
      await until(async () => (await view()) === 'today', 'today');
      assert.deepEqual(errors, [], 'no page errors');
    } finally { await browser.close(); await rig.stop(); }
  });
}
