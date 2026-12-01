// ezgym app shell: boot, state, rendering, input. The rules live in logic/*.js (pure, tested with node);
// this file wires them to IndexedDB, the network, the service worker and the DOM.
import { openStore, randomId } from './store.js';
import { createEngine } from './sync.js';
import { postEvents, getState, getHistory, getHistoryDetail, getProgramBlock, getProgramLift } from './api.js';
import { prefetchProgram } from './logic/program.js';
import { classifyResponse } from './logic/outbox.js';
import { startWorkout, reduce, isActive, summary, loggedCount, discardWorkout } from './logic/session.js';
import { restoreWorkout, initialView } from './logic/draft.js';
import { routeBack, mayClose } from './logic/back.js';
import { buzzDue, restView, mmss, targetOnTime, BUZZ_PATTERNS } from './logic/rest.js';
import { decisionEvent } from './logic/proposals.js';
import { installBackTrap, createWakeLock, vibrate } from './platform.js';
import { setupUpdates } from './update.js';
import { attach as attachSwipe } from './swipe.js';
import { VERSION } from './version.js';
import { syncBanner, esc } from './ui/common.js';
import { renderToday, nextIsStale, reviewOf } from './ui/today.js';
import { renderRing, stepIndexFromRing, restPhase } from './ui/ring.js';
import { renderCards } from './ui/cards.js';
import { renderPicker, newPick, afterPicker } from './ui/pickers.js';
import { renderComplete } from './ui/complete.js';
import { renderHistory, renderHistoryDetail, renderDeleted, afterHistory } from './ui/history.js';
import { overlayList, overlayEntries, localSession, localRows, pruneLocal, startEdit, stepEdit, correctionEvents, findRow, setCountOf, deleteEvent, restoreEvent, dayLabel, UNDO_MS as HUNDO_MS } from './logic/history.js';
import { renderProgram, renderProgramBlock, renderProgramLift } from './ui/program.js';
import { renderSettings } from './ui/settings.js';
import { applySettings, overlayPending, restRows, restChange, stepRest, plateChange, incrementRows, stepIncrement, stepOffset, accessoryRows, accessoryChange } from './logic/settings.js';
import { renderPrint } from './ui/print.js';

const root = document.getElementById('app');
const EZ = window.EZ;
const app = {
  view: 'today', nav: [], dialog: null, toast: null, adjustWeight: false, pick: null, sheet: null, pendingProgram: null, reviewMore: false, note: '',
  w: null, cache: null, history: [], historyLoaded: false, lastTop: {}, decided: {}, doneToday: null, lastStartedSeq: null, store: null,
  hd: null, hdData: null, hdSections: [], hundo: null, pendingDec: [], local: {},
  syncView: { kind: 'idle', pending: 0, rejected: 0, text: '', entries: [] }, bannerOn: false,
  version: '', updateWaiting: false,
  prog: { blocks: {}, lifts: {} }, progBlockKey: null, progLiftKey: null, progOpen: null, progCv: 'blocks',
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
  app.local = (await app.store.get('localSessions')) || app.local;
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
    app.doneToday = { title: w.title, seq: w.seq, done: sm.mainDone, acc: sm.accDone, skipped: sm.skipped, minutes: sm.minutes, early: w.endedEarly };
    Object.assign(set, { doneToday: app.doneToday, accW: w.accW, recents: w.recents });
    // the finished session also goes into History at once (not synced), so a mislogged set can be fixed before it syncs
    const ls = localSession(w);
    app.local = { ...app.local, [w.sessionId]: ls };
    set.localSessions = app.local;
  }
  if (a.type === 'swap' || a.type === 'addAccessory') set.recents = w.recents;
  await persist({ w, events, set });
  if (a.type === 'end') { app.view = 'complete'; app.dialog = null; app.pick = null; wake.release(); }
  if (['swap', 'addAccessory', 'complete', 'skip', 'skipWarmups', 'notDone', 'deleteAux', 'cards'].includes(a.type)) app.pick = null;
  if (a.type !== 'toggleWeight' && a.type !== 'step') app.adjustWeight = false;
  render();
}

/* ---------- state from the server ---------- */
async function refreshState() {
  const before = await app.store.outbox();             // read before the request too: a flush finishing mid-request must not look settled
  const { res, json } = await getState({ fresh: true });
  if (classifyResponse(res) === 'ok' && json && json.next_session) {
    const outbox = await app.store.outbox();           // settings tapped since the server last heard from us stay on screen
    app.cache = json.settings ? { ...json, settings: overlayPending(json.settings, outbox) } : json;
    // Nothing left to send and the server still offers a session we started: the server is right (that session was deleted, or
    // discarded on another phone), so forget it here. Otherwise Today waits for an upload that will never come and Start stays hidden.
    if (!before.length && !outbox.length && !(app.w && !app.w.ended) && nextIsStale(app.cache, app.lastStartedSeq)) {
      app.lastStartedSeq = null; app.doneToday = null;
      await app.store.commit({ del: ['lastStartedSeq', 'doneToday'] });
    }
    const pending = new Set([...(json.pending_proposals || []), ...(json.pending_suggestions || [])].map((p) => p.id));
    const decided = Object.fromEntries(Object.entries(app.decided).filter(([id]) => pending.has(id)));
    app.decided = decided;
    await app.store.commit({ set: { state: app.cache, decided } });
    render();
    prefetchAll();
  }
  if (!(await refreshHistory())) throw new Error('history not refreshed');
}
let prefetching = false;
/** Keeps block and lift detail in the service worker's cache for offline use. Runs a few seconds after a refresh, not during it, and
 *  not while a new version is waiting: a burst of requests keeps the old worker busy and a waiting one then takes ~20 s to take over. */
function prefetchAll() {
  if (prefetching) return;
  prefetching = true;
  setTimeout(() => {
    if (app.updateWaiting || !app.cache) { prefetching = false; return; }
    prefetchProgram(app.cache, {
      fetchBlock: getProgramBlock, fetchLift: getProgramLift, classify: classifyResponse, cancelled: () => app.updateWaiting,
      onData: (kind, key, json) => { const slot = app.prog[kind]; if (!(slot[key] && slot[key].data)) slot[key] = { status: 'ok', data: json }; },
    }).finally(() => { prefetching = false; });
  }, 3000);
}
async function refreshHistory() {
  const { res, json } = await getHistory();
  if (classifyResponse(res) !== 'ok' || !json) return false;
  const list = Array.isArray(json) ? json : json.sessions || json.history || [];
  app.history = list; app.historyLoaded = true; app.lastTop = lastTops(list);
  await app.store.set('history', list);
  if (Object.keys(app.local).length) {
    const kept = pruneLocal(app.local, (await app.store.outbox()).concat(overlayEntries(app.syncView)));
    if (Object.keys(kept).length !== Object.keys(app.local).length) { app.local = kept; await app.store.set('localSessions', kept); }
  }
  render();
  let ok = true;
  // Awaited: the engine drops its overlay of sent events only once the list AND the open detail are fresh.
  if (app.hd && app.view === 'historyDetail') { try { ok = await loadDetail(app.hd.id); } catch { ok = false; } }
  prefetchDetails(list).catch(() => {});
  return ok;
}
/* ---------- History detail: cached on the phone so a session opens offline ---------- */
async function loadDetail(id) {
  const mine = app.local[id];
  if (mine && !(app.history || []).some((h) => h.id === id)) {   // not on the server yet: the phone's own copy is the detail
    app.hdData = mine.detail;
    if (app.hd && app.hd.id === id) { app.hd.loading = false; render(); }
    return true;
  }
  const key = 'detail:' + id;
  if (app.hd && app.hd.id === id && !app.hdData) {
    const cached = await app.store.get(key);
    if (cached && app.hd && app.hd.id === id) { app.hdData = cached; render(); }
  }
  const { res, json } = await getHistoryDetail(id);
  const ok = classifyResponse(res) === 'ok' && !!json && !!json.prescription;
  if (ok) {
    await app.store.set(key, json);
    if (app.hd && app.hd.id === id) app.hdData = json;
  }
  if (app.hd && app.hd.id === id) { app.hd.loading = false; render(); }
  return ok;
}
let prefetchingDetails = false;
async function prefetchDetails(list) {
  if (prefetchingDetails) return;
  prefetchingDetails = true;
  try {
    for (const h of list.filter((x) => x.status === 'done').slice(0, 8)) {
      const { res, json } = await getHistoryDetail(h.id);
      if (classifyResponse(res) !== 'ok' || !json || !json.prescription) return;
      await app.store.set('detail:' + h.id, json);
    }
  } finally { prefetchingDetails = false; }
}
function lastTops(list) {
  const out = {};
  for (const h of list) { if (h.status !== 'done') continue; for (const t of h.top_sets || []) if (!out[t.lift] && t.weight) out[t.lift] = { weight: t.weight, reps: t.reps }; }
  return out;
}

/* ---------- Program tab: block and lift detail come from the server (cached by the service worker for offline) ---------- */
async function loadProg(kind, key, fetcher) {
  const slot = app.prog[kind], had = slot[key] && slot[key].data;
  slot[key] = { status: had ? 'ok' : 'loading', data: had || null };
  render();
  const { res, json } = await fetcher();
  const ok = classifyResponse(res) === 'ok' && json && !json.detail;
  slot[key] = { status: ok ? 'ok' : 'offline', data: ok ? json : had || null };
  render();
}
const loadBlock = (key) => loadProg('blocks', key, () => getProgramBlock(key, app.cache && app.cache.position ? app.cache.position.macro_cycle : null));
const loadLift = (key) => loadProg('lifts', key, () => getProgramLift(key));

/* ---------- actions ---------- */
/** Today has no Start because it is waiting for a sync: the last workout is not on the server yet, or a program switch is queued. */
function todayWaiting() {
  if (app.view !== 'today' || (app.w && !app.w.ended) || !app.cache) return false;
  const rx = app.cache.next_session;
  return nextIsStale(app.cache, app.lastStartedSeq) || !!(rx && app.cache.settings && app.cache.settings.program && rx.program_id !== app.cache.settings.program);
}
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
  const cache = app.cache ? { ...app.cache, settings: applySettings(app.cache.settings, changes) } : app.cache;
  await persist({ events: [{ type: 'settings_changed', program_id: programId(), payload: { changes } }], set: cache ? { state: cache } : {} });
  app.cache = cache; wake.acquire(); render();
}
/** One tap on a Settings stepper: `key` is what it changes (rest:<key>, plate:<size>, inc:<lift>, offset). */
async function stepSetting(key, dir) {
  const s = settings(), prog = app.cache && app.cache.program;
  const [kind, ...rest] = key.split(':'), id = rest.join(':');
  let changes = null;
  if (kind === 'offset') {
    const cur = s.second_buzz_offset_s == null ? 180 : s.second_buzz_offset_s, next = stepOffset(cur, dir);
    if (next !== cur) changes = { second_buzz_offset_s: next };
  } else if (!app.cache || !prog) return;
  else if (kind === 'rest') {
    const r = restRows(s, prog).find((x) => x.key === id);
    if (r) { const next = stepRest(r.value, dir); if (next !== r.value) changes = restChange(id, next); }
  } else if (kind === 'plate') changes = plateChange(s, Number(id), dir);
  else if (kind === 'inc') {
    const r = incrementRows(s, prog).find((x) => x.key === id);
    if (r) { const next = stepIncrement(r.value, r.step, dir); if (next !== r.value) changes = { increments: { [id]: next } }; }
  }
  if (changes) await changeSettings(changes);
}
const toggleHa = (k) => changeSettings({ ha_hooks: { [k]: (settings().ha_hooks || {})[k] === false } });
function goHome() { app.dialog = null; app.view = 'today'; app.pick = null; return doAct({ type: 'view', view: 'today' }); }
async function finishDone() {
  app.dialog = null;
  const text = (app.note || '').trim();
  if (app.w && text) {
    await doAct({ type: 'note', text });
    const l = app.local[app.w.sessionId];
    if (l) { l.row.note = text; l.detail.note = text; await persist({ set: { localSessions: app.local } }); }
  }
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
/** A TM / suggestion decision is held for the 8 s Undo strip before its event is appended (the log stays append-only, ADR 0002).
    The held decisions live in the store (`pendingDecisions`), so a reload or a killed app still commits them: boot sends them. */
const DEC_MS = 8000;
const decText = (r, accept) => {
  const nm = r.kind === 'tm' ? `${String(r.title).replace(/ training max$/, '')} TM` : r.title;
  return accept ? `${nm} ${r.was} → ${r.now} accepted` : `${nm} ${r.kind === 'tm' ? 'held' : 'kept'} at ${r.was}`;
};
async function decide(id, accept) {
  const r = reviewOf(app).find((x) => x.id === id);
  if (!r) return;
  const decided = { ...app.decided, [id]: accept ? 'accept' : 'hold' };
  const pendingDec = [...app.pendingDec, { id, event: decisionEvent(r, accept, programId()), text: decText(r, accept), until: now() + DEC_MS }];
  app.decided = decided; app.pendingDec = pendingDec;
  await persist({ set: { decided, pendingDecisions: pendingDec } });
  render();
}
/** Append the held decisions that are `due` (expired, dismissed, or all of them at boot). */
async function commitDecisions(due) {
  const ids = new Set(due.map((d) => d.id));
  if (!ids.size) return;
  const rest = app.pendingDec.filter((d) => !ids.has(d.id));
  const mine = app.pendingDec.filter((d) => ids.has(d.id));
  app.pendingDec = rest;
  await persist({ events: mine.map((d) => d.event), set: { pendingDecisions: rest } });
  render();
}
async function undoDecision() {
  const d = decShown();
  if (!d) return;
  const rest = app.pendingDec.filter((x) => x.id !== d.id);
  const decided = { ...app.decided }; delete decided[d.id];
  app.pendingDec = rest; app.decided = decided;
  await persist({ set: { decided, pendingDecisions: rest } });
  render();
}
/** The decision the Undo strip is showing: the newest held one, while it is still inside its 8 s and nothing else owns the strip. */
const decShown = () => {
  const d = app.pendingDec[app.pendingDec.length - 1];
  return d && now() <= d.until && !(app.w && app.w.undo) && !(app.hundo && now() <= app.hundo.until) ? d : null;
};
/* ---------- History: corrections, delete, restore (all events; the outbox shows them as "Not synced" until sent) ---------- */
async function hdSave() {
  const ed = app.hd && app.hd.edit;
  if (!ed) return;
  const f = findRow(app.hdSections, ed.id);
  app.hd.edit = null;                  // before the first await: a second tap on Save finds nothing to save
  if (f) {
    const events = correctionEvents(ed, f.row, { sessionId: app.hd.id, programId: programId(), newId: randomId });
    if (events.length) { await persist({ events }); await engine.refreshView(); }
  }
  render();
}
async function deleteSession() {
  app.dialog = null;
  const id = app.hd && app.hd.id;
  if (!id) return render();
  await persist({ events: [deleteEvent({ id }, programId())] });
  await engine.refreshView();
  app.hd = null; app.view = app.nav.pop() || 'history';
  app.hundo = { id, text: 'Session deleted', until: now() + HUNDO_MS };
  render();
}
async function restoreSession(id, fromList) {
  app.hundo = null;
  await persist({ events: [restoreEvent(id, programId())] });
  await engine.refreshView();
  if (fromList) { const left = overlayList(localRows(app.local, app.history).concat(app.history || []), overlayEntries(app.syncView)).deleted.length; if (!left) app.view = app.nav.pop() || 'history'; toast('Session restored'); } else render();
}
const hundoShown = () => !!(app.hundo && now() <= app.hundo.until && !(app.w && app.w.undo));

function openPicker(mode) { app.pick = newPick(app.w, mode); render(); }

const ACTIONS = {
  start: () => guard(start()),
  resumeWorkout: () => { app.view = 'workout'; app.adjustWeight = false; wake.acquire(); return doAct({ type: 'view', view: 'workout' }); },
  retryLoad: () => engine.flush(),
  openPrint: () => { if (app.view !== 'print') app.nav.push(app.view); app.view = 'print'; render(); },     // a sub-screen: Back pops to where you were, the workout is untouched
  printNow: () => { try { window.print(); } catch { toast('This browser cannot print.'); } },
  openSettings: () => { app.nav.push(app.view); app.view = 'settings'; render(); },
  popScreen: () => { app.sheet = null; app.view = app.nav.pop() || 'today'; if (app.view !== 'historyDetail') app.hd = null; render(); },
  progBlock: (el) => { app.nav.push('program'); app.view = 'programBlock'; app.progBlockKey = el.dataset.key; app.progOpen = null; guard(loadBlock(el.dataset.key)); },
  progLift: (el) => { app.nav.push(app.view); app.view = 'programLift'; app.progLiftKey = el.dataset.lift; guard(loadLift(el.dataset.lift)); },
  progOpen: (el) => { const q = +el.dataset.seq; app.progOpen = app.progOpen === q ? null : q; render(); },
  progCv: (el) => { app.progCv = el.dataset.v; render(); },
  tab: (el) => { app.view = el.dataset.tab; app.nav = []; app.hd = null; app.progOpen = null; if (app.view === 'history') refreshHistory(); render(); },
  openSession: (el) => { app.toast = null; app.hundo = null; app.nav.push(app.view); app.view = 'historyDetail'; app.hd = { id: el.dataset.id, edit: null, loading: true }; app.hdData = null; render(); return guard(loadDetail(el.dataset.id)); },
  hdRetry: () => { app.hd = { ...app.hd, loading: true }; render(); return guard(loadDetail(app.hd.id)); },
  openDeleted: () => { app.toast = null; app.hundo = null; app.nav.push(app.view); app.view = 'deleted'; render(); },
  hdEdit: (el) => { const e = startEdit(app.hdSections, el.dataset.id); if (e && app.hd) { app.hd.edit = e; render(); } },
  hdCancel: () => { if (app.hd) app.hd.edit = null; render(); },
  hdSave: () => guard(hdSave()),
  askDelete: () => { app.dialog = 'deleteSession'; render(); },
  restoreSession: (el) => guard(restoreSession(el.dataset.id, true)),
  openDefault: (el) => { app.sheet = { kind: 'default', key: el.dataset.key }; render(); },
  pickDefault: (el) => {
    const row = accessoryRows(settings(), app.cache.program).find((r) => r.key === (app.sheet && app.sheet.key));
    app.sheet = null;
    return row ? guard(changeSettings(accessoryChange(row, el.dataset.name))) : render();
  },
  askProgram: (el) => {
    const active = (settings().program || (app.cache && app.cache.program && app.cache.program.id));
    if (el.dataset.id === active) return;
    app.pendingProgram = el.dataset.id; app.dialog = 'switchProgram'; render();
  },
  syncNow: (el) => {
    if (app.syncView.kind === 'auth' || (el && el.dataset.signin)) return signIn();
    const waiting = todayWaiting();
    const p = engine.flush();
    // Today is waiting on a sync: say what the attempt did
    return waiting ? Promise.resolve(p).then(() => toast(app.syncView.kind === 'auth' ? 'Sign in to sync' : todayWaiting() ? 'Still offline' : 'Synced')) : p;
  },
  signin: signIn,
  retryRejected: () => guard(engine.retryRejected()),
  reviewYes: (el) => guard(decide(el.dataset.id, true)),
  reviewNo: (el) => guard(decide(el.dataset.id, false)),
  reviewMore: () => { app.reviewMore = !app.reviewMore; render(); },
  endAsk: () => { app.dialog = 'end'; render(); },
  closeDialog: () => { app.dialog = null; render(); },
  toggleWeight: () => { app.adjustWeight = !app.adjustWeight; render(); },
  finishDone: () => guard(finishDone()),
  toggleBuzz: () => guard(changeSettings({ rest_buzz: settings().rest_buzz === false })),
  toggleHaStart: () => guard(toggleHa('start')),
  toggleHaEnd: () => guard(toggleHa('end')),
  toggleHaRest: () => guard(toggleHa('rest')),
  toggleAwake: () => guard(changeSettings({ keep_awake: settings().keep_awake === false })),
  openCard: () => { if (app.w.focus >= app.w.cards.length) return openPicker('add'); return act({ type: 'openCard' }); },
  openSwap: () => openPicker('swap'),
  pickMore: () => { app.pick = { ...app.pick, more: true, tab: app.pick.tab }; render(); },
  pickTab: (el) => { app.pick = { ...app.pick, tab: el.dataset.slot }; render(); },
  closeSheet: () => { app.pick = null; app.sheet = null; render(); },
  pickSwap: (el) => act({ type: 'swap', name: el.dataset.name }),
  pickAdd: (el) => { const row = app.w.catalog.find((c) => c.name === el.dataset.name); return act({ type: 'addAccessory', row }); },
  none: () => {},
};
const RING = new Set(['complete', 'skip', 'skipWarmups', 'notDone', 'addSet', 'deleteAux', 'pause', 'resume', 'cancelEdit', 'cards', 'prev', 'next']);
const DIALOG_OK = {
  goHome: () => goHome(),
  leaveRing: () => act({ type: 'cards' }).then(() => { app.dialog = null; render(); }),
  end: () => act({ type: 'end' }),
  discardAsk: () => { app.dialog = 'discard'; render(); },
  discard: () => guard(discard()),
  finishDone: () => guard(finishDone()),
  deleteSession: () => guard(deleteSession()),
  switchProgram: () => { const id = app.pendingProgram; app.dialog = null; app.pendingProgram = null; if (id) guard(changeSettings({ program: id })); else render(); },
  exitApp: () => { if (mayClose('exitApp', app.view)) { app.dialog = null; backTrap.close(); } },
};

root.addEventListener('click', (e) => {
  if (app.w && app.view === 'workout' && app.w.screen === 'ring' && !app.dialog && !app.pick) {
    const idx = stepIndexFromRing(e.target, e.clientX, e.clientY);
    if (idx >= 0) return act({ type: 'open', i: idx });
  }
  if (app.dialog && e.target.classList.contains('ez-scrim')) { app.dialog = null; return render(); }
  if (decShown() && e.target.closest('.ez-toast__x')) return guard(commitDecisions(app.pendingDec));
  if (decShown() && e.target.closest('.ez-toast__act')) return guard(undoDecision());
  if (hundoShown() && e.target.closest('.ez-toast__x')) { app.hundo = null; return render(); }
  if (hundoShown() && e.target.closest('.ez-toast__act')) return guard(restoreSession(app.hundo.id, false));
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
  if (a === 'hweight' || a === 'hreps') {
    const b = e.target.closest('.ez-step__btn'), f = b && app.hd && app.hd.edit && findRow(app.hdSections, app.hd.edit.id);
    if (!f) return;
    app.hd.edit = stepEdit(app.hd.edit, f.row, a === 'hreps' ? 'reps' : 'weight', b === el.querySelectorAll('.ez-step__btn')[0] ? -1 : 1, (app.hdData && app.hdData.plates && app.hdData.plates.inventory) || []);
    return render();
  }
  if (a === 'sstep') {
    const b = e.target.closest('.ez-step__btn'); if (!b) return;
    return guard(stepSetting(el.dataset.k, b === el.querySelectorAll('.ez-step__btn')[0] ? -1 : 1));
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
  review: { enabled: () => app.view === 'today' && !app.dialog, index: () => 1, count: () => 3, step: (el) => el.clientWidth,
    commit: (dir, el) => guard(decide(el.dataset.id, dir < 0)) },
  ring: { enabled: () => app.view === 'workout' && app.w && app.w.screen === 'ring' && !app.dialog && !app.pick, exclude: '.ez-step,.band,.acts', index: () => app.w.focus, count: () => app.w.cards.length,
    step: (el) => el.clientWidth, commit: (dir) => act({ type: 'ringNav', dir }) },
});

/* ---------- Android back ---------- */
function onBack() {
  const w = app.w, c = w && w.cards[w.focus];
  const r = routeBack({ dialog: app.dialog, sheet: app.pick ? app.pick.mode : app.sheet ? 'settings' : null, sheetMore: !!(app.pick && app.pick.more && app.pick.mode === 'swap'), view: app.view, screen: w ? w.screen : 'cards', editing: !!(c && c.editing), navDepth: app.nav.length, hdEdit: !!(app.hd && app.hd.edit),
    inline: (app.view === 'programBlock' && app.progOpen != null) || (app.view === 'program' && app.progCv === 'tms') });
  switch (r.type) {
    case 'closeDialog': app.dialog = null; app.pendingProgram = null; return render();
    case 'closeSheet': app.pick = null; app.sheet = null; return render();
    case 'pickBack': app.pick = { ...app.pick, more: false }; return render();
    case 'cancelEdit': return act({ type: 'cancelEdit' });
    case 'cancelHdEdit': app.hd.edit = null; return render();
    case 'ask': app.dialog = r.dialog; return render();
    case 'collapse': if (app.view === 'program') app.progCv = 'blocks'; else app.progOpen = null; return render();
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
    // nothing logged (an accidental Start): Discard is the safe primary and needs no second confirm, since nothing is lost
    ? ['Nothing logged yet', `Discarding leaves no History entry and keeps ${app.w.title} next.`, 'discard', 'Discard workout', 'Keep going', false, { ok: 'end', label: 'End and count it' }]
    : ['End the workout?', sm.sets - sm.done - sm.skipped > 0 ? `${sm.sets - sm.done - sm.skipped} ${sm.sets - sm.done - sm.skipped === 1 ? 'set' : 'sets'} not done will be marked skipped. The session still counts.` : 'All sets are logged.', 'end', 'End workout', 'Keep going', false, { ok: 'discardAsk', label: 'Discard workout' }],
  discard: (sm) => ['Discard this workout?', `Nothing from it is saved: no sets, no History entry, no training-max change.${app.w && loggedCount(app.w) ? ` ${loggedCount(app.w)} logged ${loggedCount(app.w) === 1 ? 'set' : 'sets'} will be thrown away.` : ''} You'll start ${app.w ? app.w.title : 'this session'} again next time.`, 'discard', 'Discard workout', 'Keep going', true],
  leaveComplete: () => ['Leave the summary?', 'Everything is saved on this phone. Done takes you to Today.', 'finishDone', 'Done', 'Stay on the summary', false],
  deleteSession: () => {
    const d = app.hdData, n = setCountOf(app.hdSections || []);
    return ['Delete this session?', `${d ? dayLabel(d.started_at) + ' · Session ' + d.session_key + '. ' : ''}Its ${n} working sets leave History and training max proposals are worked out again without them. You can restore it from Recently deleted.`, 'deleteSession', 'Delete session', 'Keep session', true];
  },
  switchProgram: () => {
    const p = ((app.cache && app.cache.programs) || []).find((x) => x.id === app.pendingProgram);
    return [`Switch to ${p ? p.name : 'this program'}?`, 'Your training maxes and history carry over, and past sessions keep the program they were done on. The next session comes from the new program once this has synced.' + (isActive(app.w) ? ' The workout in progress is not affected.' : ''), 'switchProgram', 'Switch program', 'Keep current', false];
  },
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
  else if (hundoShown()) h += `<div class="toast-wrap undo">${EZ.Toast({ text: app.hundo.text, action: 'Undo', size: 'slim', left: Math.max(0, (app.hundo.until - t) / HUNDO_MS) })}</div>`;
  else if (decShown()) { const d = decShown(); h += `<div class="toast-wrap undo" data-decision-strip>${EZ.Toast({ text: d.text, action: 'Undo', size: 'slim', left: Math.max(0, (d.until - t) / DEC_MS) })}</div>`; }
  else if (app.toast) h += `<div class="toast-wrap">${EZ.Toast({ text: app.toast.text, dismiss: false })}</div>`;
  return h;
}
function render() {
  if (!booted) return;   // boot draws first; sync callbacks that land earlier only update state
  const c = cover(), t = now();
  root.className = c ? 'cover' : 'open';
  if (app.toast && t > app.toast.until) app.toast = null;
  const inWorkout = app.view === 'workout' && app.w;
  // a Today with no Start (waiting for a sync) always says why: the count plus Offline / Sign in to sync, even when the queue looks empty
  const waitBanner = app.syncView.kind === 'idle' && todayWaiting();
  app.bannerOn = (app.syncView.kind !== 'idle' || waitBanner) && !inWorkout && app.view !== 'complete';
  let body;
  if (inWorkout) body = (app.w.screen === 'ring' ? renderRing(app, c, t) : renderCards(app, c, t)) + (app.pick ? renderPicker(app, c) : '');
  else if (app.view === 'complete' && app.w) body = renderComplete(app, c, t);
  else if (app.view === 'settings') body = renderSettings(app, c);
  else if (app.view === 'print') body = renderPrint(app, c, t);
  else if (app.view === 'history') body = renderHistory(app, c);
  else if (app.view === 'historyDetail') body = renderHistoryDetail(app, c);
  else if (app.view === 'deleted') body = renderDeleted(app, c);
  else if (app.view === 'program') body = renderProgram(app, c);
  else if (app.view === 'programBlock') body = renderProgramBlock(app, c);
  else if (app.view === 'programLift') body = renderProgramLift(app, c);
  else body = renderToday(app, c, t);
  const sc = root.querySelector('.screen'), keep = sc ? sc.scrollTop : 0;
  const pl = root.querySelector('.pk-list'), pkeep = pl ? pl.scrollTop : 0;
  root.innerHTML = (app.bannerOn ? syncBanner(waitBanner ? { kind: 'unsynced', pending: 0, rejected: 0, text: 'Waiting for the server', action: 'sync', actionLabel: 'Sync now' } : app.syncView, c) : '') + body + renderToasts(c, t) + renderDialog();
  const sc2 = root.querySelector('.screen'); if (sc2 && keep) sc2.scrollTop = keep;
  const pl2 = root.querySelector('.pk-list'); if (pl2 && pkeep) pl2.scrollTop = pkeep;
  afterPicker(root); afterHistory(root);
  root.dataset.view = app.view === 'workout' && !app.w ? 'today' : app.view;
  root.dataset.screen = inWorkout ? app.w.screen : '';
}

/* ---------- ticker: rest timer text and buzz, undo bar ---------- */
function tick() {
  if (document.visibilityState === 'hidden') return;   // a window nobody is looking at must never save (it may hold an old copy of the workout)
  const t = now();
  if (app.hundo) {
    if (t > app.hundo.until) { app.hundo = null; render(); }
    else { const hb = root.querySelector('.ez-toast__time'); if (hb && !(app.w && app.w.undo)) hb.style.setProperty('--ez-left', Math.max(0, (app.hundo.until - t) / HUNDO_MS)); }
  }
  const due = app.pendingDec.filter((d) => t > d.until);
  if (due.length) guard(commitDecisions(due));
  const ds = decShown();
  if (ds) { const hb = root.querySelector('.ez-toast__time'); if (hb) hb.style.setProperty('--ez-left', Math.max(0, (ds.until - t) / DEC_MS)); }
  const w = app.w;
  if (!w) return;
  if (w.undo && t > w.undo.until) { w.undo = null; act({ type: 'dismiss' }); return; }
  const bar = root.querySelector('.ez-toast__time');
  if (bar && w.undo) bar.style.setProperty('--ez-left', Math.max(0, (w.undo.until - t) / 8000));
  if (isActive(w) && w.vis === 'app_hidden') act({ type: 'visibility', hidden: false });   // back on screen (also after the tab was killed while away)
  if (!isActive(w) || !w.rest) return;
  const s = settings();
  const b = buzzDue(w.rest, t, { enabled: s.rest_buzz !== false, offsetS: s.second_buzz_offset_s == null ? 180 : s.second_buzz_offset_s });
  if (b.buzzes !== w.rest.buzzes) {
    if (b.fire) vibrate(BUZZ_PATTERNS[b.buzzes - 1] || BUZZ_PATTERNS[0]);
    act({ type: 'buzzed', buzzes: b.buzzes, onTime: targetOnTime(w.rest, t) });
  }
  if (app.view !== 'workout' || app.dialog || app.pick) return;
  const v = restView(w.rest, t);
  if (!v) return;
  const cr = root.querySelector('[data-cards-rest] b'); if (cr) cr.textContent = mmss(v.elapsed);
  const chip = root.querySelector('[data-rest-chip]');
  if (!chip) return;
  const want = restPhase(v);
  if (chip.dataset.phase !== want) return render();   // resting -> ready (green) / paused: the look changes, so draw it afresh
  const set = (k, txt) => { const el = chip.querySelector(`[data-rc="${k}"]`); if (el && el.textContent !== txt) el.textContent = txt; };
  set('elapsed', mmss(v.elapsed)); set('target', '/ ' + mmss(v.target));
  set('over', v.over && v.elapsed > v.target ? '+' + mmss(v.elapsed - v.target) : '');
  const fill = chip.querySelector('[data-rc="fill"]'); if (fill) fill.style.width = (v.target > 0 ? Math.min(1, v.elapsed / v.target) * 100 : 100).toFixed(1) + '%';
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
  app.local = (await app.store.get('localSessions')) || {};
  app.history = (await app.store.get('history')) || []; app.lastTop = lastTops(app.history); app.historyLoaded = app.history.length > 0;
  app.decided = (await app.store.get('decided')) || {};
  app.pendingDec = (await app.store.get('pendingDecisions')) || [];
  if (app.pendingDec.length) await commitDecisions(app.pendingDec).catch((err) => console.error(err));   // the strip did not survive the reload: send what was decided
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
  if (app.w && app.w.pendingAdd) await act({ type: 'dismiss' });   // an added accessory held for its Undo strip: the strip did not survive the reload, so send it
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
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && isActive(app.w)) act({ type: 'visibility', hidden: true });   // rest telemetry only, no UI
    if (document.visibilityState === 'visible') { syncFromStore(); tick(); setTimeout(() => engine.flush(), 1500); } });
  document.documentElement.dataset.ready = '1';
}

boot().catch((err) => {
  console.error(err);
  root.innerHTML = `<div class="screen"><div class="stack"><h1 class="title">ezgym could not start</h1><p class="body muted2">${esc(err && err.message || err)}</p></div></div>`;
});
