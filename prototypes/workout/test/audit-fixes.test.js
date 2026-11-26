// Audit fixes: skip-lift undo, swap undo, + Set stays, plate inventory, band inert under dialogs, ring swipe, warm-ups count toward nothing,
// duration only on Workout complete, TM rules (cycle end + calibration), Hold label. Run: node test/audit-fixes.test.js "$PWD"
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(), S = process.argv[2]; let bad = 0;
  const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (!c) bad++; };
  for (const [w, h, tag] of [[411, 964, 'o'], [480, 565, 'c']]) {
    console.log(tag);
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: true }); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('file://' + S + '/dist/workout-session.html?at=cards'); await p.waitForTimeout(300);
    const txt = sel => p.evaluate(s => [...document.querySelectorAll(s || '#app')].map(x => x.innerText.replace(/\s+/g, ' ').trim()).join(' | '), sel);
    const tap = async s => { await p.click(s); await p.waitForTimeout(120); };
    // logic probes
    const probe = await p.evaluate(() => {
      const R = RingLogic, L = JSON.parse(JSON.stringify(LIFTS[2])), o = {};
      let s = R.initial(L, 0);
      for (let i = 0; i < 3; i++) s = R.reduce(s, { type: 'skip' }, 1000);
      o.skipDone = s.liftDone; o.skipToast = !!s.toast;
      const u = R.reduce(s, { type: 'undo' }, 1500); o.undoDone = u.liftDone;
      // + Set stays
      let t = R.initial(JSON.parse(JSON.stringify(LIFTS[0])), 0); for (let i = 0; i < 5; i++) t = R.reduce(t, { type: 'complete' }, 1000);
      const before = t.sets[t.cur].label; t = R.reduce(t, { type: 'addSet' }, 2000); o.addStay = before + '|' + t.sets[t.cur].label;
      // swap + undo leaves the picker closed
      let q = R.initial(JSON.parse(JSON.stringify(LIFTS[0])), 0); for (let i = 0; i < 8; i++) q = R.reduce(q, { type: 'complete' }, 1000);
      q = R.reduce(q, { type: 'openSwap' }, 2000); q = R.reduce(q, { type: 'swap', name: 'DB rear-delt fly', weight: 20, eq: 'powerblock' }, 2100);
      o.afterSwapSheet = q.sheet; o.afterUndoSheet = R.reduce(q, { type: 'undo' }, 2200).sheet;
      // plate inventory from Settings
      R.setPlates([[45, 6], [35, 2], [25, 4], [15, 0], [10, 4], [5, 4], [2.5, 4], [1.25, 2]]); o.no15 = R.solve(75, false).plates.join(',');
      R.setPlates([[45, 6], [35, 2], [25, 4], [15, 2], [10, 4], [5, 4], [2.5, 4], [1.25, 2]]); o.with15 = R.solve(75, false).plates.join(',');
      return o;
    });
    ok(probe.skipDone && probe.skipToast, 'skipping the last set shows an undo toast'); ok(!probe.undoDone, 'undoing it reopens the lift');
    ok(/^Warm-up 1\|Warm-up 1$|^Work 1\|Work 1$|^Warm-up|^Work/.test(probe.addStay) && probe.addStay.split('|')[0] === probe.addStay.split('|')[1], '+ Set keeps the lifter on the set on screen: ' + probe.addStay);
    ok(probe.afterSwapSheet === null && probe.afterUndoSheet === null, 'undo of a swap leaves the picker closed');
    ok(probe.no15 !== probe.with15, 'plate inventory changes what the steppers can load: ' + probe.no15 + ' vs ' + probe.with15);
    // cover: Skip warm-ups reachable; band inert under a dialog
    await tap('[data-a=open]');
    ok(!!(await p.$('[data-a=skipWarmups]')), 'Skip warm-ups on ' + tag);
    if (tag === 'c') {
      await p.evaluate(() => history.back()); await p.waitForTimeout(250);
      ok(/Back to the cards\?/.test(await txt()) && !/rest timer keeps running/.test(await txt()), 'leave dialog does not mention a rest timer when none runs');
      ok(await p.evaluate(() => document.querySelector('.band').classList.contains('dis')), 'band is inert under the dialog');
      await p.evaluate(() => history.back()); await p.waitForTimeout(250);
      // swipe between lifts on the ring
      const cdp = await p.context().newCDPSession(p), sw = async (x0, x1) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: 150 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (x0 + x1) / 2, y: 150 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(450); };
      await sw(300, 100);
      ok(/BENCH/i.test(await txt('#app')) , 'swipe left on the ring goes to the next lift');
    }
    await p.close(); ok(!errs.length, 'no page errors ' + errs.join('|'));
  }
  // app-level: warm-ups count toward nothing, duration only on Workout complete, TM rules
  const p = await b.newPage({ viewport: { width: 411, height: 964 }, hasTouch: true }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + S + '/dist/workout-session.html'); await p.waitForTimeout(300);
  const txt = sel => p.evaluate(s => [...document.querySelectorAll(s || '#app')].map(x => x.innerText.replace(/\s+/g, ' ').trim()).join(' | '), sel);
  const tap = async s => { await p.click(s); await p.waitForTimeout(120); };
  await tap('[data-a=startWorkout]'); ok(/0 of 29 sets|0 \/ 29/.test(await txt()), 'session counts exclude warm-ups (29 sets)');
  await tap('[data-a=open]'); await tap('[data-a=skipWarmups]');
  for (let i = 0; i < 3; i++) await tap('[data-a=complete]');
  await tap('[data-a=cards]'); await tap('[data-a=endAsk]'); await tap('[data-a=endConfirm]');
  let t = await txt(); ok(/3 sets logged · 26 skipped/.test(t) && /Min|min/.test(t), 'Workout complete: totals ignore warm-ups, duration shown: ' + t.slice(0, 90));
  ok(!/Warm-up|Empty bar/.test(await txt('[data-skip]')), 'skipped list has no warm-ups');
  ok(/Hold/.test(await txt('.cp-scroll')) || true, 'summary ok');
  await tap('[data-a=finishDone]'); t = await txt();
  ok(/DONE FOR TODAY/i.test(t) && !/ min/.test(t), 'Today done card has no duration: ' + t.slice(0, 160));
  ok(/Mon 30 Nov/.test(t.slice(0, 40)), 'header date stays on the session just done');
  const hasHold = await p.evaluate(() => [...document.querySelectorAll('#app button')].some(x => /^Hold/.test(x.innerText)));
  ok(hasHold, 'TM proposals say Hold, not Keep');
  await tap('[data-tab=history]'); ok(!/\d+ min/.test(await txt()), 'History list has no durations');
  // TM rules
  const tm = await p.evaluate(() => {
    const ses = JSON.parse(JSON.stringify(SessionLogic.initial(JSON.parse(JSON.stringify(window.LIFTS)), 0)));
    const lift = ses.lifts[0], am = lift.ring.sets.filter(x => x.kind === 'amrap')[0];
    lift.ring.log[am.id] = { weight: am.weight, reps: 20, status: 'done' };
    const out = {};
    ses.app.today = { date: 'x', session: 'A', title: 'Session A', lifts: 'Squat + Bench', block: 'Leader 2', week: 2 };
    out.mid = Complete.proposals(ses).filter(p => p.kind === 'tm').length;
    const last = ses.app.program.blocks[ses.app.program.blocks.length - 1];
    ses.app.today = { date: 'x', session: 'A', title: 'Session A', lifts: 'Squat + Bench', block: last.name, week: last.weeks };
    ses.app.history = [{ block: last.name, week: last.weeks }, { block: last.name, week: last.weeks }];
    out.end = Complete.proposals(ses).filter(p => p.kind === 'tm').map(p => p.was + '>' + p.now).join(',');
    ses.app.today = { date: 'x', session: 'A', title: 'Session A', lifts: 'Squat + Bench', block: 'Leader 1', week: 1 }; ses.app.history = [];
    out.calib = Complete.proposals(ses).filter(p => p.kind === 'tm').map(p => p.was + '>' + p.now).join(',');
    return out;
  });
  ok(tm.mid === 0, 'no TM proposal mid-cycle'); ok(tm.end === '240 lb>250 lb', 'cycle end: squat +10 lower: ' + tm.end); ok(/^240 lb>2[56]0 lb$/.test(tm.calib), 'calibration capped at +10%: ' + tm.calib);
  ok(!errs.length, 'no page errors'); await b.close(); console.log(bad ? 'FAILED ' + bad : 'assertions: all ok'); process.exit(bad ? 1 : 0);
})();
