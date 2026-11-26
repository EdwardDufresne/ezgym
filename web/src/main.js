// ezgym app shell: boot, state, rendering, input. The rules live in logic/*.js (pure, tested with node);
// this file wires them to IndexedDB, the network, the service worker and the DOM.
import { openStore, randomId } from './store.js';
import { createEngine } from './sync.js';
import { postEvents, getState } from './api.js';
import { classifyResponse } from './logic/outbox.js';
import { startWorkout, reduce, isActive, summary, stepsOf } from './logic/session.js';
import { restoreWorkout, initialView } from './logic/draft.js';
import { routeBack, mayClose } from './logic/back.js';
import { buzzDue, restView, mmss, BUZZ_PATTERNS } from './logic/rest.js';
import { installBackTrap, createWakeLock, vibrate } from './platform.js';
import { setupUpdates } from './update.js';
import { VERSION } from './version.js';
import { syncBanner, esc } from './ui/common.js';
import { renderToday, nextIsStale } from './ui/today.js';
import { renderWorkout, stepIndexFromRing } from './ui/workout.js';
import { renderComplete } from './ui/complete.js';
import { renderSettings } from './ui/settings.js';

const root = document.getElementById('app');
const EZ = window.EZ;
const app = {
  view: 'today', nav: [], dialog: null, toast: null, adjustWeight: false,
  w: null, cache: null, lastStartedSeq: null, store: null,
  syncView: { kind: 'idle', pending: 0, rejected: 0, text: '', entries: [] }, bannerOn: false,
  version: '', updateWaiting: false,
};
let engine, wake, backTrap, sw;
let chain = Promise.resolve();
const now = () => Date.now();
const cover = () => window.innerHeight < 700;
const settings = () => ({ ...((app.w && app.w.rx.settings) || {}), ...((app.cache && app.cache.settings) || {}) });

/* ---------- persistence ---------- */
async function persist({ w, events = [], set = {}, del = [] }) {
  const kv = { ...set };
  if (w !== undefined) { kv.workout = w; kv.workoutActive = isActive(w); }
  const entries = await app.store.commit({ set: kv, del, events });
  if (w !== undefined) app.w = w;
  if (events.length) { engine.refreshView(); engine.kick(); }
  return entries;
}
const guard = (p) => p.catch((err) => { console.error(err); toast('Could not save. Try again.'); });
function act(a) { chain = chain.then(() => guard(doAct(a))); return chain; }
async function doAct(a) {
  if (!app.w) return;
  const { w, events } = reduce(app.w, a, { now: now(), settings: settings() });
  if (w === app.w && !events.length) return;
  await persist({ w, events });
  if (a.type === 'end') { app.view = 'complete'; app.dialog = null; wake.release(); }
  render();
}

/* ---------- state from the server ---------- */
async function refreshState() {
  const { res, json } = await getState();
  if (classifyResponse(res) !== 'ok' || !json || !json.next_session) return;
  app.cache = json;
  await app.store.set('state', json);
  render();
}

/* ---------- actions ---------- */
function toast(text) { app.toast = { text, until: now() + 4000 }; render(); }
function signIn() {
  // a full-page navigation so the SSO flow can run and return here; the service worker lets ?signin through to the network
  window.location.assign(new URL('./?signin=' + now(), window.location.href).href);
}
async function start() {
  const rx = app.cache && app.cache.next_session;
  if (!rx || app.w) return;
  const { w, events } = startWorkout(JSON.parse(JSON.stringify(rx)), { sessionId: randomId(), now: now() });
  await persist({ w, events, set: { lastStartedSeq: rx.seq } });
  app.lastStartedSeq = rx.seq; app.view = 'workout'; app.adjustWeight = false;
  wake.acquire(); render();
}
async function changeSettings(changes) {
  const cache = app.cache ? { ...app.cache, settings: { ...app.cache.settings, ...changes } } : app.cache;
  await persist({ events: [{ type: 'settings_changed', program_id: app.cache && app.cache.program && app.cache.program.id, payload: { changes } }], set: cache ? { state: cache } : {} });
  app.cache = cache; wake.acquire(); render();
}
function goHome() { app.dialog = null; app.view = 'today'; return doAct({ type: 'view', view: 'today' }); }
async function finishDone() {
  app.dialog = null;
  await persist({ w: undefined, del: ['workout', 'workoutActive'] }); app.w = null;
  app.view = 'today'; render();
}

const ACTIONS = {
  start: () => guard(start()),
  resumeWorkout: () => { app.view = 'workout'; app.adjustWeight = false; wake.acquire(); return doAct({ type: 'view', view: 'workout' }); },
  retryLoad: () => engine.flush(),
  openSettings: () => { app.nav.push(app.view); app.view = 'settings'; render(); },
  popScreen: () => { app.view = app.nav.pop() || 'today'; render(); },
  syncNow: (el) => (app.syncView.kind === 'auth' || (el && el.dataset.signin) ? signIn() : engine.flush()),
  signin: signIn,
  retryRejected: () => guard(engine.retryRejected()),
  leaveAsk: () => { app.dialog = 'leaveWorkout'; render(); },
  endAsk: () => { app.dialog = 'end'; render(); },
  closeDialog: () => { app.dialog = null; render(); },
  toggleWeight: () => { app.adjustWeight = !app.adjustWeight; render(); },
  finishDone: () => guard(finishDone()),
  toggleBuzz: () => guard(changeSettings({ rest_buzz: settings().rest_buzz === false })),
  toggleAwake: () => guard(changeSettings({ keep_awake: settings().keep_awake === false })),
  none: () => {},
};
const RING = new Set(['complete', 'back', 'skip', 'skipWarmups', 'pause', 'resume', 'cancelEdit']);
const DIALOG_OK = {
  goHome: () => goHome(),
  end: () => act({ type: 'end' }),
  endConfirm: () => act({ type: 'end' }),
  finishDone: () => guard(finishDone()),
  exitApp: () => { if (mayClose('exitApp', app.view)) { app.dialog = null; backTrap.close(); } },
};

root.addEventListener('click', (e) => {
  if (app.w && app.view === 'workout' && !app.dialog) {
    const idx = stepIndexFromRing(app.w, e.target, e.clientX, e.clientY, root);
    if (idx >= 0) return act({ type: 'open', i: idx });
  }
  if (app.dialog && e.target.classList.contains('ez-scrim')) { app.dialog = null; return render(); }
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
  if (a === 'pause' && !app.w.rest) return;
  if (RING.has(a)) return act({ type: a });
  if (ACTIONS[a]) return ACTIONS[a](el);
});

/* ---------- Android back ---------- */
function onBack() {
  const w = app.w;
  const r = routeBack({ dialog: app.dialog, sheet: null, view: app.view, editing: !!(w && w.editing && app.view === 'workout'), navDepth: app.nav.length, workoutActive: isActive(w) });
  switch (r.type) {
    case 'closeDialog': app.dialog = null; return render();
    case 'cancelEdit': return act({ type: 'cancelEdit' });
    case 'ask': app.dialog = r.dialog; return render();
    case 'pop': return ACTIONS.popScreen();
    case 'tab': app.view = r.to; app.nav = []; return render();
    default: return render();
  }
}

/* ---------- render ---------- */
const DIALOGS = {
  leaveWorkout: (sm) => ['Leave the workout?', `It stays in progress (${sm.done + sm.skipped} of ${sm.sets} sets). Today shows Resume.`, 'goHome', 'Go to Today', 'Keep going', false],
  end: (sm) => ['End the workout?', sm.sets - sm.done - sm.skipped > 0 ? `${sm.sets - sm.done - sm.skipped} sets not done will be marked skipped. The session still counts.` : 'All sets are logged.', 'end', 'End workout', 'Keep going', false],
  leaveComplete: () => ['Leave the summary?', 'Everything is saved on this phone. Done takes you to Today.', 'finishDone', 'Done', 'Stay on the summary', false],
  exitApp: () => ['Close ezgym?', isActive(app.w) ? 'Your workout stays in progress and resumes next time.' : 'Nothing is in progress.', 'exitApp', 'Close', 'Stay', false],
};
function renderDialog() {
  if (!app.dialog || !DIALOGS[app.dialog]) return '';
  const d = DIALOGS[app.dialog](app.w ? summary(app.w, now()) : { sets: 0, done: 0, skipped: 0 });
  return `<div class="dialog-wrap"><div class="ez-scrim"></div><section class="ez-dialog" role="alertdialog" aria-label="${esc(d[0])}"><h2 class="heading">${esc(d[0])}</h2><p class="body">${esc(d[1])}</p><div class="ez-dialog__acts">` +
    `<div data-a="dlgOk" data-ok="${d[2]}">${EZ.Button({ label: d[3], variant: d[5] ? 'destructive' : 'primary', block: true })}</div><div data-a="closeDialog">${EZ.Button({ label: d[4], variant: 'secondary', block: true })}</div></div></section></div>`;
}
function render() {
  const c = cover(), t = now();
  root.className = c ? 'cover' : 'open';
  if (app.toast && t > app.toast.until) app.toast = null;
  app.bannerOn = app.syncView.kind !== 'idle' && app.view !== 'workout';
  let body;
  if (app.view === 'workout' && app.w) body = renderWorkout(app, c, t);
  else if (app.view === 'complete' && app.w) body = renderComplete(app, c, t);
  else if (app.view === 'settings') body = renderSettings(app, c);
  else body = renderToday(app, c, t);
  const sc = root.querySelector('.screen'), keep = sc ? sc.scrollTop : 0;
  root.innerHTML = (app.view === 'workout' ? '' : syncBanner(app.syncView, c)) + body +
    (app.toast ? `<div class="toast-wrap">${EZ.Toast({ text: app.toast.text, dismiss: false })}</div>` : '') + renderDialog();
  const sc2 = root.querySelector('.screen'); if (sc2 && keep) sc2.scrollTop = keep;
  root.dataset.view = app.view;
}

/* ---------- ticker: rest timer text and buzz ---------- */
function tick() {
  const w = app.w;
  if (!w || !isActive(w) || !w.rest) return;
  const t = now(), s = settings();
  const b = buzzDue(w.rest, t, { enabled: s.rest_buzz !== false, offsetS: s.second_buzz_offset_s == null ? 180 : s.second_buzz_offset_s });
  if (b.buzzes !== w.rest.buzzes) {
    if (b.fire) vibrate(BUZZ_PATTERNS[b.buzzes - 1] || BUZZ_PATTERNS[0]);
    act({ type: 'buzzed', buzzes: b.buzzes });
  }
  if (app.view !== 'workout' || app.dialog) return;
  const v = restView(w.rest, t), tm = root.querySelector('.ez-timer');
  if (!v || !tm) return;
  const want = v.paused ? 'paused' : v.over ? 'over' : 'resting';
  if (!tm.classList.contains('is-' + want)) return render();
  tm.querySelector('.ez-timer__t').textContent = mmss(v.elapsed);
  tm.querySelector('.ez-timer__target').textContent = v.over ? `target ${mmss(v.target)} · +${mmss(v.elapsed - v.target)}` : `/ ${mmss(v.target)}`;
}

/* ---------- boot ---------- */
async function boot() {
  document.documentElement.dataset.version = VERSION;
  app.version = VERSION;
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname);   // back from the SSO round trip: drop ?signin
  app.store = await openStore();
  await app.store.set('shellVersion', VERSION);   // lets the service worker keep serving this version to a workout in progress
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { /* optional */ }
  engine = createEngine({
    store: app.store, send: postEvents, onRefresh: refreshState,
    onChange: (v) => { app.syncView = v; render(); },
  });
  wake = createWakeLock({ wanted: () => isActive(app.w) && app.view !== 'complete' && settings().keep_awake !== false });

  app.cache = (await app.store.get('state')) || null;
  app.lastStartedSeq = (await app.store.get('lastStartedSeq')) ?? null;
  const saved = await app.store.get('workout');
  if (saved) {
    const r = restoreWorkout(saved);
    if (r.w && r.w.ended) await persist({ del: ['workout', 'workoutActive'] });
    else if (r.w) { app.w = r.w; app.view = initialView(r.w); if (r.repaired.length) await persist({ w: r.w }); }
    else app.toast = { text: 'The workout screen could not be restored. Logged sets are safe.', until: now() + 8000 };
  }
  await engine.refreshView();
  backTrap = installBackTrap({ onBack });
  sw = await setupUpdates({
    workoutActive: async () => !!app.w || !!(await app.store.get('workoutActive')),
    onState: (s) => { app.updateWaiting = s.waiting; if (app.view === 'settings') render(); },
  }).catch(() => ({ supported: false }));
  render();
  if (isActive(app.w) && app.view === 'workout') wake.acquire();

  setInterval(tick, 500);
  setInterval(() => { if (engine.getView().pending && engine.getView().kind !== 'auth') engine.flush(); }, 30000);
  window.addEventListener('online', () => engine.flush());
  window.addEventListener('resize', render);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { engine.flush(); tick(); } });
  engine.flush();
  document.documentElement.dataset.ready = '1';
}

boot().catch((err) => {
  console.error(err);
  root.innerHTML = `<div class="screen"><div class="stack"><h1 class="title">ezgym could not start</h1><p class="body muted2">${esc(err && err.message || err)}</p></div></div>`;
});
