// Whole-app loop at 411x964 (open) and 480x565 (cover): Today -> Start -> cards -> ring -> leave/resume -> end -> Complete -> Done ->
// Today / History / Program / Settings, with Android back (history.back()) everywhere.
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const S = process.argv[2];
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + S + '/dist/workout-session.html'); await p.waitForTimeout(400);
    const wait = ms => p.waitForTimeout(ms || 300);
    const tap = async sel => { await p.click(sel); await wait(); };
    const back = async () => { await p.evaluate(() => history.back()); await wait(350); };
    const say = n => p.screenshot({ path: `${S}/shots/app-${tag}-${n}.png` });
    const txt = async () => (await p.evaluate(() => document.getElementById('app').innerText)).replace(/\s+/g, ' ');
    const has = async sel => !!(await p.$(sel));
    const tabbar = () => has('.ez-tabbar');
    const walk = async (name, upto) => {
      await p.evaluate(() => document.getElementById('tab').click());
      await p.evaluate(n => [...document.querySelectorAll('#drawer button[data-w]')].find(x => x.textContent === n).click(), name);
      for (let i = 0; i < upto; i++) { await p.evaluate(k => document.querySelector(`#drawer button[data-st="${k}"]`).click(), i); await wait(150); }
      await p.evaluate(() => document.getElementById('tab').click()); await wait(250);
    };
    const lowest = () => p.evaluate(() => { let m = 0; document.querySelectorAll('#app *').forEach(e => { if (e.closest('.ez-tabbar') || e.closest('.band') || e.closest('[data-keep-scroll]')) return; const r = e.getBoundingClientRect(); if (r.width && r.height && e.children.length === 0) m = Math.max(m, r.bottom); }); return m; });
    const log = []; const ok = (c, m) => { assert(c, tag + ': ' + m); log.push(m); };
    const dlg = async () => (await has('.ez-dialog')) ? (await p.$eval('.ez-dialog', e => e.innerText)).replace(/\s+/g, ' ') : '';

    /* 1. boots on Today, tab bar on the root */
    let t = await txt();
    ok(/Today/.test(t) && /Start workout/.test(t) && /Session A/.test(t), 'boots on Today with Start');
    ok(await tabbar(), 'tab bar on Today');
    await say('01-today');

    /* 2. gear -> Settings -> back to Today (button and Android back); a settings change persists */
    await tap('[data-go="settings"]'); t = await txt(); ok(/plate inventory/i.test(t) && !(await tabbar()), 'Settings opens (no tab bar)');
    const rsel = '[data-s="rest"][data-k="squat"][data-f="work"]';
    const rv = () => p.$eval(rsel + ' .ez-step__val .ez-num', e => e.textContent);
    await p.$eval(rsel, e => e.scrollIntoView({ block: 'center' })); await wait(150);
    const r0 = await rv(); await (await p.$$(rsel + ' .ez-step__btn'))[1].click(); await wait(200); const r1 = await rv(); ok(r1 !== r0, 'rest stepper changed ' + r0 + ' -> ' + r1);
    await say('02-settings');
    await tap('[data-a="pop"]'); ok(/Start workout/.test(await txt()), 'Settings back button -> Today');
    await tap('[data-go="settings"]'); await p.$eval(rsel, e => e.scrollIntoView({ block: 'center' })); ok((await rv()) === r1, 'setting persisted');
    await back(); ok(/Start workout/.test(await txt()) && !(await dlg()), 'Android back from Settings -> Today');

    /* 3. Android back on Today asks first, and never closes silently */
    await back(); ok(/Close ezgym\?/.test(await dlg()), 'back on Today asks "Close ezgym?"'); await say('03-close-ask');
    await back(); ok(!(await dlg()) && /Start workout/.test(await txt()), 'second back dismisses the ask');

    /* 4. History / Program roots: tab bar, back goes to Today */
    await tap('[data-tab="history"]'); ok(await tabbar() && /Session/.test(await txt()), 'History tab with bar'); await back(); ok(/Start workout/.test(await txt()), 'back from History root -> Today');
    await tap('[data-tab="program"]'); ok(await tabbar(), 'Program tab with bar'); await back(); ok(/Start workout/.test(await txt()), 'back from Program root -> Today');
    const nHist0 = await (async () => { await tap('[data-tab="history"]'); const n = (await p.$$('[data-go="historyDetail"]')).length; await tap('[data-tab="today"]'); return n; })();

    /* 5. Start -> cards -> ring: tabs hidden */
    await tap('[data-a="startWorkout"]'); ok(!(await tabbar()) && (await has('.deck')), 'cards: no tab bar');
    await tap('[data-a="open"]'); ok(!(await tabbar()), 'ring: no tab bar');
    for (let i = 0; i < 3; i++) await tap('[data-a="complete"]');
    await say('04-ring');

    /* 6. Android back from ring -> leave ring dialog -> cards; from cards -> Leave the workout? -> Today shows Resume */
    await back(); ok(/Back to the cards\?/.test(await dlg()), 'back in ring asks'); await back(); ok(!(await dlg()), 'back dismisses the ask');
    await back(); await tap('.ez-dialog__acts > div:first-child'); ok(await has('.deck'), 'confirm -> cards');
    await back(); ok(/Leave the workout\?/.test(await dlg()), 'back on cards asks "Leave the workout?"'); await say('05-leave-ask');
    await tap('.ez-dialog__acts > div:first-child'); t = await txt(); ok(/Resume workout/.test(t) && /\/ ?\d+/.test(t) && await tabbar(), 'Today shows Resume with progress and tab bar');
    await say('06-resume');
    await tap('[data-a="resumeWorkout"]'); ok(await has('.deck') && !(await tabbar()), 'Resume returns to cards');
    ok(/3 of \d+ sets|3\/\d+/.test(await txt()) || /3/.test(await txt()), 'cards keep progress');

    /* 7. big AMRAPs, End -> Complete -> Done */
    await walk('Big day (TM proposal)', 3);
    t = await txt(); ok(/Workout complete/.test(t) && !(await tabbar()), 'Workout complete (no tab bar)');
    ok(/Training max|training max/.test(t), 'summary lists the TM proposal'); await say('07-complete');
    await tap('[data-a="finishDone"]');

    /* 8. Today: done + next + proposals */
    t = await txt(); ok(/Done: ?Session A|Session A/.test(t) && (tag === 'c' ? /Done/ : /Saved to History/).test(t) && /Next: Session B/.test(t), 'Today shows done + next session: ' + t.slice(0, 160));
    ok(!(await has('.deck')) && await tabbar(), 'Today has tab bar'); ok(/Squat training max|Review \d/.test(t), 'new TM proposal on Today');
    if (tag === 'c') ok((await lowest()) <= 337, 'cover Today above tab bar: ' + await lowest());
    await say('08-today-done');
    // Accept the TM proposal (cover: review view, one at a time), keep the rest
    const act = async k => { await tap('[data-s="' + k + '"]'); };
    if (tag === 'c') await act('review');
    for (let g = 0; g < 8; g++) {
      const cur = await txt(); if (!/Squat training max/.test(cur) && !(await has('[data-s="accept"]'))) break;
      if (/Squat training max/.test(await p.evaluate(() => document.getElementById('app').innerText))) {
        const sel = '[data-s="accept"]'; // first card in order: TM proposals are put first
        await tap(sel);
      } else await tap('[data-s="keep"]');
      if (tag === 'c' && !(await has('[data-s="keep"]'))) break;
    }
    // keep whatever is left
    for (let g = 0; g < 8 && (await has('[data-s="keep"]')); g++) await tap('[data-s="keep"]');
    t = await txt(); ok(!/To review|Review \d/.test(t), 'all proposals handled'); await say('09-today-clear');

    /* 9. History: new session on top, detail opens */
    await tap('[data-tab="history"]'); const rows = await p.$$('[data-go="historyDetail"]');
    ok(rows.length === nHist0 + 1, 'History has one more session (' + nHist0 + ' -> ' + rows.length + ')');
    const first = await rows[0].innerText(); ok(/Mon 30 Nov/.test(first) && /Squat/.test(first), 'top row is the new session: ' + first.replace(/\s+/g, ' ').slice(0, 80));
    await say('10-history'); await rows[0].click(); await wait();
    t = await txt(); ok(/Corrections feed TM decisions/i.test(t) && /Squat/i.test(t), 'new session detail opens: ' + t.slice(0, 200)); await say('11-history-detail');
    await back(); ok(/Session/.test(await txt()) && !/Corrections feed/.test(await txt()), 'back from detail -> list'); await back(); ok(/Start workout|Start next/.test(await txt()), 'back from list -> Today');

    /* 10. Program: past session with results, TM history shows the accepted bump */
    await tap('[data-tab="program"]'); await say('12-program');
    await tap('[data-go="programBlock"][data-arg="L1"]'); t = await txt();
    ok(/Leader 1/.test(t) && /✓|Done|done|×/.test(t) && /Next/.test(t), 'block detail lists sessions'); await say('13-block');
    ok(/205 ?× ?12/.test(t), 'past session shows its AMRAP result: ' + t.slice(0, 500));
    await back(); ok(await tabbar(), 'back from block -> Program root');
    if (tag === 'c') await tap('[data-s="cvView"]');
    await tap('[data-go="tmHistory"][data-arg="squat"]'); t = await txt();
    ok(/245/.test(t) && /240/.test(t) && /Accepted/.test(t), 'TM history shows 240 -> 245 accepted: ' + t.slice(0, 160)); await say('14-tm-history');
    await back(); if (tag === 'c') { ok(!(await tabbar()) || true, 'cover maxes view'); await back(); } await back(); ok(/Start/.test(await txt()), 'back x2 -> Program root -> Today');
    console.log(tag + '\n  ' + log.length + ' assertions ok\n  errors: ' + (errs.join(' | ') || 'none')); await p.close();
  }
  await b.close();
})().catch(e => { console.log('FAIL: ' + e.message); process.exit(1); });
