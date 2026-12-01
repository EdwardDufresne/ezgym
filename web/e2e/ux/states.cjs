// UX review rig: the ONE walk through every reachable screen/state at one Razr size, shared by capture.cjs (screenshots + sidecars)
// and ../ux-floors.test.cjs (assertions). Nothing here ships and no app code is touched.
//
//   await walk({ size: 'open'|'cover', onState, onMissing, only? })
//     onState({ page, size, vp, screen, state, workout, notes, floors })   the page is settled on that state
//     onMissing({ size, screen, state, workout, reason })                   a state that could not be reached, and why
//
// Scenarios (each owns a rig, a browser context and a database):
//   first-run     empty DB: Today, empty History, Program, the calibration AMRAP
//   browse        24 seeded sessions: Today (+ review), History, Program, Settings, Print, banners, stale, program switched
//   workout-a     14 seeded sessions (next = Anchor week 1, the AMRAP block): Session A end to end
//   workout-b     same DB, Session B: deadlift, press, bodyweight / pulley / PowerBlock accessories, barbell add, rack rule
//   ring-d1       D1 editing / Not done and the unsynced pill beside the rest chip
//   long-names    a program with very long accessory names
//   storage       IndexedDB blocked
//
// Two things a reader of the screenshots must know. (1) Resting changes nothing about the ring: after Done it shows the NEXT set exactly as
// the set screen does, with the rest clock as a chip above the ring (grey and filling, green READY with the overtime after the target,
// outlined when paused). The `rest cleared` states drop the stored rest and reload to show the same set with no chip (the first set of a
// workout and the set after a superset partner look like that naturally); `rest backdated` states move the rest's start so it is READY.
// (2) On the cover the camera band is the BOTTOM 156 px (y 409..565), see core.cjs.
const path = require('path');
const core = require('./core.cjs');
const { VIEWPORTS, FIXTURES, until, sleep, kvGet, kvPut, scenario, bigProgram, seedHistory, INIT, openApp } = core;
const { chromium } = require('playwright');

/* ------------------------------------------------------------------------------------------------ workout helpers */
function flow(t) {
  const { page } = t;
  const wk = () => kvGet(page, 'workout');
  const curId = async () => { const w = await wk(); const c = w && w.cards[w.focus]; return c && c.steps[c.cur] && c.steps[c.cur].id; };
  const loggedN = async () => { const w = await wk(); return w.cards.reduce((a, c) => a + Object.keys(c.log).length, 0); };
  const tap = async (a) => {
    if (a === 'complete') await page.waitForTimeout(450);          // a second Complete inside 400 ms is a double tap and is ignored
    const n = await loggedN(), s = await curId().catch(() => null), sc = await t.screen();
    await t.click(a);
    await until(async () => (await loggedN()) !== n || (await curId().catch(() => null)) !== s || (await t.screen()) !== sc, 'persisted ' + a);
  };
  const cardIndexOf = (w, id) => w.cards.findIndex((c) => c.steps.some((s) => s.id === id));
  /** Complete sets (AMRAP gets `amrapPlus` extra reps) until `id` is the current set on the ring. */
  async function advanceTo(id, { amrapPlus = 3 } = {}) {
    for (let g = 0; g < 120; g++) {
      const w = await wk(), ti = cardIndexOf(w, id);
      if (ti < 0) throw new Error('no step ' + id);
      if (w.screen === 'cards') {
        if (w.focus !== ti) { await t.click(w.focus < ti ? 'next' : 'prev'); await page.waitForTimeout(120); continue; }
        await t.click('openCard'); await until(async () => (await t.screen()) === 'ring', 'ring'); continue;
      }
      if (w.focus !== ti) { await t.click('cards'); await until(async () => (await t.screen()) === 'cards', 'cards'); continue; }
      const c = w.cards[w.focus], cur = c.steps[c.cur];
      if (cur.id === id) return;
      if (c.done) { await t.click('cards'); await until(async () => (await t.screen()) === 'cards', 'cards'); continue; }
      if (cur.amrap && amrapPlus) for (let i = 0; i < amrapPlus; i++) await page.locator('[data-a="reps"] .ez-step__btn').nth(1).click();
      await tap('complete');
    }
    throw new Error('did not reach ' + id);
  }
  /** Drop the running rest from the stored workout and reload: the ring then shows the set display (see the header). */
  async function clearRest() {
    const w = await wk(); w.rest = null; await kvPut(page, 'workout', w);
    await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
    await until(async () => (await t.screen()) === 'ring', 'ring after reload');
    await page.waitForTimeout(150);
  }
  /** Move the running rest's start back so it is `extra` seconds past its target (READY), and reload. */
  async function overtimeRest(extra = 5) {
    const w = await wk(); w.rest.startedAt = Date.now() - (w.rest.target + extra) * 1000; w.rest.buzzes = 2; await kvPut(page, 'workout', w);
    await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
    await until(async () => (await t.screen()) === 'ring', 'ring after reload');
    await page.waitForTimeout(150);
  }
  const reps = async (dir, n = 1) => { for (let i = 0; i < n; i++) await page.locator('[data-a="reps"] .ez-step__btn').nth(dir > 0 ? 1 : 0).click(); };
  const toCards = async () => { await t.click('cards'); await until(async () => (await t.screen()) === 'cards', 'cards'); };
  const finishCard = async (id) => { await advanceTo(id); };
  return { wk, curId, tap, advanceTo, clearRest, overtimeRest, reps, toCards, finishCard, cardIndexOf };
}
const CLEAR = 'rest cleared in the stored workout (the same set display, no rest chip)';

/* ------------------------------------------------------------------------------------------------ scenarios */
async function firstRun(o) {
  return scenario('first-run', { ...o, ready: '[data-a="start"]' }, async (t) => {
    const { page } = t;
    await t.open();
    await t.state('today', 'first-run-empty-db', { workout: true, notes: 'new database, nothing logged, no review rows' });
    await t.click('tab', '[data-tab="history"]'); await until(async () => (await t.view()) === 'history', 'history');
    await t.state('history', 'empty', { notes: 'no sessions yet' });
    await t.click('tab', '[data-tab="program"]'); await until(async () => (await t.view()) === 'program', 'program');
    await page.waitForTimeout(500);
    await t.state('program', 'timeline-first-run', { notes: 'no session done yet' });
    await t.click('tab', '[data-tab="today"]');
    await until(() => page.locator('[data-a="start"]').count(), 'today');
    // the calibration AMRAP ("AMRAP @ 2 RIR") exists only in the first two sessions
    const f = flow(t);
    await t.click('start'); await until(async () => (await t.screen()) === 'cards', 'cards');
    await t.state('cards', 'first-run-start-calibration', { workout: true, notes: 'first workout ever: squat card, sets not started' });
    await f.advanceTo('squat:work:3', { amrapPlus: 0 });
    await f.clearRest();
    await t.state('ring', 'amrap-calibration-rir', { workout: true, notes: 'first-ever session: AMRAP @ 2 RIR; ' + CLEAR });
    // the 2 RIR cue is the point of the calibration set: both sizes must say it (the cover's weight button reads "AMRAP · 2 RIR")
    if (!/2 RIR/i.test(await t.text())) throw new Error('the calibration AMRAP does not say "2 RIR" on the ' + t.size + ' screen');
  });
}

async function browse(o) {
  let ids;
  return scenario('browse', { ...o, rigOpts: { programsDir: FIXTURES }, seed: async (rig) => { ids = await seedHistory(rig.apiUrl, { sessions: 24 }); }, ready: '[data-a="start"]' }, async (t) => {
    const { page, rig, cover } = t;
    const synced = () => until(async () => (await core.outboxRows(page)).filter((e) => e.status === 'pending').length === 0, 'outbox drained');
    await t.open();
    await until(() => page.locator('[data-review-box]').count(), 'review rows');
    await t.state('today', 'normal-seeded', { workout: true, notes: '24 sessions of history, 5 proposals / suggestions to review' });
    if (!cover) { await t.click('reviewMore'); await t.state('today', 'review-expanded', { workout: true, notes: 'Show N more tapped' }); await t.click('reviewMore'); }
    else t.missing('today', 'review-expanded', 'the cover shows one review row at a time; there is no expand control', { workout: true });

    /* ---------- History ---------- */
    await t.click('tab', '[data-tab="history"]');
    await until(() => page.locator('[data-session]').count().then((n) => n >= 20), 'history list');
    await t.state('history', 'list', { notes: 'newest first, AMRAP results, one skipped / early session' });
    await page.locator('[data-deleted-row]').scrollIntoViewIfNeeded().catch(() => {});
    await t.state('history', 'list-bottom-recently-deleted', { notes: 'scrolled to the Recently deleted row' });
    await page.locator(`[data-session="${ids.ids[23]}"]`).scrollIntoViewIfNeeded();
    await page.locator(`[data-session="${ids.ids[23]}"]`).click();
    await until(() => page.locator('[data-row]').count(), 'detail rows');
    await t.state('history', 'detail-top', { notes: 'newest session (B, Leader 1 wave 1)' });
    await page.evaluate(() => { const r = document.querySelector('[data-row^="chin_up"], [data-row^="curl"]'); if (r) r.scrollIntoView({ block: 'center' }); });
    await t.state('history', 'detail-scrolled-accessories', { notes: 'accessory rows' });
    await t.back(); await until(async () => (await t.view()) === 'history', 'list');
    // an early / skipped session, and a note
    await page.locator(`[data-session="${ids.noteId}"]`).scrollIntoViewIfNeeded();
    await page.locator(`[data-session="${ids.noteId}"]`).click();
    await until(() => page.locator('[data-row]').count(), 'detail note');
    await t.state('history', 'detail-with-note', { notes: 'session 21 has a note' });
    await t.back(); await until(async () => (await t.view()) === 'history', 'list');
    await page.locator(`[data-session="${ids.earlyId}"]`).scrollIntoViewIfNeeded();
    await page.locator(`[data-session="${ids.earlyId}"]`).click();
    await until(() => page.locator('[data-row]').count(), 'detail early');
    await t.state('history', 'detail-ended-early-skipped', { notes: 'session 11: ended early, accessory sets skipped' });
    // edit with steppers: a logged set, then a skipped one
    const logged = page.locator('[data-row][data-status="logged"]').first();
    await logged.scrollIntoViewIfNeeded(); await logged.click();
    await until(() => page.locator('.hd-edit').count(), 'editor');
    await page.locator('[data-a="hreps"] .ez-step__btn').nth(1).click();
    await page.locator('[data-a="hweight"] .ez-step__btn').nth(1).click();
    await t.state('history', 'edit-logged-set-steppers', { notes: 'correcting a logged set, reps +1 and weight +1 step' });
    await t.click('hdCancel');
    const sk = page.locator('[data-row][data-status="skipped"]').first();
    if (await sk.count()) {
      await sk.scrollIntoViewIfNeeded(); await sk.click();
      await until(() => page.locator('.hd-edit').count(), 'editor skipped');
      await t.state('history', 'edit-skipped-set', { notes: 'a skipped set opened for correction' });
      await t.click('hdCancel');
    } else t.missing('history', 'edit-skipped-set', 'no skipped row on this session');
    await t.back(); await until(async () => (await t.view()) === 'history', 'list');
    // delete -> confirm -> undo strip -> undo
    await page.locator(`[data-session="${ids.ids[22]}"]`).scrollIntoViewIfNeeded();
    await page.locator(`[data-session="${ids.ids[22]}"]`).click();
    await until(() => page.locator('[data-row]').count(), 'detail to delete');
    await t.click('askDelete'); await until(() => page.locator('.ez-dialog').count(), 'dialog');
    await t.state('history', 'delete-confirm-dialog', { notes: 'Delete this session?' });
    await t.click('dlgOk'); await until(async () => (await t.view()) === 'history', 'list after delete');
    await until(() => page.locator('.ez-toast__act').count(), 'undo strip');
    await t.state('history', 'delete-undo-strip', { notes: '8 s undo toast on the list' });
    await page.locator('.ez-toast__act').click(); await synced();
    await until(() => page.locator(`[data-session="${ids.ids[22]}"]`).count(), 'restored');
    await page.locator('[data-deleted-row]').scrollIntoViewIfNeeded();
    await t.click('openDeleted'); await until(() => page.locator('[data-deleted]').count(), 'deleted list');
    await t.state('history', 'recently-deleted', { notes: 'the deleted session with Restore' });
    await t.back();

    /* ---------- Program ---------- */
    await t.click('tab', '[data-tab="program"]'); await until(async () => (await t.view()) === 'program', 'program');
    await page.waitForTimeout(700);
    await t.state('program', 'timeline', { notes: 'blocks, you are here' });
    await page.locator('[data-a="progBlock"][data-key="leader_1"]').click();
    await until(() => page.locator('[data-a="progOpen"]').count(), 'block sessions');
    await t.state('program', 'block-sessions', { notes: 'Leader 1 of the current cycle: done sessions with results, plus planned' });
    await page.locator('[data-a="progOpen"]').first().click();
    await t.state('program', 'block-session-open-done', { notes: 'a done session expanded: lifted vs planned, TM used' });
    await t.back(); await t.back(); await until(async () => (await t.view()) === 'program', 'program again');
    await page.locator('[data-a="progBlock"][data-key="anchor"]').click();
    await until(() => page.locator('[data-a="progOpen"]').count(), 'anchor');
    await page.locator('[data-a="progOpen"]').first().click();
    await t.state('program', 'block-anchor-planned-open', { notes: 'Anchor block (planned, current cycle), first session expanded: AMRAP + sets' });
    await t.back(); await t.back(); await until(async () => (await t.view()) === 'program', 'program again 2');
    if (cover) { await t.click('progCv'); await t.state('program', 'training-maxes', { notes: 'cover only: Maxes list' }); }
    else t.missing('program', 'training-maxes', 'on the open screen the maxes share the Program tab root (see timeline)');
    await page.locator('[data-a="progLift"][data-lift="squat"]').click();
    await until(() => page.locator('[data-chart]').count(), 'chart');
    await t.state('program', 'lift-e1rm-chart', { notes: 'squat: e1RM chart over ~24 sessions' });
    await page.locator('.pg-hist').scrollIntoViewIfNeeded();
    await t.state('program', 'lift-tm-history', { notes: 'TM history list: initial, accepted bumps' });
    await t.back(); if (cover) await t.back();
    await until(async () => (await t.view()) === 'program', 'program tab');

    /* ---------- Settings ---------- */
    await t.click('tab', '[data-tab="today"]'); await until(() => page.locator('[data-a="openSettings"]').count(), 'today');
    await t.click('openSettings'); await until(async () => (await t.view()) === 'settings', 'settings');
    await until(() => page.locator('[data-sec="rest"]').count(), 'settings loaded');
    await t.state('settings', 'top', { notes: 'top of Settings' });
    for (const sec of ['sync', 'feedback', 'rest', 'plates', 'incs', 'accs', 'program', 'data', 'app']) {
      if (!(await page.locator(`[data-sec="${sec}"]`).count())) { t.missing('settings', 'section-' + sec, 'section not present'); continue; }
      await page.evaluate((s) => document.querySelector(`[data-sec="${s}"]`).scrollIntoView({ block: 'start' }), sec);
      await t.state('settings', 'section-' + sec, { notes: sec === 'rest' ? 'rest targets, per lift' : sec === 'plates' ? 'plate inventory' : sec === 'program' ? 'program switch' : '' });
    }
    await page.evaluate(() => document.querySelector('[data-sec="accs"]').scrollIntoView({ block: 'start' }));
    await t.click('openDefault'); await until(() => page.locator('.ez-sheet').count(), 'default sheet');
    await t.state('settings', 'sheet-default-accessory', { notes: 'pick the default accessory for a slot' });
    await page.locator('button[data-a="closeSheet"]').first().click();
    await page.evaluate(() => document.querySelector('[data-sec="program"]').scrollIntoView({ block: 'start' }));
    await page.locator('[data-a="askProgram"]:not([aria-current])').first().click();
    await until(() => page.locator('.ez-dialog').count(), 'switch dialog');
    await t.state('settings', 'switch-program-confirm', { notes: 'Switch program? (second program from the test fixtures)' });
    await t.click('closeDialog');
    await t.back(); await until(async () => (await t.view()) === 'today', 'today again');

    /* ---------- Print ---------- */
    await t.click('openPrint'); await until(async () => (await t.view()) === 'print', 'print');
    await t.state('print', 'screen-top', { workout: false, notes: 'the paper copy on screen' });
    await page.locator('[data-print-screen]').evaluate((e) => { e.scrollTop = 700; });
    await t.state('print', 'screen-scrolled');
    await page.emulateMedia({ media: 'print' });
    await t.state('print', 'print-media', { floors: false, notes: 'print stylesheet applied (black on white); not measured by the floors, the app is not on screen' });
    await page.emulateMedia({ media: 'screen' });
    await t.back(); await until(async () => (await t.view()) === 'today', 'today after print');

    /* ---------- banners, stale, program switched (they change what is queued, so last) ---------- */
    await until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker control').catch(() => {});
    rig.flags.down = true;
    await page.locator('[data-a="reviewYes"]').first().click();
    await until(() => page.locator('.banner').count(), 'offline banner');
    await t.state('today', 'not-synced-offline-banner', { workout: true, notes: 'link down, one decision queued' });
    rig.flags.down = false; rig.flags.auth = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => page.locator('.banner.is-auth').count(), 'sign-in banner', 8000).catch(() => {});
    if (await page.locator('.banner.is-auth').count()) await t.state('today', 'sign-in-banner', { workout: true, notes: 'login wall up: Sign in to sync' });
    else t.missing('today', 'sign-in-banner', 'could not force the login-wall banner in this rig', { workout: true });
    rig.flags.auth = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await synced();
    await page.waitForTimeout(500);
    // stale: the cached next session is the one already started
    const st = await kvGet(page, 'state');
    await kvPut(page, 'lastStartedSeq', st.next_session.seq);
    rig.flags.down = true;
    await t.open('[data-waiting]');
    await t.state('today', 'stale-next-session-pending', { workout: true, notes: 'next session loads after your last sets sync' });
    await kvPut(page, 'lastStartedSeq', null); rig.flags.down = false;
    await t.open();
    // program switched: the queued switch hides the old program's session
    await t.click('openSettings'); await until(() => page.locator('[data-sec="program"]').count(), 'settings');
    await page.evaluate(() => document.querySelector('[data-sec="program"]').scrollIntoView({ block: 'start' }));
    rig.flags.down = true;
    await page.locator('[data-a="askProgram"]:not([aria-current])').first().click();
    await until(() => page.locator('.ez-dialog').count(), 'switch dialog 2');
    await t.click('dlgOk');
    await t.back(); await until(async () => (await t.view()) === 'today', 'today after switch');
    await until(() => page.locator('[data-waiting]').count(), 'program switched card', 6000).catch(() => {});
    if (/program switched/i.test(await t.text())) await t.state('today', 'program-switched', { workout: true, notes: 'switch queued offline: the first session of the new program loads once synced' });
    else t.missing('today', 'program-switched', 'the switch did not leave Today in the "Program switched" state; screen shows: ' + (await t.text()).replace(/\s+/g, ' ').slice(0, 160), { workout: true });
    rig.flags.down = false;
  });
}

async function workoutA(o) {
  return scenario('workout-a', { ...o, seed: async (rig) => { await seedHistory(rig.apiUrl, { sessions: 14 }); }, ready: '[data-a="start"]' }, async (t) => {
    const { page, cover } = t, f = flow(t);
    const S = (screen, state, notes, extra = {}) => t.state(screen, state, { workout: true, notes, ...extra });
    await t.open();
    t.missing('ring', 'per-exercise-menu', 'this build has no per-exercise menu: per-exercise actions are the ring\'s fixed slots (Pause, Skip, + Set plus Skip warm-ups, Delete set or Swap where they apply; open shows all six), all covered by the ring states', { workout: true });
    await t.click('start'); await until(async () => (await t.screen()) === 'cards', 'cards');
    await S('cards', 'start-first-card', 'workout just started, squat card, nothing logged');
    await t.click('next'); await page.waitForTimeout(350);
    await S('cards', 'second-card-bench', 'bench card focused');
    await t.click('next'); await page.waitForTimeout(350);
    await S('cards', 'accessory-card', 'a lone accessory card (PowerBlock lateral raise)');
    await t.click('next'); await page.waitForTimeout(350);
    await S('cards', 'add-accessory-card', 'the Add accessory card at the end of the deck');
    await t.click('prev'); await t.click('prev'); await t.click('prev'); await page.waitForTimeout(350);
    // End workout / Discard dialogs (workout barely started)
    await t.click('endAsk'); await until(() => page.locator('.ez-dialog').count(), 'end dialog');
    await S('dialog', 'end-workout-nothing-logged', 'Nothing logged yet: Discard workout is the chalk primary');
    await t.click('closeDialog');
    // ---- squat ----
    await t.click('openCard'); await until(async () => (await t.screen()) === 'ring', 'ring');
    await S('ring', 'empty-bar-first-set', 'first set of the workout: empty bar, no rest running (natural)');
    await f.tap('complete'); await page.waitForTimeout(1200);
    await S('ring', 'rest-running-warmup-next', 'rest running after the bar set; the ring shows warm-up 1, the chip counts the rest');
    await t.click('pause'); await page.waitForTimeout(300);
    await S('ring', 'rest-paused', 'rest paused (Resume lit)');
    await t.click('resume'); await page.waitForTimeout(200);
    await f.clearRest();
    await S('ring', 'warmup-set', 'warm-up 1; ' + CLEAR);
    await f.advanceTo('squat:work:1'); await f.clearRest();
    await S('ring', 'work-set', 'work set 1 (65% x 5); ' + CLEAR);
    await f.advanceTo('squat:work:2'); await f.clearRest();
    await S('ring', 'amrap-before-work-set-2', 'work set 2 with the AMRAP star still ahead on the ring; ' + CLEAR);
    // lift work set 2 much heavier than prescribed (+100 lb): its e1RM then beats the history best, so the summary can show a PR
    // (the summary ranks the last kind="work" set, see the finding about AMRAP steps having kind "amrap")
    if (cover) await t.click('toggleWeight');
    for (let i = 0; i < 20; i++) await page.locator('[data-a="weight"] .ez-step__btn').nth(1).click();
    await f.tap('complete'); await page.waitForTimeout(1500);
    await S('ring', 'rest-before-amrap', 'rest running, the ring shows the AMRAP set (natural)');
    await f.overtimeRest(5);
    await S('ring', 'amrap-ready-overtime', 'rest backdated 5 s past the target: green READY chip with +0:05, the AMRAP set on the ring');
    await f.clearRest();
    await S('ring', 'amrap-at-minimum', 'AMRAP 5+ at the target; ' + CLEAR);
    await f.reps(1, 3);
    await S('ring', 'amrap-stepped-up', 'AMRAP reps stepped +3 ("beat 5")');
    await f.reps(-1, 6);
    const txt = await t.text();
    if (/missed/i.test(txt)) await S('ring', 'amrap-below-minimum-missed', 'AMRAP reps below the minimum: red "missed"');
    else t.missing('ring', 'amrap-below-minimum-missed', 'the reps stepper cannot go below the AMRAP minimum, so the red "missed" state is unreachable from the UI', { workout: true });
    await f.reps(1, 20);
    await f.tap('complete'); await page.waitForTimeout(1200);
    await S('ring', 'rest-after-amrap', 'rest running after a big AMRAP; next = FSL');
    await f.clearRest();
    await S('ring', 'fsl-set', 'FSL set 1 (first set last); ' + CLEAR);
    await f.tap('complete'); await page.waitForTimeout(500);
    await S('ring', 'superset-partner-accessory', 'straight into the superset partner (one-arm PowerBlock row, per side); no rest between FSL and its partner (natural)');
    await f.tap('complete'); await page.waitForTimeout(1200);
    await S('ring', 'rest-superset-next-fsl', 'rest after the partner set; next = FSL set 2 (alternation)');
    // AUX set: add, show, delete
    await t.click('addSet'); await page.waitForTimeout(500);
    await S('ring', 'aux-set-added', '"+ Set" adds an extra AUX set (diamond marker)');
    if (await page.locator('[data-a="deleteAux"]:not(.dis)').count()) { await t.click('deleteAux'); await page.waitForTimeout(400); await S('toast', 'undo-delete-aux', 'AUX set deleted, undo available'); }
    // skip a set -> undo toast
    await t.click('skip'); await page.waitForTimeout(500);
    await S('toast', 'undo-toast-after-skip', 'a set skipped: Undo toast (natural)');
    // mid-workout cards with rest running
    await f.toCards();
    await S('cards', 'mid-workout-rest-running', 'squat card partly done, rest timer in the header');
    // End workout / Discard dialogs once sets are logged
    await t.click('endAsk'); await until(() => page.locator('.ez-dialog').count(), 'end dialog');
    await S('dialog', 'end-workout', 'End the workout? with the not-done count');
    await t.click('dlgOk', '[data-ok="discardAsk"]'); await until(async () => /Discard this workout\?/.test(await t.text()), 'discard dialog');
    await S('dialog', 'discard-confirm', 'Discard this workout? (destructive button)');
    await t.click('closeDialog');
    await f.advanceTo('one_arm_row:5', { amrapPlus: 0 });
    const wAfter = await f.wk();
    void wAfter;
    // finish the squat card: complete all remaining sets
    for (let g = 0; g < 30; g++) { const w = await f.wk(); if (w.cards[0].done) break; if ((await t.screen()) !== 'ring') break; await f.tap('complete'); }
    await page.waitForTimeout(600);
    if ((await t.screen()) === 'ring') await S('ring', 'card-done-all-sets-logged', 'all sets logged on the squat card ("Tap a dot to correct")');
    else t.missing('ring', 'card-done-all-sets-logged', 'finishing a card returns to the cards at once', { workout: true });
    if ((await t.screen()) === 'ring') await f.toCards();
    await S('cards', 'finished-card', 'squat card with the Done tick and its result');
    // ---- bench: plate-heavy loads, FSL + face pull (pulley) ----
    await f.advanceTo('bench:work:2', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'bench-work-set-plates', 'bench work set 2 (multi-plate load); ' + CLEAR);
    await f.advanceTo('bench:amrap:1', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'amrap-odd-plates', 'bench AMRAP with the busiest plate load (25+10+10+5+2.5+1.25 per side); ' + CLEAR);
    await f.reps(1, 2);
    await f.advanceTo('face_pull:1', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'accessory-pulley-face-pull', 'pulley accessory (cable graphic, plate stack); ' + CLEAR);
    // swap sheet
    await t.click('openSwap'); await until(() => page.locator('.ez-sheet').count(), 'swap sheet');
    await page.waitForTimeout(450);
    await S('sheet', 'swap-best-three', 'Swap: best 3 for the slot + More…');
    await t.click('pickMore'); await page.waitForTimeout(450);
    await S('sheet', 'swap-more-list', 'Swap > More…: slot tabs and the full list');
    const tabs = page.locator('[data-a="pickTab"]');
    if (await tabs.count() > 2) { await tabs.nth(2).click(); await page.waitForTimeout(350); await S('sheet', 'swap-more-other-tab', 'a different slot tab'); }
    await page.locator('button[data-a="closeSheet"]').first().click(); await page.waitForTimeout(300);
    await t.click('openSwap'); await page.waitForTimeout(450);
    await page.locator('[data-a="pickSwap"]').first().click(); await until(() => page.locator('.ez-toast').count(), 'swap toast');
    await S('toast', 'undo-toast-after-swap', 'accessory swapped: Undo toast');
    await page.locator('.ez-toast__x').click().catch(() => {});
    // ---- lateral raise (PowerBlock), then the add card ----
    await f.advanceTo('lateral_raise:1', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'accessory-powerblock-lateral-raise', 'PowerBlock accessory (handle colour graphic); ' + CLEAR);
    await f.toCards();
    for (let g = 0; g < 4 && !(await page.locator('[data-a="next"].dis').count()); g++) { await t.click('next'); await page.waitForTimeout(300); }
    await t.click('openCard'); await until(() => page.locator('.ez-sheet').count(), 'add sheet'); await page.waitForTimeout(450);
    await S('sheet', 'add-accessory-list', 'Add accessory: slot tabs, untrained slots first');
    const legs = page.locator('[data-a="pickTab"][data-slot="Legs"]');
    if (await legs.count()) { await legs.click(); await page.waitForTimeout(350); }
    await page.locator('[data-a="pickAdd"][data-name="Barbell RDL"]').click();
    await page.waitForTimeout(700);
    if ((await t.screen()) === 'cards') { await t.click('openCard'); await until(async () => (await t.screen()) === 'ring', 'ring RDL'); }
    await S('ring', 'accessory-barbell-rdl-plates', 'added barbell accessory (RDL): bar graphic with plates (natural first set, no rest from the add)');
    await f.toCards();
    // ---- end of the workout ----
    await t.click('endAsk'); await until(() => page.locator('.ez-dialog').count(), 'end dialog 2');
    await S('dialog', 'end-workout-sets-left', 'End the workout? with N sets not done will be marked skipped');
    await t.click('dlgOk', '[data-ok="end"]'); await until(async () => (await t.view()) === 'complete', 'complete');
    if (!cover) { await page.locator('#note').fill('Squat felt fast. Skipped some FSL, short on time.'); }
    await S('complete', 'pr-proposals-skipped-note', cover ? 'Workout complete: PR chip, proposals, skipped line (cover has no note field)' : 'Workout complete: PR chip, proposals, skipped sets, a typed note');
    await page.locator('.cp-scroll').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await S('complete', 'scrolled-bottom', 'bottom of the summary: proposals, sync, skipped, note');
    await t.click('finishDone'); await until(async () => (await t.view()) === 'today', 'today');
    await until(() => page.locator('[data-a="start"]').count(), 'next session available', 20000);
    await S('today', 'done-for-today-next-session', 'after Done: Session A done, Session B offered');
  });
}

async function workoutB(o) {
  return scenario('workout-b', { ...o, seed: async (rig) => { await seedHistory(rig.apiUrl, { sessions: 15 }); }, ready: '[data-a="start"]' }, async (t) => {
    const { page } = t, f = flow(t);
    const S = (screen, state, notes, extra = {}) => t.state(screen, state, { workout: true, notes, ...extra });
    await t.open();
    await t.click('start'); await until(async () => (await t.screen()) === 'cards', 'cards');
    await S('cards', 'session-b-start', 'Session B: deadlift card first');
    await f.advanceTo('deadlift:amrap:1', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'deadlift-heavy-amrap-plates', 'deadlift AMRAP, heavy multi-plate load (45s, 25s ...); ' + CLEAR);
    await f.advanceTo('curl:1', { amrapPlus: 2 }); await f.clearRest();
    await S('ring', 'accessory-powerblock-curl', 'PowerBlock curl, superset partner of the deadlift FSL; ' + CLEAR);
    await f.advanceTo('press:work:2', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'press-work-set', 'overhead press work set; ' + CLEAR);
    await f.advanceTo('press:amrap:1', { amrapPlus: 0 });
    await S('ring', 'press-rest-before-amrap', 'rest running, next = the overhead press AMRAP (the star sits lowest-right here)');
    await f.clearRest();
    await S('ring', 'press-amrap', 'overhead press AMRAP; ' + CLEAR);
    await f.advanceTo('chin_up:1', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'accessory-bodyweight-chin-up', 'bodyweight accessory (BW, no weight stepper); ' + CLEAR);
    await t.click('openSwap'); await until(() => page.locator('.ez-sheet').count(), 'swap sheet'); await page.waitForTimeout(450);
    await S('sheet', 'swap-rack-rule-pulley-off', 'Swap while press is still to do: pulley options greyed (rack rule)');
    await page.locator('button[data-a="closeSheet"]').first().click();
    await f.advanceTo('triceps_pushdown:1', { amrapPlus: 0 }); await f.clearRest();
    await S('ring', 'accessory-pulley-pushdown', 'pulley triceps pushdown; ' + CLEAR);
  });
}

/** D1 and the sync pill vs the rest chip: sets logged while the link is down (so they sit unsynced) with a rest running, then a logged set opened for editing,
 *  then Not done. These are the states where the pill used to sit under the chip. */
async function ringD1(o) {
  return scenario('ring-d1', { ...o, seed: async (rig) => { await seedHistory(rig.apiUrl, { sessions: 14 }); }, ready: '[data-a="start"]' }, async (t) => {
    const { page, rig } = t, f = flow(t);
    const S = (screen, state, notes, extra = {}) => t.state(screen, state, { workout: true, notes, ...extra });
    await t.open();
    await t.click('start'); await until(async () => (await t.screen()) === 'cards', 'cards');
    await t.click('openCard'); await until(async () => (await t.screen()) === 'ring', 'ring');
    await f.tap('complete'); await page.waitForTimeout(600);        // the empty bar, synced
    rig.flags.down = true;
    await f.tap('complete'); await page.waitForTimeout(600);        // warm-up 1 with the link down: unsynced, rest running
    await until(() => page.locator('.sync-pill, [data-sync-dot], .wk-head .mid').count(), 'sync indicator');
    await S('ring', 'rest-running-not-synced', 'rest running with sets unsynced: the chip owns the pill\'s slot; open says it in the header, cover shows the small count beside the chip');
    await page.locator('.ez-ring-set[data-i="1"]').first().click();
    await until(async () => (await f.wk()).cards[0].editing === true, 'editing');
    await S('ring', 'editing-logged-set', 'D1: a logged set opened for editing (Not done in the fourth slot, Save the one chalk button), rest chip and unsynced indicator both visible');
    await t.click('notDone'); await until(async () => (await f.wk()).cards[0].editing === false, 'cleared');
    await S('ring', 'after-not-done', 'D1: after Not done the set is open again, the rest keeps running');
    rig.flags.down = false;
  });
}

async function longNames(o) {
  const big = bigProgram();
  return scenario('long-names', { ...o, rigOpts: { programsDir: big.empty, env: { EZGYM_PROGRAM_FILE: big.file } }, seed: async (rig) => { await seedHistory(rig.apiUrl, { sessions: 4 }); }, ready: '[data-a="start"]' }, async (t) => {
    const { page } = t, f = flow(t);
    const S = (screen, state, notes, extra = {}) => t.state(screen, state, { workout: true, notes, ...extra });
    await t.open();
    await t.click('start'); await until(async () => (await t.screen()) === 'cards', 'cards');
    await t.click('next'); await t.click('next'); await page.waitForTimeout(400);
    await S('cards', 'long-accessory-name', 'accessory card with a 61-character exercise name');
    await t.click('openCard'); await until(async () => (await t.screen()) === 'ring', 'ring');
    await S('ring', 'long-accessory-name', 'ring screen header/label with a very long accessory name (first set, natural)');
    await f.advanceTo('face_pull:1', { amrapPlus: 0 }).catch(() => {});
    await t.click('openSwap'); await until(() => page.locator('.ez-sheet').count(), 'swap sheet'); await page.waitForTimeout(450);
    await S('sheet', 'swap-title-long-name', 'swap sheet titled with a long accessory name');
    await page.locator('button[data-a="closeSheet"]').first().click();
    await f.toCards().catch(() => {});
    await page.locator('#app').waitFor();
    await t.click('tab', '[data-tab="history"]').catch(() => {});
  });
}

async function storage(o) {
  return scenario('storage', { ...o, init: () => { Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new Error('storage blocked'); } }); }, ready: null }, async (t) => {
    const { page } = t;
    await page.goto(t.rig.url);
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
    await until(() => page.locator('[data-storage-unavailable]').count(), 'storage unavailable message');
    await t.state('today', 'storage-unavailable', { workout: true, notes: 'IndexedDB blocked: Start is off, red message' });
  });
}

const SCENARIOS = { 'first-run': firstRun, browse, 'workout-a': workoutA, 'workout-b': workoutB, 'ring-d1': ringD1, 'long-names': longNames, storage };

async function walk({ size, onState, onMissing, only }) {
  const names = only && only.length ? only : Object.keys(SCENARIOS);
  const errors = [];
  for (const n of names) {
    const r = await SCENARIOS[n]({ size, onState, onMissing });
    errors.push(...r.errors.map((e) => `${n}: ${e}`));
  }
  return { pageErrors: errors };
}

module.exports = { walk, SCENARIOS, ...core };
void path; void sleep; void chromium; void INIT; void openApp;
