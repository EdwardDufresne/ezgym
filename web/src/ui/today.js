import { A, esc, fmtW } from './common.js';
import { summary } from '../logic/session.js';
import { reviewRows } from '../logic/proposals.js';
import { LIFT_SHORT } from '../logic/program.js';

const EZ = () => window.EZ;

/** Is the cached next session already used up (started or done here) and waiting for a sync to move on? */
export function nextIsStale(cache, lastStartedSeq) {
  return !!cache && lastStartedSeq != null && cache.next_session && cache.next_session.seq <= lastStartedSeq;
}

export const tabBar = (active, cover) => {
  const order = ['today', 'history', 'program'];
  let k = 0;
  const tb = EZ().TabBar({ active }).replace(/<button type="button" class="ez-tab/g, () => `<button type="button" data-a="tab" data-tab="${order[k++]}" class="ez-tab`);
  return `<div class="tabs-wrap${cover ? ' is-cover' : ''}">${tb}</div>`;
};

/** The one definition of a set count: working sets lifted (warm-ups and AUX sets never count; skipped sets are named, not counted). */
export const doneLine = (dt) => `${dt.done} working sets logged${dt.skipped ? ` · ${dt.skipped} skipped` : ''} · ${dt.minutes} min`;

export function reviewOf(app) {
  return reviewRows({ proposals: (app.cache && app.cache.pending_proposals) || [], suggestions: (app.cache && app.cache.pending_suggestions) || [], decided: app.decided || {} });
}

const TAG = { tm: 'TM', rest: 'rest', acc: 'weight' };
/** One compact review row (approved inline design): title over old > new, then an X and a check icon button. */
function row(r, cover, left) {
  const sz = cover ? 'cover' : null;
  const btn = (act, label, icon, v) => `<div data-a="${act}" data-id="${esc(r.id)}" role="button" aria-label="${esc(label)}" class="rv-b">${EZ().Button({ icon, variant: v, size: sz })}</div>`;
  const bg = (cl, ic) => `<div class="rv-bg ${cl}" aria-hidden="true">${EZ().icon(ic, 26)}</div>`;
  return `<div class="rv-swipe" data-swipe="review" data-review="${esc(r.id)}" data-id="${esc(r.id)}"${r.detail ? ` title="${esc(r.detail)}"` : ''}>${bg('rv-l', 'check')}${bg('rv-r', 'close')}` +
    `<div class="rv-row${cover ? ' is-cover' : ''}" data-swipe-track data-x="0"><div class="rv-main"><span class="label rv-t">${esc(r.title)}</span>` +
    `<span class="rv-vals"><span class="ez-num num-sm muted">${esc(r.was)}</span>${EZ().icon('next', 16)}<span class="ez-num num-sm">${esc(r.now)}</span><span class="meta muted2">${esc(TAG[r.kind] || '')}${left ? ` · ${left} left` : ''}</span></span></div>` +
    `${btn('reviewNo', `${r.no} ${r.was}`, 'close', 'ghost')}${btn('reviewYes', `${r.yes} ${r.now}`, 'check', 'secondary')}</div></div>`;
}

/** The inline review, under the Start button: compact rows, X (Hold/Keep) and check (Accept). Cover: one row at a time. */
function inlineRows(app, rows, cover, done) {
  if (!rows.length) return '';
  const np = rows.length;
  const show = cover ? rows.slice(0, 1) : (app.reviewMore ? rows : rows.slice(0, 3)), rest = np - show.length;
  // cover: no room for a header line, the count rides on the row
  let h = `<div class="rv" data-review-box>` + (cover ? '' : `<div style="display:flex;justify-content:space-between;align-items:baseline"><span class="caps muted">${done ? 'To review' : 'Before you start'}</span><span class="meta ez-num muted">${np} left</span></div>`) + show.map((r) => row(r, cover, cover ? np : 0)).join('');
  if (!cover) h += `<span class="meta muted2 rv-hint" data-swipe-hint>Swipe right to accept, left to ${esc(show[0].no.toLowerCase())}</span>`;
  if (rest > 0 && !cover) h += A('reviewMore', EZ().Button({ label: `Show ${rest} more`, variant: 'ghost', block: true }));
  else if (rest > 0) h += '';          // the count above says how many are left
  else if (app.reviewMore && np > 3 && !cover) h += A('reviewMore', EZ().Button({ label: 'Show fewer', variant: 'ghost', block: true }));
  return h + '</div>';
}

function startBtnRaw(label, cover, variant = 'primary') { return A('start', EZ().Button({ label, icon: 'play', variant, size: cover ? 'cover' : 'lg', block: true })); }

export function renderToday(app, cover, now) {
  const w = app.w, rx = app.cache && app.cache.next_session, rows = reviewOf(app);
  const lifts = (r) => r.lifts.map((l) => l.name).join(' + ');
  const shortLifts = (r) => r.lifts.map((l) => LIFT_SHORT[l.lift] || l.name).join(' + ');
  const blk = (r) => (r.block ? `${r.block.name}, week ${r.block.wave_number}` : '');
  const sz = cover ? 'cover' : 'lg';
  const stale = nextIsStale(app.cache, app.lastStartedSeq);
  const dt = app.doneToday;
  // Start is refused (not just hidden) in main.js too: nothing could be kept, or the saved workout must not be overwritten
  const noStore = !!(app.store && app.store.unavailable), blocked = noStore || !!app.renderFailed;
  const startBtn = (...a) => (blocked ? '' : startBtnRaw(...a));
  let body;
  if (w && !w.ended) {
    const sm = summary(w, now);
    body = `<span class="caps">In progress · ${sm.done} of ${sm.sets} sets${sm.skipped ? ` · ${sm.skipped} skipped` : ''}</span><span class="title">${esc(w.title)}</span>` +
      `<span class="meta muted2">${esc(lifts(w.rx))} · ${esc(blk(w.rx))}</span>` + A('resumeWorkout', EZ().Button({ label: 'Resume workout', icon: 'play', variant: 'primary', size: sz, block: true }));
  } else if (dt && (stale || !rx)) {
    body = `<span class="caps muted">Done for today</span><span class="title">${esc(dt.title)}</span><span class="meta muted2">${doneLine(dt)}</span>` +
      inlineRows(app, rows, cover, true) + `<span class="body muted2">The next session loads after your last sets sync.</span>` + A('retryLoad', EZ().Button({ label: 'Check now', variant: 'secondary', size: sz, block: true }));
  } else if (dt && rx) {
    // cover: no room for the next session's lifts, so Start comes straight after the done line and stays above the tab strip
    body = cover
      ? `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><span class="heading">${esc(dt.title)}</span><span class="meta muted2" style="white-space:nowrap">Done for today</span></div><span class="meta muted2">${doneLine(dt)}</span>` + startBtn(`Start ${rx.title}`, cover, 'secondary') + inlineRows(app, rows, cover, true)
      : `<span class="caps muted">Done for today</span><span class="title">${esc(dt.title)}</span><span class="meta muted2">${doneLine(dt)}</span>` +
      `<span class="caps muted">Next session</span><span class="label">${esc(rx.title)}</span><span class="meta muted2">${esc(lifts(rx))} · ${esc(blk(rx))}</span>` + startBtn(`Start ${rx.title}`, cover, 'secondary') + inlineRows(app, rows, cover, true);
  } else if (stale && rx) {
    // the last session was started here and its events have not synced: the cached "next" is the same one, so Start would repeat it
    body = `<span class="caps muted">Next session</span><span class="body muted2">The next session loads after your last sets sync.</span>` + A('retryLoad', EZ().Button({ label: 'Check now', variant: 'secondary', size: sz, block: true }));
  } else if (rx && app.cache.settings && app.cache.settings.program && rx.program_id !== app.cache.settings.program) {
    // a program switch is queued: the cached session belongs to the old program, so it cannot be started until the new one has loaded
    body = `<span class="caps muted">Program switched</span><span class="body muted2">The first session of the new program loads once the change has synced.</span>` + A('retryLoad', EZ().Button({ label: 'Check now', variant: 'secondary', size: sz, block: true }));
  } else if (!rx) {
    body = `<span class="caps muted">No program loaded</span><span class="body muted2">Open ezgym once with a connection to load the first session. After that it works without one.</span>` + A('retryLoad', EZ().Button({ label: 'Try again', variant: 'secondary', size: sz, block: true }));
  } else {
    const waiting = Object.keys(app.decided || {}).length && app.syncView && app.syncView.pending;
    // cover: one heading line (no room for a title and a meta line above Start), the block on its right
    body = (cover
      ? `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><span class="heading">${esc(rx.title)} · ${esc(shortLifts(rx))}</span><span class="meta muted2" style="white-space:nowrap">${esc(blk(rx))}</span></div>`
      : `<span class="caps muted">Next session</span><span class="title">${esc(rx.title)}</span><span class="meta muted2">${esc(lifts(rx))} · ${esc(blk(rx))}</span>`) +
      startBtn('Start workout', cover) + inlineRows(app, rows, cover, false) +
      (waiting ? `<span class="meta muted2">A TM change you accepted shows in the weights once it has synced.</span>` : '');
  }
  return `<div class="screen has-tabs${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><div class="row sp"><h1 class="title" style="margin:0;flex:1">Today</h1>${rx || w ? A('openPrint', EZ().Button({ label: 'Print', variant: 'ghost', size: cover ? 'cover' : null })) : ''}${A('openSettings', EZ().IconButton({ icon: 'gear', label: 'Settings', size: cover ? 'cover' : null, hideLabel: !!cover }))}</div>` +
    `<section class="panel" data-today>${body}</section>` +
    (noStore ? '<p class="meta" style="color:var(--red);margin:0" data-storage-unavailable>Storage unavailable. Workouts can\'t be saved on this phone, so Start is off. Close and reopen ezgym, or restart the phone.</p>'
      : app.renderFailed ? '<p class="meta" style="color:var(--red);margin:0">Your saved workout could not be shown. It is kept safe on this phone; Start is off until it is looked at.</p>'
      : app.store && app.store.volatile ? '<p class="meta" style="color:var(--red);margin:0">This browser cannot keep data on the phone. Sets are only held until the page closes.</p>' : '') + '</div></div>' + tabBar('today', cover);
}
