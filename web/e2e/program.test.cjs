// End-to-end: the Program tab in Chromium against the REAL api (uvicorn, temp DB), at both Razr sizes.
// Run:  node --test web/e2e/program.test.cjs        (screenshots go to web/test/shots/ unless SHOTS=<dir>)
// Seeds two finished sessions through the API and accepts the squat calibration proposal (TM 240 -> 250), then:
// timeline with "you are here" -> block (past with results, future with the server's weights) -> expand -> lift TM history + chart.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const harness = require('./harness.cjs');

const WEB = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(WEB, 'test', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

let clock = Date.now() - 3 * 86400000;
const at = () => new Date((clock += 1000)).toISOString();
const post = async (api, events) => {
  const r = await fetch(api + 'events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }) });
  const j = await r.json();
  assert.ok(j.results.every((x) => x.status === 'accepted' || x.status === 'duplicate'), JSON.stringify(j.results));
  return j;
};
/** Log the next session as prescribed (the last work set of every main lift gets 2 extra reps). */
async function logNext(api) {
  const n = await (await fetch(api + 'sessions/next')).json();
  const sid = crypto.randomUUID();
  const evs = [{ id: crypto.randomUUID(), type: 'session_started', at: at(), session_id: sid, payload: { seq: n.seq, session_key: n.session_key } }];
  for (const l of n.lifts) for (const s of l.sets) {
    if (!['work', 'amrap', 'supplemental'].includes(s.kind)) continue;
    const top = s.kind !== 'supplemental' && s === l.sets.filter((x) => x.main).pop();
    evs.push({ id: crypto.randomUUID(), type: 'set_logged', at: at(), session_id: sid, payload: { slot: s.slot, weight: s.weight, reps: s.reps + (top ? 2 : 0) } });
  }
  evs.push({ id: crypto.randomUUID(), type: 'session_ended', at: at(), session_id: sid, payload: {} });
  await post(api, evs);
  clock += 86400000;
}
async function until(fn, what, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 80)); }
  throw new Error('timed out waiting for ' + what + (last instanceof Error ? ': ' + last.message : ''));
}

for (const [size, vp] of [['open', { width: 411, height: 964 }], ['cover', { width: 480, height: 565 }]]) {
  test(`Program tab end to end, ${size} screen ${vp.width}x${vp.height}`, async () => {
    const rig = await harness.start({ webDir: WEB });
    const cover = vp.height < 700;
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${size}-program-${name}.png`) });
    const view = () => page.evaluate(() => document.getElementById('app').dataset.view);
    const text = () => page.locator('#app').innerText();
    const back = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(250); };
    const audit = async (label) => {
      const bad = await page.evaluate((cv) => {
        const out = [];
        const sel = '.ez-btn, .ez-ibtn__disc, .ez-tab, .ez-row, .ez-tl__item, .ez-chip--tap';
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 24);
          const min = cv ? 72 : 48;
          if (Math.min(r.width, r.height) < min - 0.5) out.push(`${name}: ${Math.round(r.width)}x${Math.round(r.height)} under ${min}`);
          if (cv && r.top < 409 && r.bottom > 409.5 && !el.closest('.screen')) out.push(`${name}: crosses the camera band`);
        }
        // nothing readable below y 409 on the cover, except what is behind the scroll area's clip (the scroll area ends at 409)
        if (cv) for (const el of document.querySelectorAll('.screen')) { const r = el.getBoundingClientRect(); if (r.bottom > 409.5 && !el.classList.contains('has-tabs')) out.push(`scroll area ends at ${Math.round(r.bottom)}`); if (el.classList.contains('has-tabs') && r.bottom > 337.5) out.push(`tab screen ends at ${Math.round(r.bottom)}`); }
        // text must not overflow its screen sideways
        const sc = document.querySelector('.screen'); if (sc && sc.scrollWidth > sc.clientWidth + 1) out.push('horizontal scroll');
        return out;
      }, cover);
      assert.deepEqual(bad, [], `${label}: tap targets / camera band`);
    };

    try {
      // seed: sessions 0, 1 and 2 done, squat calibration accepted
      await logNext(rig.apiUrl); await logNext(rig.apiUrl); await logNext(rig.apiUrl);
      const props = (await (await fetch(rig.apiUrl + 'tm-proposals')).json()).proposals;
      const sq = props.find((p) => p.lift === 'squat');
      assert.ok(sq, 'a squat proposal exists');
      await post(rig.apiUrl, [{ id: crypto.randomUUID(), type: 'tm_proposal_decided', at: at(), payload: { proposal: sq.id, decision: 'accept', tm: sq.proposed_tm, proposed_tm: sq.proposed_tm } }]);

      await page.goto(rig.url);
      await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
      await until(() => page.locator('[data-a="tab"][data-tab="program"]').count(), 'tab bar');
      await page.waitForTimeout(800);
      await page.locator('[data-a="tab"][data-tab="program"]').click();
      await until(async () => (await view()) === 'program', 'program');

      // ---- tab root ----
      assert.match(await text(), /Leader 1/i);
      assert.match(await text(), /You are here/i);
      assert.match(await text(), /week 2 of 3 · session b/i);
      await shot('01-root'); await audit('root');
      if (cover) {
        await page.locator('[data-a="progCv"]').click();
        assert.match(await text(), /Training maxes/i);
        assert.match(await text(), new RegExp(String(sq.proposed_tm)));
        await shot('01b-maxes'); await audit('maxes');
        await back();                                                    // Android back leaves the Maxes list first, not the tab
        assert.equal(await view(), 'program'); assert.match(await text(), /Leader 2/i);
      }

      // ---- block ----
      await page.locator('[data-a="progBlock"][data-key="leader_1"]').click();
      await until(() => page.locator('[data-a="progOpen"]').count(), 'sessions');
      assert.equal(await page.locator('[data-a="progOpen"]').count(), 6);
      assert.match(await text(), /Current TMs, before any bump/i);
      assert.match(await text(), /Week 1/i); assert.match(await text(), /Week 3/i);
      const rows = await page.locator('[data-a="progOpen"]').allInnerTexts();
      for (const i of [0, 1, 2]) assert.match(rows[i], /Done/); assert.match(rows[3], /Next/); assert.match(rows[4], /Planned/);
      await shot('02-block'); await audit('block');

      // a future session shows the SERVER's weights
      const fut = await (await fetch(rig.apiUrl + 'program/sessions/4')).json();
      await page.locator('[data-a="progOpen"][data-seq="4"]').click();
      const exp = await page.locator('.pg-exp').innerText();
      for (const l of fut.lifts) for (const w of l.work) assert.ok(exp.includes(String(w.weight)), `future weight ${w.weight} shown`);
      assert.match(exp, /Current TM/i);
      await shot('03-future-open'); await audit('future open');
      await back();                                                       // back closes the open row first
      assert.equal(await view(), 'programBlock'); assert.equal(await page.locator('.pg-exp').count(), 0);

      // a done session shows what was lifted and the TM it used (squat 240 then, not the accepted one)
      await page.locator('[data-a="progOpen"][data-seq="0"]').click();
      const done = await page.locator('.pg-exp').innerText();
      assert.match(done, /Lifted/i); assert.match(done, /TM used\s*240/i);
      assert.ok(!/TM used\s*$/i.test(done.trim()), 'no orphan "TM used" line after the last lift');
      assert.ok(!/\d×\d/.test(done), 'sets are written with spaces around ×: ' + done);
      if (cover) { const bb = await page.locator('[data-a="popScreen"]').first().boundingBox(); assert.ok(bb.y >= 409 && bb.x >= 12 && bb.x + bb.width <= 206, 'cover Back is the band button ' + JSON.stringify(bb)); }
      await shot('04-done-open'); await audit('done open');
      await back();

      // block 2 (future) uses current TMs: squat TM is now the accepted one
      await back(); assert.equal(await view(), 'program');
      await page.locator('[data-a="progBlock"][data-key="anchor"]').click();
      await until(() => page.locator('[data-a="progOpen"]').count(), 'anchor sessions');
      const s14 = await (await fetch(rig.apiUrl + 'program/sessions/14')).json();
      await page.locator('[data-a="progOpen"][data-seq="14"]').click();
      assert.ok((await page.locator('.pg-exp').innerText()).includes(String(s14.lifts[0].work[0].weight)));
      assert.ok((await page.locator('.pg-exp').innerText()).includes('+'), 'the AMRAP set is marked +');
      await shot('05-anchor-open'); await audit('anchor open');
      await back(); await back(); assert.equal(await view(), 'program');

      // ---- lift: TM history + chart ----
      if (cover) await page.locator('[data-a="progCv"]').click();
      await page.locator('[data-a="progLift"][data-lift="squat"]').click();
      await until(() => page.locator('[data-chart]').count(), 'chart');
      const t = await text();
      assert.match(t, cover ? /Squat\s+Now/i : /Squat training max/i); assert.match(t, /Starting max/); assert.match(t, /Week-1 check/);
      assert.match(t, /Training max history/i);
      const svg = await page.locator('[data-chart] svg').boundingBox();
      assert.ok(svg.width >= (cover ? 400 : 340), `chart is wide enough (${svg.width})`);
      assert.equal(await page.locator('.pg-dot').count(), 2, 'one dot per finished session');
      assert.equal(await page.locator('.pg-tm').count(), 1);
      assert.equal(await page.locator('.pg-best').count(), 1, 'the best session is marked');
      assert.match(await page.locator('[data-chart] svg').evaluate((n) => n.textContent), /\d+ [A-Z][a-z]{2}/, 'the x axis shows dates, not session numbers');
      // text inside the chart renders at a readable size
      const fs11 = await page.evaluate(() => { const t = document.querySelector('.pg-ax'); const r = t.getBoundingClientRect(); const svg = t.ownerSVGElement; return parseFloat(getComputedStyle(t).fontSize) * (svg.getBoundingClientRect().width / svg.viewBox.baseVal.width); });
      assert.ok(fs11 >= 11.5, `chart text ${fs11}px`);
      await shot('06-lift'); await audit('lift');
      await page.locator('.pg-hist').scrollIntoViewIfNeeded();
      await shot('07-lift-history');
      await back(); assert.equal(await view(), 'program');
      if (cover) { await back(); assert.equal(await view(), 'program'); }   // the Maxes list closes first
      await back(); assert.equal(await view(), 'today');                  // a tab root goes to Today, never closes silently
      assert.deepEqual(errors, []);
    } finally {
      await browser.close(); await rig.stop();
    }
  });
}
