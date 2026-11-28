// ezgym app shell: boot, state, rendering, input. The rules live in logic/*.js (pure, tested with node);
// this file wires them to IndexedDB, the network, the service worker and the DOM.
import { openStore, randomId } from './store.js';
import { createEngine } from './sync.js';
import { postEvents, getState, getHistory } from './api.js';
import { classifyResponse } from './logic/outbox.js';
import { startWorkout, reduce, isActive, summary, loggedCount, discardWorkout } from './logic/session.js';
import { restoreWorkout, initialView } from './logic/draft.js';
import { routeBack, mayClose } from './logic/back.js';
import { buzzDue, restView, mmss, BUZZ_PATTERNS } from './logic/rest.js';
import { decisionEvent } from './logic/proposals.js';
import { installBackTrap, createWakeLock, vibrate } from './platform.js';
import { setupUpdates } from './update.js';
import { attach as attachSwipe } from './swipe.js';
import { VERSION } from './version.js';
import { syncBanner, esc } from './ui/common.js';
import { renderToday, nextIsStale, reviewOf } from './ui/today.js';
import { renderRing, stepIndexFromRing } from './ui/ring.js';
import { renderCards } from './ui/cards.js';
import { renderPicker, newPick, afterPicker } from './ui/pickers.js';
import { renderComplete } from './ui/complete.js';
import { renderHistory, renderProgram } from './ui/lists.js';
import { renderSettings } from './ui/settings.js';
import { renderPrint } from './ui/print.js';

const root = document.getElementById('app');
const EZ = window.EZ;
const app = {
  view: 'today', nav: [], dialog: null, toast: null, adjustWeight: false, pick: null, reviewMore: false, reviewOpen: false, note: '',
  w: null, cache: null, history: [], historyLoaded: false, lastTop: {}, decided: {}, doneToday: null, lastStartedSeq: null, store: null,
  syncView: { kind: 'idle', pending: 0, rejected: 0, text: '', entries: [] }, bannerOn: false,
  version: '', updateWaiting: false,
  rev: 0,          // the workoutRev this window last read or wrote: commit() refuses to save over a newer one (another window)
};
let engine, wake, backTrap, sw;
let booted = false;   // the first render has been attempted: before that, sync changes only update state
let chain = Promise.resolve();
const now = () => Date.now();
const cover = () => window.innerHeight < 700;
const settings = () => ({ ...((app.w && app.w.rx.settings) || {}), ...((app.cache && app.cache.settings) || {}) });
const programId = () => (app.cache && app.cache.program && app.cache.program.id) || (app.w && app.w.programId);

/* ---------- persistence ---------- */
async function persist({ w, events = [], set = {}, del = [] }) {
  const kv = { ...set };
  if (w !== undefined) { kv.workout = w; kv.workoutActive = isActive(w); }
  // Any write that replaces or deletes the workout must come from the newest copy of it. Two windows
  // (the installed app plus a browser tab) share one database; a stale one must never overwrite the other.
  const guarded = w !== undefined || del.includes('workout');
  let entries;
  try {
    entries = await app.store.commit({ set: kv, del, events, ...(guarded ? { expectRev: app.rev } : {}) });
  } catch (err) {
    if (err && err.name === 'StaleError') await reloadWorkout();   // nothing was written: show what the other window did
    throw err;
  }
  if (guarded) { app.rev += 1; tell(); }
  if (w !== undefined) app.w = w;
  if (events.length) { engine.refreshView(); engine.kick(); }
  return entries;
}
let bc = null;
function tell() { try { if (bc) bc.postMessage({ rev: app.rev }); } catch { /* optional */ } }
/** Re-read the workout from the store (another window changed it, or a save was refused as stale). */
async function reloadWorkout() {
  const rev = (await app.store.get('workoutRev')) || 0;    // rev first: a newer workout with an older rev only causes one more refusal, never an overwrite
  const saved = await app.store.get('workout');
  app.rev = rev;
  const r = saved ? restoreWorkout(saved) : { w: null };
  app.w = r.w || null;
  app.dialog = null; app.pick = null; app.adjustWeight = false;
  if (!app.w) { if (app.view === 'workout' || app.view === 'complete') app.view = 'today'; app.nav = []; }
  else if (app.w.ended) app.view = 'complete';
  else if (app.view === 'complete') app.view = initialView(app.w);
  app.doneToday = (await app.store.get('doneToday')) || (app.w ? app.doneToday : null);
  app.lastStartedSeq = (await app.store.get('lastStartedSeq')) ?? null;   // another window may have discarded the workout and put the session back
  app.cache = (await app.store.get('state')) || app.cache;
  if (isActive(app.w) && app.view === 'workout') wake.acquire(); else wake.release();
  render();
}
/** If another window moved the workout on, pick that up. */
function syncFromStore() {
  chain = chain.then(async () => { if (((await app.store.get('workoutRev')) || 0) !== app.rev) await reloadWorkout(); }).catch((err) => console.error(err));
}
const guard = (p) => p.catch((err) => {
  console.error(err);
  toast(err && err.name === 'StaleError' ? 'This workout was changed in another window. Showing the latest.' : 'Could not save. Try again.');
});
function act(a) { chain = chain.then(() => guard(doAct(a))); return chain; }
async function doAct(a) {
  if (!app.w) return;
  const { w, events } = reduce(app.w, a, { now: now(), settings: settings(), newId: randomId });
  if (w === app.w && !events.length) return;
  const set = {};
  if (a.type === 'end') {
    const sm = summary(w, now());
    app.doneToday = { title: w.title, seq: w.seq, done: sm.done, skipped: sm.skipped, minutes: sm.minutes, early: w.endedEarly };
    Object.assign(set, { doneToday: app.doneToday, accW: w.accW, recents: w.recents });
  }
  if (a.type === 'swap' || a.type === 'addAccessory') set.recents = w.recents;
  await persist({ w, events, set });
  if (a.type === 'end') { app.view = 'complete'; app.dialog = null; app.pick = null; wake.release(); }
  if (['swap', 'addAccessory', 'complete', 'skip', 'skipWarmups', 'deleteAux', 'cards'].includes(a.type)) app.pick = null;
  if (a.type !== 'toggleWeight' && a.type !== 'step') app.adjustWeight = false;
  render();
}

/* ---------- state from the server ---------- */
async function refreshState() {
  const { res, json } = await getState({ fresh: true });
  if (classifyResponse(res) === 'ok' && json && json.next_session) {
    app.cache = json;
    const pending = new Set((json.pending_proposals || []).map((p) => p.id));
    const decided = Object.fromEntries(Object.entries(app.decided).filter(([id]) => pending.has(id)));
    app.decided = decided;
    await app.store.commit({ set: { state: json, decided } });
    render();
  }
  await refreshHistory();
}
async function refreshHistory() {
  const { res, json } = await getHistory();
  if (classifyResponse(res) !== 'ok' || !json) return;
  const list = Array.isArray(json) ? json : json.sessions || json.history || [];
  app.history = list; app.historyLoaded = true; app.lastTop = lastTops(list);
  await app.store.set('history', list);
  render();
}
function lastTops(list) {
  const out = {};
  for (const h of list) { if (h.status !== 'done') continue; for (const t of h.top_sets || []) if (!out[t.lift] && t.weight) out[t.lift] = { weight: t.weight, reps: t.reps }; }
  return out;
}

/* ---------- actions ---------- */
function toast(text) { app.toast = { text, until: now() + 4000 }; render(); }
function signIn() { window.location.assign(new URL('./?signin=' + now(), window.location.href).href); }
let starting = false;   // set before the first await: a second tap on Start while the first is saving must not create a second session
async function start() {
  const rx = app.cache && app.cache.next_session;
  if (!rx || app.w || starting) return;
  if ((app.store && app.store.unavailable) || app.renderFailed) return toast(app.renderFailed ? 'Your saved workout could not be shown, so a new one cannot start.' : 'Storage unavailable. Workouts can\'t be saved on this phone.');
  if (nextIsStale(app.cache, app.lastStartedSeq)) return;
  starting = true;
  try { await doStart(rx); } finally { starting = false; }
}
async function doStart(rx) {
  const accW = (await app.store.get('accW')) || {}, recents = (await app.store.get('recents')) || [];
  if (app.w) return;
  const { w, events } = startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: randomId(), now: now(), accW, recents });
  app.doneToday = null; app.note = '';
  await persist({ w, events, set: { lastStartedSeq: rx.seq }, del: ['doneToday', 'noteDraft'] });
  app.lastStartedSeq = rx.seq; app.view = 'workout'; app.adjustWeight = false; app.pick = null;
  wake.acquire(); render();
}
async function changeSettings(changes) {
  const cache = app.cache ? { ...app.cache, settings: { ...app.cache.settings, ...changes } } : app.cache;
  await persist({ events: [{ type: 'settings_changed', program_id: programId(), payload: { changes } }], set: cache ? { state: cache } : {} });
  app.cache = cache; wake.acquire(); render();
}
function goHome() { app.dialog = null; app.view = 'today'; app.pick = null; return doAct({ type: 'view', view: 'today' }); }
async function finishDone() {
  app.dialog = null;
  const text = (app.note || '').trim();
  if (app.w && text) await doAct({ type: 'note', text });
  await persist({ w: undefined, del: ['workout', 'workoutActive', 'noteDraft'] }); app.w = null; app.note = '';
  app.view = 'today'; render();
  engine.flush();
}
/** Throw the workout away: queue session_deleted, drop the saved workout (releases the update gate), put the same session back on Today. */
async function discard() {
  const w = app.w;
  if (!w || w.ended) { app.dialog = null; return render(); }
  const d = discardWorkout(w, app.cache);
  const set = { lastStartedSeq: d.lastStartedSeq };
  if (d.cache) set.state = d.cache;
  await persist({ w: undefined, events: d.events, set, del: ['workout', 'workoutActive', 'noteDraft', 'doneToday'] });
  app.w = null; app.note = ''; app.cache = d.cache; app.lastStartedSeq = d.lastStartedSeq; app.doneToday = null;
  app.dialog = null; app.view = 'today'; app.nav = []; app.pick = null; app.adjustWeight = false;
  wake.release(); render();
  engine.flush();
}
async function decide(id, accept) {
  const r = reviewOf(app).find((x) => x.id === id);
  if (!r) return;
  const decided = { ...app.decided, [id]: accept ? 'accept' : 'hold' };
  app.decided = decided;
  await persist({ events: [decisionEvent(r, accept, programId())], set: { decided } });
  render();
}
function openPicker(mode) { app.pick = newPick(app.w, mode); render(); }

const ACTIONS = {
  start: () => guard(start()),
  resumeWorkout: () => { app.view = 'workout'; app.adjustWeight = false; wake.acquire(); return doAct({ type: 'view', view: 'workout' }); },
  retryLoad: () => engine.flush(),
  openPrint: () => { if (app.view !== 'print') app.nav.push(app.view); app.view = 'print'; render(); },     // a sub-screen: Back pops to where you were, the workout is untouched
  printNow: () => { try { window.print(); } catch { toast('This browser cannot print.'); } },
  openSettings: () => { app.nav.push(app.view); app.view = 'settings'; render(); },
  popScreen: () => { app.view = app.nav.pop() || 'today'; render(); },
  tab: (el) => { app.view = el.dataset.tab; app.nav = []; if (app.view === 'history') refreshHistory(); render(); },
  syncNow: (el) => (app.syncView.kind === 'auth' || (el && el.dataset.signin) ? signIn() : engine.flush()),
  signin: signIn,
  retryRejected: () => guard(engine.retryRejected()),
  reviewYes: (el) => guard(decide(el.dataset.id, true)),
  reviewNo: (el) => guard(decide(el.dataset.id, false)),
  reviewMore: () => { app.reviewMore = !app.reviewMore; render(); },
  reviewOpen: () => { app.reviewOpen = !app.reviewOpen; render(); },
  endAsk: () => { app.dialog = 'end'; render(); },
  closeDialog: () => { app.dialog = null; render(); },
  toggleWeight: () => { app.adjustWeight = !app.adjustWeight; render(); },
  finishDone: () => guard(finishDone()),
  toggleBuzz: () => guard(changeSettings({ rest_buzz: settings().rest_buzz === false })),
  toggleAwake: () => guard(changeSettings({ keep_awake: settings().keep_awake === false })),
  openCard: () => { if (app.w.focus >= app.w.cards.length) return openPicker('add'); return act({ type: 'openCard' }); },
  openSwap: () => openPicker('swap'),
  pickMore: () => { app.pick = { ...app.pick, more: true, tab: app.pick.tab }; render(); },
  pickTab: (el) => { app.pick = { ...app.pick, tab: el.dataset.slot }; render(); },
  closeSheet: () => { app.pick = null; render(); },
  pickSwap: (el) => act({ type: 'swap', name: el.dataset.name }),
  pickAdd: (el) => { const row = app.w.catalog.find((c) => c.name === el.dataset.name); return act({ type: 'addAccessory', row }); },
  none: () => {},
};
const RING = new Set(['complete', 'back', 'skip', 'skipWarmups', 'addSet', 'deleteAux', 'pause', 'resume', 'cancelEdit', 'cards', 'prev', 'next']);
const DIALOG_OK = {
  goHome: () => goHome(),
  leaveRing: () => act({ type: 'cards' }).then(() => { app.dialog = null; render(); }),
  end: () => act({ type: 'end' }),
  discardAsk: () => { app.dialog = 'discard'; render(); },
  discard: () => guard(discard()),
  finishDone: () => guard(finishDone()),
  exitApp: () => { if (mayClose('exitApp', app.view)) { app.dialog = null; backTrap.close(); } },
};

root.addEventListener('click', (e) => {
  if (app.w && app.view === 'workout' && app.w.screen === 'ring' && !app.dialog && !app.pick) {
    const idx = stepIndexFromRing(e.target, e.clientX, e.clientY);
    if (idx >= 0) return act({ type: 'open', i: idx });
  }
  if (app.dialog && e.target.classList.contains('ez-scrim')) { app.dialog = null; return render(); }
  if (e.target.closest('.ez-toast__x') && app.w && app.w.undo) return act({ type: 'dismiss' });
  if (e.target.closest('.ez-toast__act') && app.w && app.w.undo) return act({ type: 'undo' });
  if (app.w && app.view === 'workout' && app.w.screen === 'cards' && !app.dialog && !app.pick && !e.target.closest('[data-a]')) {
    const c = e.target.closest('.dcard');
    if (c) { const i = +c.dataset.i; return i === app.w.focus ? ACTIONS.openCard() : act({ type: 'focus', i }); }
  }
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.getAttribute('data-a');
  if (a === 'weight' || a === 'reps') {
    const b = e.target.closest('.ez-step__btn'); if (!b) return;
    return act({ type: 'step', field: a, dir: b === el.querySelectorAll('.ez-step__btn')[0] ? -1 : 1 });
  }
  if (a === 'offset') {
    const b = e.target.closest('.ez-step__btn'); if (!b) return;
    const cur = settings().second_buzz_offset_s == null ? 180 : settings().second_buzz_offset_s;
    const dir = b === el.querySelectorAll('.ez-step__btn')[0] ? -1 : 1;
    return guard(changeSettings({ second_buzz_offset_s: Math.max(0, Math.min(1800, cur + dir * 30)) }));
  }
  if (a === 'dlgOk') return DIALOG_OK[el.dataset.ok] && DIALOG_OK[el.dataset.ok]();
  if (a === 'pause' && !(app.w && app.w.rest)) return;
  if (a === 'cards' || a === 'prev' || a === 'next') return act({ type: a });
  if (RING.has(a)) return act({ type: a });
  if (ACTIONS[a]) return ACTIONS[a](el);
});
// the summary note is kept on disk as you type, so a killed app does not lose it (boot sends it)
root.addEventListener('input', (e) => { if (e.target && e.target.id === 'note') { app.note = e.target.value; app.store.set('noteDraft', app.note).catch(() => {}); } });

/* swipes: the card deck, and lift to lift in the ring */
attachSwipe(root, {
  deck: { enabled: () => app.view === 'workout' && app.w && app.w.screen === 'cards' && !app.dialog && !app.pick, index: () => app.w.focus, count: () => app.w.cards.length + 1,
    step: () => (cover() ? 348 : 323) + (cover() ? 10 : 12), commit: (dir) => act({ type: dir > 0 ? 'next' : 'prev' }) },
  ring: { enabled: () => app.view === 'workout' && app.w && app.w.screen === 'ring' && !app.dialog && !app.pick, exclude: '.ez-step,.band,.acts', index: () => app.w.focus, count: () => app.w.cards.length,
    step: (el) => el.clientWidth, commit: (dir) => act({ type: 'ringNav', dir }) },
});

/* ---------- Android back ---------- */
function onBack() {
  const w = app.w, c = w && w.cards[w.focus];
  const r = routeBack({ dialog: app.dialog, sheet: app.pick ? app.pick.mode : null, sheetMore: !!(app.pick && app.pick.more && app.pick.mode === 'swap'), view: app.view, screen: w ? w.screen : 'cards', editing: !!(c && c.editing), navDepth: app.nav.length });
  switch (r.type) {
    case 'closeDialog': app.dialog = null; return render();
    case 'closeSheet': app.pick = null; return render();
    case 'pickBack': app.pick = { ...app.pick, more: false }; return render();
    case 'cancelEdit': return act({ type: 'cancelEdit' });
    case 'ask': app.dialog = r.dialog; return render();
    case 'pop': return ACTIONS.popScreen();
    case 'tab': app.view = r.to; app.nav = []; return render();
    default: return render();
  }
}

/* ---------- render ---------- */
const DIALOGS = {
  leaveRing: (sm) => ['Back to the cards?', `${app.w ? app.w.cards[app.w.focus].name : 'The lift'} is saved where you left it${app.w && app.w.rest ? ' and the rest timer keeps running' : ''}.`, 'leaveRing', 'Back to cards', 'Stay here', false],
  leaveWorkout: (sm) => ['Leave the workout?', `It stays in progress (${sm.done} of ${sm.sets} sets done${sm.skipped ? `, ${sm.skipped} skipped` : ''}). Today shows Resume.`, 'goHome', 'Go to Today', 'Keep going', false],
  end: (sm) => app.w && loggedCount(app.w) === 0
    ? ['Nothing logged yet', `Discarding leaves no History entry and keeps ${app.w.title} next.`, 'discard', 'Discard workout', 'Keep going', false, { ok: 'end', label: 'End and count it' }]
    : ['End the workout?', sm.sets - sm.done - sm.skipped > 0 ? `${sm.sets - sm.done - sm.skipped} ${sm.sets - sm.done - sm.skipped === 1 ? 'set' : 'sets'} not done will be marked skipped. The session still counts.` : 'All sets are logged.', 'end', 'End workout', 'Keep going', false, { ok: 'discardAsk', label: 'Discard workout' }],
  discard: (sm) => ['Discard this workout?', `Nothing from it is saved: no sets, no History entry, no training-max change.${app.w && loggedCount(app.w) ? ` ${loggedCount(app.w)} logged ${loggedCount(app.w) === 1 ? 'set' : 'sets'} will be thrown away.` : ''} You'll start ${app.w ? app.w.title : 'this session'} again next time.`, 'discard', 'Discard', 'Keep going', true],
  leaveComplete: () => ['Leave the summary?', 'Everything is saved on this phone. Done takes you to Today.', 'finishDone', 'Done', 'Stay on the summary', false],
  exitApp: () => ['Close ezgym?', isActive(app.w) ? 'Your workout stays in progress and resumes next time.' : 'Nothing is in progress.', 'exitApp', 'Close', 'Stay', false],
};
function renderDialog() {
  if (!app.dialog || !DIALOGS[app.dialog]) return '';
  const d = DIALOGS[app.dialog](app.w ? summary(app.w, now()) : { sets: 0, done: 0, skipped: 0 });
  return `<div class="dialog-wrap"><div class="ez-scrim"></div><section class="ez-dialog" role="alertdialog" aria-label="${esc(d[0])}"><h2 class="heading">${esc(d[0])}</h2><p class="body">${esc(d[1])}</p><div class="ez-dialog__acts">` +
    `<div data-a="dlgOk" data-ok="${d[2]}">${EZ.Button({ label: d[3], variant: d[5] ? 'destructive' : 'primary', block: true })}</div><div data-a="closeDialog">${EZ.Button({ label: d[4], variant: 'secondary', block: true })}</div>${d[6] ? `<div data-a="dlgOk" data-ok="${d[6].ok}" data-dialog-extra>${EZ.Button({ label: d[6].label, variant: 'ghost', block: true })}</div>` : ''}</div></section></div>`;
}
function renderToasts(c, t) {
  let h = '';
  const u = app.w && app.w.undo && t <= app.w.undo.until ? app.w.undo : null;
  if (u) h += `<div class="toast-wrap undo">${EZ.Toast({ text: u.text, action: 'Undo', size: 'slim', left: Math.max(0, (u.until - t) / 8000) })}</div>`;
  else if (app.toast) h += `<div class="toast-wrap">${EZ.Toast({ text: app.toast.text, dismiss: false })}</div>`;
  return h;
}
function render() {
  if (!booted) return;   // boot draws first; sync callbacks that land earlier only update state
  const c = cover(), t = now();
  root.className = c ? 'cover' : 'open';
  if (app.toast && t > app.toast.until) app.toast = null;
  const inWorkout = app.view === 'workout' && app.w;
  app.bannerOn = app.syncView.kind !== 'idle' && !inWorkout && app.view !== 'complete';
  let body;
  if (inWorkout) body = (app.w.screen === 'ring' ? renderRing(app, c, t) : renderCards(app, c, t)) + (app.pick ? renderPicker(app, c) : '');
  else if (app.view === 'complete' && app.w) body = renderComplete(app, c, t);
  else if (app.view === 'settings') body = renderSettings(app, c);
  else if (app.view === 'print') body = renderPrint(app, c, t);
  else if (app.view === 'history') body = renderHistory(app, c);
  else if (app.view === 'program') body = renderProgram(app, c);
  else body = renderToday(app, c, t);
  const sc = root.querySelector('.screen'), keep = sc ? sc.scrollTop : 0;
  const pl = root.querySelector('.pk-list'), pkeep = pl ? pl.scrollTop : 0;
  root.innerHTML = (app.bannerOn ? syncBanner(app.syncView, c) : '') + body + renderToasts(c, t) + renderDialog();
  const sc2 = root.querySelector('.screen'); if (sc2 && keep) sc2.scrollTop = keep;
  const pl2 = root.querySelector('.pk-list'); if (pl2 && pkeep) pl2.scrollTop = pkeep;
  afterPicker(root);
  root.dataset.view = app.view === 'workout' && !app.w ? 'today' : app.view;
  root.dataset.screen = inWorkout ? app.w.screen : '';
}

/* ---------- ticker: rest timer text and buzz, undo bar ---------- */
function tick() {
  const w = app.w;
  if (!w) return;
  if (document.visibilityState === 'hidden') return;   // a window nobody is looking at must never save (it may hold an old copy of the workout)
  const t = now();
  if (w.undo && t > w.undo.until) { w.undo = null; act({ type: 'dismiss' }); return; }
  const bar = root.querySelector('.ez-toast__time');
  if (bar && w.undo) bar.style.setProperty('--ez-left', Math.max(0, (w.undo.until - t) / 8000));
  if (!isActive(w) || !w.rest) return;
  const s = settings();
  const b = buzzDue(w.rest, t, { enabled: s.rest_buzz !== false, offsetS: s.second_buzz_offset_s == null ? 180 : s.second_buzz_offset_s });
  if (b.buzzes !== w.rest.buzzes) {
    if (b.fire) vibrate(BUZZ_PATTERNS[b.buzzes - 1] || BUZZ_PATTERNS[0]);
    act({ type: 'buzzed', buzzes: b.buzzes });
  }
  if (app.view !== 'workout' || app.dialog || app.pick) return;
  const v = restView(w.rest, t);
  if (!v) return;
  const cr = root.querySelector('[data-cards-rest] b'); if (cr) cr.textContent = mmss(v.elapsed);
  const rt = root.querySelector('.rest-tick b'); if (rt) rt.textContent = mmss(v.elapsed);
  const tm = root.querySelector('.ez-timer');
  if (!tm) return;
  const want = v.paused ? 'paused' : v.over ? 'over' : 'resting';
  if (!tm.classList.contains('is-' + want)) return render();
  tm.querySelector('.ez-timer__t').textContent = mmss(v.elapsed);
  tm.querySelector('.ez-timer__target').textContent = v.over ? `target ${mmss(v.target)} · +${mmss(v.elapsed - v.target)}` : `/ ${mmss(v.target)}`;
}

/* ---------- boot ---------- */
async function boot() {
  document.documentElement.dataset.version = VERSION;
  app.version = VERSION;
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  app.store = await openStore();
  await app.store.set('shellVersion', VERSION);
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { /* optional */ }
  engine = createEngine({
    store: app.store, send: postEvents, onRefresh: refreshState,
    onChange: (v) => { app.syncView = v; render(); },
  });
  wake = createWakeLock({ wanted: () => isActive(app.w) && app.view === 'workout' && settings().keep_awake !== false });

  app.cache = (await app.store.get('state')) || null;
  app.history = (await app.store.get('history')) || []; app.lastTop = lastTops(app.history); app.historyLoaded = app.history.length > 0;
  app.decided = (await app.store.get('decided')) || {};
  app.doneToday = (await app.store.get('doneToday')) || null;
  app.lastStartedSeq = (await app.store.get('lastStartedSeq')) ?? null;
  app.rev = (await app.store.get('workoutRev')) || 0;
  const saved = await app.store.get('workout');
  if (saved) {
    const r = restoreWorkout(saved);
    if (r.w && r.w.ended) {
      // killed on the summary screen: the note typed there is on disk (noteDraft). Queue it before the finished workout is cleared.
      const draft = String((await app.store.get('noteDraft')) || '').trim();
      const n = draft ? reduce(r.w, { type: 'note', text: draft }, { now: now(), settings: {}, newId: randomId }) : { events: [] };
      await persist({ events: n.events || [], del: ['workout', 'workoutActive', 'noteDraft'] });
    }
    else if (r.w) { app.w = r.w; app.view = initialView(r.w); if (r.repaired.length) await persist({ w: r.w }); }
    else {
      // a saved workout this build cannot read ('version' / 'shape'). Park it for support and clear the live keys: left in place,
      // workoutActive would pin the old service worker (no updates) and the workout could never be replaced.
      try { await persist({ set: { workoutUnrestorable: { at: now(), reason: r.reason, workout: saved } }, del: ['workout', 'workoutActive'] }); }
      catch (err) { console.error(err); }
      app.toast = { text: 'The workout screen could not be restored. Logged sets are safe.', until: now() + 8000 };
    }
  }
  await engine.refreshView();
  engine.flush();   // before the first render and independent of it: a render bug must never strand unsynced events
  backTrap = installBackTrap({ onBack });
  sw = await setupUpdates({
    workoutActive: async () => !!app.w || !!(await app.store.get('workoutActive')),
    onState: (s) => { app.updateWaiting = s.waiting; if (app.view === 'settings') render(); },
  }).catch(() => ({ supported: false }));
  booted = true;
  try { render(); } catch (err) {
    // the saved workout stays in the store untouched (support can read it); this window falls back to Today and will not start over it
    console.error(err);
    app.w = null; app.view = 'today'; app.nav = []; app.pick = null; app.dialog = null; app.renderFailed = true;
    app.toast = { text: 'Something went wrong showing your workout. Your logged sets are safe.', until: now() + 8000 };
    render();
  }
  if (isActive(app.w) && app.view === 'workout') wake.acquire();

  setInterval(tick, 500);
  setInterval(() => { if (engine.getView().pending && engine.getView().kind !== 'auth') engine.flush(); }, 30000);
  window.addEventListener('online', () => engine.flush());
  try { bc = new BroadcastChannel('ezgym'); bc.onmessage = (m) => { if (m.data && m.data.rev !== app.rev) syncFromStore(); }; } catch { bc = null; }
  window.addEventListener('resize', render);
  // back in the foreground: sync a moment later, so the update gate (update.js) can ask a waiting worker to take over while the old one is not busy serving our requests
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncFromStore(); tick(); setTimeout(() => engine.flush(), 1500); } });
  document.documentElement.dataset.ready = '1';
}

boot().catch((err) => {
  console.error(err);
  root.innerHTML = `<div class="screen"><div class="stack"><h1 class="title">ezgym could not start</h1><p class="body muted2">${esc(err && err.message || err)}</p></div></div>`;
});
