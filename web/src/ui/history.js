// History tab (brief 5.2): the list of sessions, a detail screen where any set can be corrected with the workout's steppers,
// delete with a confirm, and "Recently deleted" to bring one back. Rules live in logic/history.js; this only draws them.
import { A, esc, fmtW, hdrBtn, backName, emptyCard } from './common.js';
import { tabBar } from './today.js';
import { overlayList, overlayEntries, groupSessions, resultsOf, countsLine, dayLabel, minutesOf, buildDetail, applyPending, groupRows, findRow, setCountOf, accCountOf, localRows } from '../logic/history.js';
import { setCountsText } from '../logic/session.js';

const EZ = () => window.EZ;

/* ---------- list ---------- */

function sessionRow(h, cover) {
  const res = resultsOf(h);
  const meta = res.map((r) => `${esc(r.name)} ${esc(fmtW(r.weight))} × ${r.reps}`).concat([esc(countsLine(h)) + (h.ended_early ? ' · ended early' : '')]);
  const trail = h.status === 'in_progress' ? EZ().Chip({ label: 'In progress' }) : h.waiting || h.local ? EZ().Chip({ label: 'Not synced' }) : '';
  const row = EZ().ListRow({ title: `${dayLabel(h.started_at)} · Session ${h.session_key}`, meta: '\u0001', trail, chevron: h.status !== 'in_progress', size: cover ? 'cover' : null })
    .replace('\u0001', meta.join('</span><span class="meta">'));
  return h.status === 'in_progress' ? `<div data-session="${esc(h.id)}">${row}</div>` : A('openSession', row, ` data-id="${esc(h.id)}" data-session="${esc(h.id)}"`);
}

export function renderHistory(app, cover) {
  const { shown, deleted } = overlayList(localRows(app.local, app.history).concat(app.history || []), overlayEntries(app.syncView));
  const groups = groupSessions(shown, app.cache && app.cache.blocks);
  const body = groups.map((g) => `<section class="hd-grp"><span class="caps muted">${esc(g.label)}</span><div class="ez-group">${g.rows.map((h) => sessionRow(h, cover)).join('')}</div></section>`).join('');
  const empty = app.historyLoaded ? emptyCard('history', 'No sessions yet', 'The first one shows here once it has synced.')
    : emptyCard('history', 'History is offline', 'History loads when there is a connection.');
  const rd = deleted.length ? A('openDeleted', `<div class="ez-group">${EZ().ListRow({ title: 'Recently deleted', meta: `${deleted.length} session${deleted.length > 1 ? 's' : ''} you can bring back`, size: cover ? 'cover' : null })}</div>`, ' data-deleted-row') : '';
  return `<div class="screen has-tabs${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><h1 class="title" style="margin:0">History</h1>${shown.length ? body : empty}${rd}</div></div>` + tabBar('history', cover);
}

/* ---------- recently deleted ---------- */

export function renderDeleted(app, cover) {
  const { deleted } = overlayList(localRows(app.local, app.history).concat(app.history || []), overlayEntries(app.syncView));
  const rows = deleted.map((h) => `<article class="panel hd-del" data-deleted="${esc(h.id)}"><span class="label">${esc(dayLabel(h.started_at))} · Session ${esc(h.session_key)}</span>` +
    `<span class="meta muted2">${esc(resultsOf(h).map((r) => `${r.name} ${fmtW(r.weight)} × ${r.reps}`).join(' · ') || countsLine(h))}</span>` +
    A('restoreSession', EZ().Button({ label: 'Restore session', icon: 'undo', variant: 'secondary', size: cover ? 'cover' : null, block: true }), ` data-id="${esc(h.id)}"`) + '</article>').join('');
  const back = cover ? '' : `<div class="row">${hdrBtn('popScreen', backName(app, 'history'), 'back', false)}</div>`;
  const body = deleted.length ? rows : emptyCard('trash', 'Nothing deleted', 'A session you delete shows here, so you can bring it back.');
  return `<div class="screen${cover ? ' has-band' : ''}${app.bannerOn ? ' has-banner' : ''}"><div class="stack">${back}<h1 class="${cover ? 'heading' : 'title'}" style="margin:0">Recently deleted</h1>` +
    `<p class="meta muted2" style="margin:0">Restoring brings back its sets, results and any proposals it made.</p>${body}</div></div>` +
    (cover ? `<div class="abs band" style="left:12px;top:421px;width:194px;height:132px;display:flex">${A('popScreen', EZ().Button({ label: backName(app, 'history'), icon: 'back', variant: 'secondary', size: 'cover' }), ' style="flex:1"')}</div>` : '');
}

/* ---------- detail ---------- */

const unit = (s) => (s.equipment === 'powerblock' ? 'lb / hand' : 'lb');
const valueText = (r) => {
  if (r.status !== 'logged') return r.status === 'skipped' ? 'skipped' : 'not logged';
  const bw = r.step.equipment === 'bodyweight';
  return `${bw || r.weight == null ? '' : fmtW(r.weight) + ' × '}${r.reps}${r.amrap ? ' ★' : ''}${r.weight == null && !bw ? ' reps' : ''}`;
};

function setRow(r, cover) {
  const off = r.status !== 'logged', am = r.amrap && !off;
  const note = r.pending ? EZ().Chip({ label: 'Not synced' }) : off ? '' : am && r.weight ? `e1RM ${Math.round(r.weight * (1 + r.reps / 30))}` : '';
  return `<button type="button" class="hd-set${cover ? ' is-cover' : ''}" data-a="hdEdit" data-id="${esc(r.id)}" data-row="${esc(r.id)}" data-status="${r.status}">` +
    `<span class="meta hd-lbl">${esc(r.label)}</span><span class="ez-num num-sm hd-val" style="color:${off ? 'var(--ink-3)' : am ? 'var(--amrap)' : r.warm ? 'var(--ink-2)' : 'var(--ink)'}">${esc(valueText(r))}</span><span class="meta hd-note">${note}</span></button>`;
}

function editor(app, found, cover) {
  const { row } = found, s = row.step, ed = app.hd.edit, sk = ed.was !== 'logged';
  const bw = s.equipment === 'bodyweight';
  const w = EZ().Stepper({ kind: 'weight', size: 'compact', value: ed.weight == null ? '—' : fmtW(ed.weight), unit: unit(s) + (s.perSide ? ' · each side' : ''), step: s.stepW, label: 'Weight' });
  const reps = row.amrap ? EZ().Stepper({ kind: 'amrap', size: 'compact', value: ed.reps, min: s.reps, target: s.reps, label: 'Reps' })
    : EZ().Stepper({ kind: 'reps', size: 'compact', value: ed.reps, unit: s.repsMax ? `reps · ${s.reps}–${s.repsMax}` : 'reps', step: 1, label: 'Reps' });
  const head = `<span class="meta" style="display:flex;justify-content:space-between;gap:8px"><span style="color:var(--ink)">${esc(row.label)} · correcting${sk ? (ed.was === 'skipped' ? ' (was skipped)' : ' (was not logged)') : ''}</span>${row.amrap ? `<span style="color:var(--amrap)">AMRAP · beat ${s.reps}</span>` : ''}</span>`;
  const buttons = cover ? '' : `<div style="display:flex;gap:8px;margin-top:4px">${A('hdCancel', EZ().Button({ label: 'Cancel', variant: 'secondary', block: true }), ' style="flex:1;display:flex"')}${A('hdSave', EZ().Button({ label: sk ? 'Log set' : 'Save', icon: 'check', variant: 'primary', block: true }), ' style="flex:1;display:flex"')}</div>`;
  const steppers = cover ? `<div class="hd-pair" style="display:grid;grid-template-columns:repeat(${bw ? 1 : 2},minmax(0,1fr));gap:8px">${bw ? '' : A('hweight', w, ' data-field="weight"')}${A('hreps', reps, ' data-field="reps"')}</div>`
    : `${bw ? '' : A('hweight', w, ' data-field="weight"')}${A('hreps', reps, ' data-field="reps"')}`;
  return `<div class="hd-edit${cover ? ' edit2' : ''}" data-tok="${esc(row.id)}" data-editor>${head}${steppers}${buttons}</div>`;
}

export function renderHistoryDetail(app, cover) {
  const hd = app.hd || {}, h = (app.history || []).find((x) => x.id === hd.id), raw = app.hdData;
  const back = hdrBtn('popScreen', backName(app, 'history'), 'back', cover);
  const band = cover ? `<div class="abs band${app.dialog ? ' dis' : ''}" style="left:12px;top:421px;width:194px;height:132px;display:flex;gap:8px">` +
    (hd.edit ? A('hdSave', EZ().Button({ label: hd.edit.was !== 'logged' ? 'Log' : 'Save', icon: 'check', variant: 'primary', size: 'cover' }), ' style="flex:1"') + A('hdCancel', EZ().Button({ label: 'Cancel', icon: 'close', variant: 'secondary', size: 'cover' }), ' style="width:72px"')
      : A('popScreen', EZ().Button({ label: backName(app, 'history'), icon: 'back', variant: 'secondary', size: 'cover' }), ' style="flex:1"')) + '</div>' : '';
  const wrap = (inner) => `<div class="screen${cover ? ' has-band' : ''}${app.bannerOn ? ' has-banner' : ''}" data-keep="hd">${inner}</div>` + band;
  if (!raw || raw.id !== hd.id) {
    const msg = 'This session loads when there is a connection.';
    return wrap(`<div class="stack">${cover ? '' : `<div class="row">${back}</div>`}${hd.loading ? emptyCard('history', 'Loading this session…', '', { attrs: 'data-detail-empty' }) : emptyCard('history', 'Session is offline', msg, { attrs: 'data-detail-empty' })}${hd.loading ? '' : A('hdRetry', EZ().Button({ label: 'Try again', variant: 'secondary', size: cover ? 'cover' : null, block: true }))}</div>`);
  }
  const d = applyPending(raw, overlayEntries(app.syncView)), sections = app.hdSections = buildDetail(d, { catalog: (app.cache && app.cache.next_session && app.cache.next_session.catalog) || [] });
  const editing = hd.edit ? findRow(sections, hd.edit.id) : null;
  const mins = minutesOf(d), block = (app.cache && (app.cache.blocks || []).find((b) => b.key === d.block_key)) || null;
  const title = `${dayLabel(d.started_at)} · Session ${d.session_key}`;
  const sub = `${block ? block.name : String(d.block_key).replace(/_/g, ' ')} · week ${d.wave + 1}${mins ? ` · ${mins} min` : ''}${d.ended_early ? ' · ended early' : ''}`;
  const del = hdrBtn('askDelete', 'Delete session', 'trash', cover, 'destructive');
  const head = cover
    ? `<header class="hd-head"><div class="hd-head__t"><span class="heading">${esc(title)}</span><span class="meta muted">${esc(sub)}</span></div>${del}</header>`
    : `<header class="hd-head">${back}<div style="flex:1"></div>${del}</header><div style="display:flex;flex-direction:column;gap:4px"><h1 class="title" style="margin:0">${esc(title)}</h1><span class="meta muted">${esc(sub)}</span></div>`;
  const waiting = d.local ? `<p class="meta muted2 hd-wait" data-waiting data-local style="margin:0">Not synced yet. Fixes you make here are sent after the session, once there is a connection.</p>` : d.waiting ? `<p class="meta muted2 hd-wait" data-waiting style="margin:0">${d.waiting} change${d.waiting > 1 ? 's' : ''} waiting to sync. Results and proposals update once they are sent.</p>` : '';
  const note = d.note ? `<p class="meta muted2" style="margin:0" data-note>“${esc(d.note)}”</p>` : '';
  const secs = sections.map((s) => {
    const r = s.result;
    const line = s.main ? `<span class="meta" style="display:block;margin:2px 0 4px;color:${r && r.amrap ? 'var(--amrap)' : 'var(--ink-3)'}" data-result="${esc(s.key)}">${r ? `${r.amrap ? '★ ' : ''}${esc(fmtW(r.weight))} × ${r.reps}${r.e1rm ? ` · e1RM ${r.e1rm}` : ''}${r.amrap ? ` · beat ${r.beat}` : ''}` : 'No top set logged'}</span>` : '';
    const groups = groupRows(s.rows).map((g, gi, all) => {
      const label = !s.main && all.length === 1 ? '' : `<span class="caps muted hd-sub">${esc(g.label)}</span>`;
      return label + `<div class="ez-group hd-rows">${g.rows.map((r) => (editing && editing.row.id === r.id ? editor(app, editing, cover) : setRow(r, cover))).join('')}</div>`;
    }).join('');
    return `<section class="hd-sec" data-lift="${esc(s.key)}"><span class="caps muted">${esc(s.name)}${s.tm ? ' · TM ' + fmtW(s.tm) : ''}</span>${line}${groups}</section>`;
  }).join('');
  return wrap(`<div class="stack hd-stack">${head}${waiting}${note}${secs}<span class="meta muted" style="margin:0">${setCountsText({ done: setCountOf(sections), acc: accCountOf(sections) })}. Tap a set to correct it.</span></div>`);
}

/** Keep the open editor in view after each render (once per set, so scrolling by hand is never fought). */
let lastTok = '';
export function afterHistory(root) {
  const ed = root.querySelector('.hd-edit');
  if (!ed) { lastTok = ''; return; }
  const tok = ed.getAttribute('data-tok');
  if (tok === lastTok) return;
  lastTok = tok;
  const sc = ed.closest('.screen');
  if (!sc) return;
  const r = sc.getBoundingClientRect(), b = ed.getBoundingClientRect();
  if (b.bottom > r.bottom) sc.scrollTop += b.bottom - r.bottom + 8; else if (b.top < r.top) sc.scrollTop -= r.top - b.top + 8;
}
