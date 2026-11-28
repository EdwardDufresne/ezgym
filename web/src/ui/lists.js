// History: read-only for Monday (the full version comes after). Program lives in ui/program.js.
import { A, esc, fmtW } from './common.js';
import { tabBar } from './today.js';

const EZ = () => window.EZ;
const LIFT = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };
const day = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); } catch { return ''; } };

export function renderHistory(app, cover) {
  const list = (app.history || []).filter((h) => h.status !== 'deleted');
  const rows = list.map((h) => {
    const tops = (h.top_sets || []).map((t) => `${LIFT[t.lift] || t.lift} ${fmtW(t.weight)} × ${t.reps}`).join(' · ');
    return `<article class="hist-row" data-session="${esc(h.id)}"><div class="row sp"><span class="label">Session ${esc(h.session_key)} · #${h.seq + 1}</span><span class="meta muted">${esc(day(h.started_at))}</span></div>` +
      `<span class="meta muted2">${h.sets_logged} sets logged incl. warm-ups${h.sets_skipped ? ` · ${h.sets_skipped} skipped` : ''}${h.status === 'in_progress' ? ' · in progress' : ''}${h.ended_early ? ' · ended early' : ''}</span>` +
      (tops ? `<span class="ez-num num-sm">${esc(tops)}</span>` : '') + (h.note ? `<span class="meta muted2">“${esc(h.note)}”</span>` : '') + '</article>';
  }).join('');
  const body = list.length ? rows : `<p class="body muted2">${app.historyLoaded ? 'No sessions yet. The first one shows here once it has synced.' : 'History loads when there is a connection.'}</p>`;
  return `<div class="screen has-tabs${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><h1 class="title" style="margin:0">History</h1>${body}</div></div>` + tabBar('history', cover);
}
