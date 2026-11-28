// History and Program: read-only for Monday (the full versions come after). They show what the server has told us.
import { A, esc, fmtW } from './common.js';
import { tabBar } from './today.js';

const EZ = () => window.EZ;
const LIFT = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };
const day = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); } catch { return ''; } };

/** The same definition as Today and Complete: working sets lifted, skipped sets named apart, warm-ups never counted.
 *  An older server (no working_sets_done) only has the all-sets count, and the line says so. */
export function setsLine(h) {
  if (h.working_sets_done == null) return `${h.sets_logged} sets logged incl. warm-ups${h.sets_skipped ? ` · ${h.sets_skipped} skipped` : ''}`;
  const skipped = h.working_sets_skipped || 0;
  return `${h.working_sets_done} working sets logged${skipped ? ` · ${skipped} skipped` : ''}`;
}

export function renderHistory(app, cover) {
  const list = (app.history || []).filter((h) => h.status !== 'deleted');
  const rows = list.map((h) => {
    const tops = (h.top_sets || []).map((t) => `${LIFT[t.lift] || t.lift} ${fmtW(t.weight)} × ${t.reps}`).join(' · ');
    return `<article class="hist-row" data-session="${esc(h.id)}"><div class="row sp"><span class="label">Session ${esc(h.session_key)} · #${h.seq + 1}</span><span class="meta muted">${esc(day(h.started_at))}</span></div>` +
      `<span class="meta muted2">${setsLine(h)}${h.status === 'in_progress' ? ' · in progress' : ''}${h.ended_early ? ' · ended early' : ''}</span>` +
      (tops ? `<span class="ez-num num-sm">${esc(tops)}</span>` : '') + (h.note ? `<span class="meta muted2">“${esc(h.note)}”</span>` : '') + '</article>';
  }).join('');
  const body = list.length ? rows : `<p class="body muted2">${app.historyLoaded ? 'No sessions yet. The first one shows here once it has synced.' : 'History loads when there is a connection.'}</p>`;
  return `<div class="screen has-tabs${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><h1 class="title" style="margin:0">History</h1>${body}</div></div>` + tabBar('history', cover);
}

export function renderProgram(app, cover) {
  const c = app.cache;
  if (!c) return `<div class="screen has-tabs"><div class="stack"><h1 class="title" style="margin:0">Program</h1><p class="body muted2">The program loads when there is a connection.</p></div></div>` + tabBar('program', cover);
  const pos = c.position || {}, tms = c.tms || {};
  const here = `${pos.block_name || ''}, week ${pos.wave_number || 1} of ${pos.waves_in_block || ''} · ${pos.scheme_label || ''}`;
  const tmRows = ['squat', 'bench', 'deadlift', 'press'].filter((k) => tms[k]).map((k) => `<div class="cp-row" data-tm="${k}"><span class="cp-main"><span class="label">${LIFT[k]}</span><span class="meta muted2">${tms[k].source === 'initial' ? 'Starting max' : tms[k].source === 'manual' ? 'Set by hand' : 'Accepted'}</span></span><span class="ez-num num-md">${fmtW(tms[k].tm)}</span></div>`).join('');
  const blocks = (c.blocks || []).map((b) => `<div class="cp-row"><span class="cp-main"><span class="label">${esc(b.name || b.key.replace(/_/g, ' '))}</span><span class="meta muted2">${b.waves} week${b.waves > 1 ? 's' : ''} · sessions ${b.first_seq + 1}–${b.last_seq + 1}</span></span>${pos.block_key === b.key ? '<span class="caps">Here</span>' : ''}</div>`).join('');
  return `<div class="screen has-tabs${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><h1 class="title" style="margin:0">Program</h1>` +
    `<section class="panel"><span class="caps muted">You are here</span><span class="label">${esc(here)}</span><span class="meta muted2">${c.completed_sessions || 0} session${c.completed_sessions === 1 ? '' : 's'} done</span></section>` +
    `<section class="cp-sec"><span class="caps muted">Training maxes</span>${tmRows}</section><section class="cp-sec"><span class="caps muted">Blocks</span>${blocks}</section></div></div>` + tabBar('program', cover);
}
