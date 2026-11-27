const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const S = process.argv[2];
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + S + '/dist/workout-session.html?at=today'); await p.waitForTimeout(300);
    const tap = async sel => { await p.click(sel); await p.waitForTimeout(350); };
    const say = async n => p.screenshot({ path: `${S}/shots/today-${tag}-${n}.png` });
    const txt = async () => p.evaluate(() => document.getElementById('app').innerText);
    const log = [];
    // nothing may sit below y=409 on cover except the tab bar
    const lowest = async () => p.evaluate(() => { let m = 0; document.querySelectorAll('#app *').forEach(e => { if (e.closest('.ez-tabbar') || e.closest('.band')) return; const r = e.getBoundingClientRect(); if (r.width && r.height && e.children.length === 0) m = Math.max(m, r.bottom); }); return m; });
    await say('01-start');
    let t = await txt(); assert(/Start workout/.test(t) && /Session A/.test(t) && /Mon 30 Nov/.test(t)); log.push('start card ok');
    if (tag === 'c') { assert((await lowest()) <= 337, 'cover content below tab bar: ' + await lowest()); await tap('[data-s="review"]'); await say('02-review'); assert((await lowest()) <= 337); }
    else await say('02-proposals');
    t = await txt(); assert(/Squat work rest/.test(t));
    await tap('[data-s="accept"]'); t = await txt();
    if (tag === 'o') assert(!/Squat work rest/.test(t) && /Face pull/.test(t)); else assert(/Face pull/.test(t));
    log.push('accepted p1');
    await tap('[data-s="keep"]'); await say('03-after');
    t = await txt(); assert(!/Face pull/.test(t) && !/To review/.test(t) && !/Review \d/.test(t)); log.push('kept p2, none left');
    await tap('[data-go="settings"]'); log.push('gear tapped (settings screen is built elsewhere)');
    await p.goto('file://' + S + '/dist/workout-session.html?at=today'); await p.waitForTimeout(300);
    await tap('[data-a="startWorkout"]'); assert(await p.$('[data-a="open"]') || await p.$('.deck'));
    await p.evaluate(() => document.getElementById('tab').click()); await p.waitForTimeout(200);
    await p.evaluate(() => document.getElementById('tab').click());
    await p.keyboard.press('Escape');
    await p.evaluate(() => history.back()); await p.waitForTimeout(400);
    log.push('after back from cards: ' + (await txt()).slice(0, 60).replace(/\n/g, ' '));
    console.log(tag + '\n  ' + log.join('\n  ') + '\n  errors: ' + (errs.join(' | ') || 'none')); await p.close();
  }
  await b.close();
})();
