import { A, esc, fmtW } from './common.js';
import { summary } from '../logic/session.js';
const EZ = () => window.EZ;

export function renderComplete(app, cover, now) {
  const w = app.w, sm = summary(w, now), v = app.syncView;
  const pending = v.pending;
  const tops = sm.tops.map((t) => `<div class="row sp"><span class="label">${esc(t.lift)}</span><span class="ez-num num-md" style="color:${t.missed ? 'var(--red)' : 'var(--amrap)'}">${fmtW(t.weight)} × ${t.reps}</span></div>`).join('');
  const proposals = pending > 0
    ? 'Proposals after sync'
    : (app.cache && app.cache.pending_proposals && app.cache.pending_proposals.length ? `${app.cache.pending_proposals.length} proposal${app.cache.pending_proposals.length > 1 ? 's' : ''} to review` : 'No new proposals');
  const top = app.bannerOn ? (cover ? 48 : 40) : 0;
  return `<div class="screen${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><h1 class="title" style="margin:0">Workout complete</h1>` +
    `<section class="panel"><span class="caps muted">${sm.minutes} min · ${sm.done} done · ${sm.skipped} skipped</span>${tops || '<span class="body muted2">No top sets logged.</span>'}</section>` +
    `<section class="panel"><span class="caps muted">Saved on this phone</span><span class="body muted2">${pending > 0 ? `${pending} not synced yet. It sends itself when a connection is back.` : 'Synced.'}</span><span class="label" data-proposals>${esc(proposals)}</span></section>` +
    A('finishDone', EZ().Button({ label: 'Done', icon: 'check', variant: 'primary', size: cover ? 'cover' : 'lg', block: true })) + '</div></div>';
}
