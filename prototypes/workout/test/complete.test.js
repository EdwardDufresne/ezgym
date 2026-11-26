// Workout complete + pickers, open (411x964) and cover (480x565).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const S = process.argv[2]; let bad = 0;
  const ok = (c, m) => { if (!c) { bad++; console.log('  FAIL: ' + m); } };
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    const load = async () => { await p.goto('file://' + S + '/dist/workout-session.html?at=cards'); await p.waitForTimeout(300); };
    await load();
    const tap = async sel => { await p.click(sel); await p.waitForTimeout(350); };
    const say = async n => p.screenshot({ path: `${S}/shots/${tag}-cx-${n}.png` });
    const txt = async sel => p.evaluate(s => [...document.querySelectorAll(s)].map(x => x.innerText.replace(/\s+/g, ' ').trim()).join(' | '), sel);
    const walk = async (name, upto) => {
      await p.evaluate(() => document.getElementById('tab').click());
      await p.evaluate(n => [...document.querySelectorAll('#drawer button[data-w]')].find(x => x.textContent === n).click(), name);
      for (let i = 0; i < upto; i++) { await p.evaluate(k => document.querySelector(`#drawer button[data-st="${k}"]`).click(), i); await p.waitForTimeout(150); }
      await p.evaluate(() => document.getElementById('tab').click()); await p.waitForTimeout(250);
    };
    const bottom = async sel => p.evaluate(s => document.querySelector(s).getBoundingClientRect().bottom, sel);
    const back = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(300); };
    const noSheet = async lbl => ok(!(await p.$('.ez-sheet')), lbl);

    /* ---- swap picker: top 3 + More ---- */
    await tap('[data-a="open"]'); for (let i = 0; i < 8; i++) await tap('[data-a="complete"]');
    await tap('[data-a="openSwap"]'); await say('01-swap-top');
    const names = await txt('[data-a="swap"] .label'); ok(names.split('|').length === 3, 'three alternatives: ' + names);
    ok(!/Pulley|Face pull/.test(names), 'no pulley options on squat: ' + names);
    ok(/No pulley/.test(await txt('.ez-sheet__meta')), 'rule meta line shown');
    ok(!!(await p.$('[data-a="pickMore"]')), 'More present');
    if (tag === 'c') { const bb = await bottom('.ez-sheet'); ok(bb <= 409.5, 'cover swap sheet above y409: ' + bb); }
    await tap('[data-a="pickMore"]'); await say('02-swap-more');
    ok((await txt('.pk-tabs [data-a]')).split('|').length === 7, 'seven slot tabs');
    if (tag === 'c') { const bb = await bottom('.ez-sheet'); ok(bb <= 409.5, 'cover more sheet above y409: ' + bb);
      const rh = await p.evaluate(() => document.querySelector('.pk-list .ez-opt').getBoundingClientRect().height); ok(rh >= 72, 'cover rows 72px: ' + rh); }
    await tap('[data-a="pickTab"][data-slot="Legs"]'); ok(/Barbell RDL/.test(await txt('.pk-list')), 'Legs tab lists RDL'); await say('03-swap-legs');
    await tap('[data-a="pickTab"][data-slot="Upper back"]'); ok(!(await p.$('.pk-list [data-a="swap"] [data-name="Face pull"]')) && (await p.$$('.pk-list .pk-off')).length === 1, 'Face pull shown dimmed, not pickable, on squat day');
    await back(); ok(!!(await p.$('[data-a="pickMore"]')), 'back from More returns to top 3');
    await back(); await noSheet('back closes the swap sheet');
    await tap('[data-a="openSwap"]'); await p.click('.ez-scrim', { position: { x: 5, y: 5 } }); await p.waitForTimeout(350); await noSheet('scrim closes');
    await tap('[data-a="openSwap"]'); await tap('.ez-sheet__head .ez-ibtn'); await noSheet('X closes');
    await tap('[data-a="openSwap"]'); await tap('[data-a="pickMore"]'); await tap('[data-a="pickTab"][data-slot="Pull"]'); await tap('.pk-list [data-a="swap"]'); await noSheet('pick closes');
    ok(/Swapped to/.test(await txt('.ez-toast')), 'swap toast');
    await tap('.ez-toast__x');
    await tap('[data-a="openSwap"]'); await tap('[data-a="pickMore"]'); await tap('[data-a="pickTab"][data-slot="Pull"]');
    ok(/recent/.test((await txt('.pk-list .ez-opt')).split('|')[0]), 'recent choice ranked first');
    await tap('.ez-sheet__head .ez-ibtn');

    /* ---- add accessory opens on untrained slots ---- */
    await load();
    await tap('[data-a="next"]'); await tap('[data-a="next"]'); await tap('[data-a="next"]'); await tap('[data-a="open"]'); await say('04-add');
    const tabs = (await txt('.pk-tabs [data-a]')).split(' | '); ok(tabs.slice(0, 4).join() === 'Push,Arms,Core,Legs', 'untrained slots first: ' + tabs);
    ok(/Push/.test(await txt('.pk-tabs .is-selected')), 'opens on Push');
    if (tag === 'c') { const bb = await bottom('.ez-sheet'); ok(bb <= 409.5, 'cover add sheet above y409: ' + bb); }
    await tap('.pk-list [data-a="add"]'); await noSheet('add closes on pick');

    /* ---- Workout complete: strong day ---- */
    await load();
    await walk('Workout complete', 3); await say('05-complete');
    ok(/Workout complete/.test(await txt('h1')), 'complete screen');
    ok(/\d+ min/.test(await txt('.cp-min')), 'duration shown');
    const sq = await txt('.cp-res[data-lift="squat"]'); ok(/205 × 9/.test(sq) && /Beat 8 · \+1/.test(sq), 'squat result vs beat: ' + sq);
    ok(/e1RM 267/.test(sq), 'e1RM 267: ' + sq);
    ok(!/PR/.test(sq), 'no PR badge against empty history');
    const pr = await txt('[data-prop]'); ok(/Face pull/.test(pr) && !/One-arm row/.test(pr), 'proposals listed (no row bump past the 50 lb PowerBlock max): ' + pr);
    if (tag === 'o') ok(!!(await p.$('#note')), 'note field on open'); else ok(!(await p.$('#note')), 'no note field on cover');
    if (tag === 'c') { const bb = await bottom('[data-a="finishDone"]'); ok(bb <= 409.5, 'cover Done above band: ' + bb); }
    if (tag === 'o') await p.fill('#note', 'felt good');
    await tap('[data-a="finishDone"]'); await say('06-after-done');
    const st = await p.evaluate(() => { document.getElementById('tab').click(); const t = document.getElementById('drawer').innerText; document.getElementById('tab').click(); return t; });
    ok(/Workout saved to History/.test(st) && !(await p.$('.cp-res')), 'saved and left the summary');

    /* ---- PR on a second session, then red + skipped ---- */
    await walk('PR on a second session', 4); await say('07-pr');
    const sq2 = await txt('.cp-res[data-lift="squat"]'); ok(/PR/.test(sq2), 'PR badge on 2nd session: ' + sq2); ok(/Beat 8 · \+7/.test(sq2), 'beat by 7: ' + sq2);
    await load();
    await tap('[data-a="open"]'); for (let i = 0; i < 6; i++) await tap('[data-a="complete"]');
    await p.click('[data-a="reps"] .ez-step__btn'); await p.waitForTimeout(200); await tap('[data-a="complete"]');
    await tap('[data-a="cards"]'); await tap('[data-a="endAsk"]'); await tap('[data-a="endConfirm"]'); await say('08-missed');
    const m = await txt('.cp-res[data-lift="squat"]'); ok(/205 × 4/.test(m) && /Missed/.test(m), 'missed below minimum: ' + m);
    const same = await p.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--red)'; document.body.appendChild(e); const c = getComputedStyle(e).color; e.remove(); return c === getComputedStyle(document.querySelector('.cp-res[data-lift="squat"] .cp-line')).color; });
    ok(same, 'missed line is red');
    ok(/Bench/.test(await txt('[data-skip]')), 'skipped sets listed');
    await back(); ok(!!(await p.$('.cp-res')) === true && /Save the workout\?/.test(await txt('.ez-dialog')), 'android back on summary asks first and stays'); await tap('.ez-dialog [data-a="finishDone"]'); ok(!!(await p.$('.cp-res')) === false, 'confirming saves and leaves');
    console.log(tag + '\n  errors: ' + (errs.join(' | ') || 'none')); await p.close();
  }
  await b.close(); console.log(bad ? 'FAILED ' + bad : 'assertions: all ok'); process.exit(bad ? 1 : 0);
})();
