// Picker lists: every slot shows its full approved list (excluded rows dimmed with a reason), the list scrolls, both sizes.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const S = process.argv[2]; let bad = 0;
  const ok = (c, m) => { if (!c) { bad++; console.log('  FAIL: ' + m); } };
  const TOTAL = { Pull: 5, 'Upper back': 2, Shoulders: 3, Push: 4, Arms: 9, Core: 3, Legs: 5 };
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    const load = async () => { await p.goto('file://' + S + '/dist/workout-session.html?at=cards'); await p.waitForTimeout(300); };
    const tap = async sel => { await p.click(sel); await p.waitForTimeout(250); };
    const say = async n => p.screenshot({ path: `${S}/shots/${tag}-pk-${n}.png` });
    const info = () => p.evaluate(() => {
      const l = document.querySelector('.pk-list'), s = document.querySelector('.ez-sheet').getBoundingClientRect(), t = document.querySelector('.pk-tabs');
      const o = document.querySelector('.pk-list .ez-opt');
      return { rows: l.querySelectorAll('.ez-opt').length, off: l.querySelectorAll('.pk-off').length, on: l.querySelectorAll('[data-a]').length,
        sh: l.scrollHeight, ch: l.clientHeight, bottom: s.bottom, rowH: o && o.getBoundingClientRect().height, chipH: document.querySelector('.pk-tabs .ez-chip').getBoundingClientRect().height,
        tabsScroll: t.scrollWidth > t.clientWidth, vis: [...l.querySelectorAll('.ez-opt')].filter(x => { const r = x.getBoundingClientRect(), q = l.getBoundingClientRect(); return r.top >= q.top - 1 && r.bottom <= q.bottom + 1; }).length };
    });
    const slots = async mode => {
      for (const s of Object.keys(TOTAL)) {
        await tap(`[data-a="pickTab"][data-slot="${s}"]`); const i = await info();
        ok(i.rows === TOTAL[s], `${tag} ${mode} ${s} shows ${i.rows}/${TOTAL[s]}`);
        ok(i.on + i.off === i.rows, `${tag} ${mode} ${s} every row is pickable or marked`);
        if (tag === 'c') { ok(i.bottom <= 409.5, `${tag} ${mode} ${s} sheet above y409: ${i.bottom}`); ok(i.rowH >= 72, `${mode} ${s} row 72: ${i.rowH}`); }
        if (i.sh > i.ch + 1) {   // scrolls: reach the last row
          await p.evaluate(() => { document.querySelector('.pk-list').scrollTop = 99999; }); await p.waitForTimeout(100);
          const st = await p.evaluate(() => { const l = document.querySelector('.pk-list'), r = [...l.querySelectorAll('.ez-opt')].pop().getBoundingClientRect(); return [l.scrollTop, r.bottom <= l.getBoundingClientRect().bottom + 1]; });
          ok(st[0] > 0 && st[1], `${tag} ${mode} ${s} scrolls to last row`);
        }
      }
    };
    /* add accessory (squat day, 3 cards in) */
    await load(); for (let k = 0; k < 3; k++) await tap('[data-a="next"]'); await tap('[data-a="open"]');
    let i = await info(); ok(i.chipH >= (tag === "c" ? 71.5 : 48), `${tag} chip height ${i.chipH}`);
    ok(i.tabsScroll, 'chip strip scrolls (edge fade cue)');
    await tap('[data-a="pickTab"][data-slot="Pull"]'); i = await info();
    ok(i.rows === 5 && i.off === 3 && i.on === 2, `${tag} add Pull: 5 rows, 2 pickable, 3 excluded: ${JSON.stringify(i)}`);
    const lt = await p.innerText('.pk-list'); ok(/No pulley while the squat/.test(lt) && /Already in today/.test(lt), 'reasons shown');
    await say('add-pull'); await tap('[data-a="pickTab"][data-slot="Arms"]'); await say('add-arms');
    if (tag === 'c') { i = await info(); ok(i.vis >= 3, `cover shows >=3 full rows: ${i.vis}`); ok(i.sh > i.ch, 'Arms list scrolls inside the sheet'); }
    await slots('add');
    for (const s of ['Legs', 'Core']) { await tap(`[data-a="pickTab"][data-slot="${s}"]`); await say('add-' + s.toLowerCase()); }
    /* swap More (squat day, first lift) */
    await load(); await tap('[data-a="open"]'); for (let k = 0; k < 8; k++) await tap('[data-a="complete"]');
    await tap('[data-a="openSwap"]'); await tap('[data-a="pickMore"]'); await say('swap-more');
    await tap('[data-a="pickTab"][data-slot="Pull"]'); i = await info(); ok(i.rows === 5, `${tag} swap Pull rows ${i.rows}`);
    await slots('swap'); await tap('[data-a="pickTab"][data-slot="Pull"]'); await say('swap-pull');
    ok(!errs.length, 'page errors: ' + errs); await p.close();
  }
  await b.close(); console.log(bad ? 'FAILED ' + bad : 'errors: none');
  process.exit(bad ? 1 : 0);
})();
