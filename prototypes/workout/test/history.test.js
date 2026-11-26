const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const S = process.argv[2];
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + S + '/dist/workout-session.html?at=history'); await p.waitForTimeout(300);
    const tap = async sel => { await p.click(sel); await p.waitForTimeout(350); };
    const say = async n => p.screenshot({ path: `${S}/shots/history-${tag}-${n}.png` });
    const txt = async () => (await p.evaluate(() => document.getElementById('app').innerText)).replace(/\s+/g, ' ');
    const bandOk = async what => { // on the cover nothing interactive may sit below y=409 (tab bar excepted)
      if (tag !== 'c') return;
      const bad = await p.evaluate(() => [...document.querySelectorAll('#app button')].filter(e => { const sc = e.closest('.hd-scroll'), r = (sc || e).getBoundingClientRect(); return r.width && r.bottom > 409.5 && !e.closest('.ez-tabbar'); }).map(e => e.className));
      assert.deepStrictEqual(bad, [], what + ' below 409: ' + bad);
    };
    // list
    let t = await txt(); assert(/Fri 27 Nov · Session B/.test(t) && /Deadlift 300 × 9 \(beat 8\)/.test(t), 'list rows: ' + t);
    await say('01-list'); await bandOk('list');
    const geo = await p.evaluate(() => { const s = document.querySelector('[data-keep=hd-list]').getBoundingClientRect(), t = document.querySelector('.ez-tabbar').getBoundingClientRect(); return [s.bottom, t.top]; });
    assert(geo[0] <= geo[1] + 0.5, 'list overlaps tab bar ' + geo);
    // detail
    await tap('[data-arg="h1"]'); t = await txt();
    assert(/Corrections feed TM decisions/.test(t) && /Deadlift · TM 315/i.test(t) && /e1RM 390/.test(t), 'detail: ' + t.slice(0, 300));
    await say('02-detail'); await bandOk('detail');
    // edit AMRAP (deadlift Work 3 = index 6): reps +2, weight -5, Save
    const amrapSel = '[data-s="edit"][data-li="0"][data-si="6"]';
    await tap(amrapSel); await say('03-edit'); await bandOk('edit');
    await tap('[data-f="reps"] .ez-step__btn:last-child'); await tap('[data-f="reps"] .ez-step__btn:last-child');
    await tap('[data-f="weight"] .ez-step__btn:first-child');
    const wv = await p.evaluate(() => document.querySelector('[data-f="weight"] .ez-step__val').innerText.replace(/\s+/g, ' '));
    assert(/295/.test(wv), 'weight stepped by 5: ' + wv);
    await say('04-stepped');
    await tap('[data-s="save"]'); t = await txt(); assert(/295 × 11/.test(t) && /e1RM 403/.test(t), 'saved + recomputed: ' + t.slice(0, 400));
    await say('05-saved');
    // Android back: cancels the edit first, then pops
    await tap(amrapSel); assert(await p.$('.hd-edit'));
    await p.evaluate(() => history.back()); await p.waitForTimeout(350); assert(!(await p.$('.hd-edit')), 'back cancels edit');
    assert(/Corrections feed/.test(await txt()), 'still in detail after cancel');
    await p.evaluate(() => history.back()); await p.waitForTimeout(350); t = await txt(); assert(/History/.test(t) && !/Corrections feed/.test(t), 'back pops to list');
    // skipped session
    await tap('[data-arg="h5"]'); t = await txt(); assert(/skipped/.test(t), 'skipped sets shown'); await say('06-skipped');
    // delete
    await tap('[data-ask="deleteSession"]'); await say('07-delete-dialog'); assert(/Delete this session\?/.test(await txt()));
    await bandOk('dialog');
    await tap('[data-ok]'); t = await txt(); assert(!/Wed 18 Nov/.test(t) && /Fri 27 Nov/.test(t), 'deleted, back on list');
    await say('08-after-delete');
    // keep
    await tap('[data-arg="h4"]'); await tap('[data-ask="deleteSession"]'); await tap('.ez-dialog__acts > [data-a="closeDialog"]');
    assert(/Corrections feed/.test(await txt()), 'keep session stays in detail');
    console.log(tag + '\n  errors: ' + (errs.join(' | ') || 'none')); await p.close();
    assert(!errs.length);
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
