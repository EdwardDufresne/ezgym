import { A, esc, fmtW } from './common.js';
import { summary } from '../logic/session.js';
import { liftResults, skippedSets, resultLine, proposalsLine } from '../logic/results.js';

const EZ = () => window.EZ;

export function renderComplete(app, cover, now) {
  const w = app.w, sm = summary(w, now), pending = app.syncView.pending;
  const res = liftResults(w, app.history || []);
  const cards = res.map((r) => {
    const col = r.state === 'beat' ? 'var(--green)' : r.state === 'missed' ? 'var(--red)' : 'var(--ink-2)';
    return `<article class="cp-res" data-lift="${esc(r.lift)}" data-state="${r.state}"><span style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span class="label">${esc(r.name)}</span>${r.pr ? EZ().Chip({ label: 'PR', tone: 'amrap', icon: 'star' }) : ''}</span>` +
      `<span class="ez-num ${cover || res.length > 1 ? 'num-md' : 'num-lg'}" style="white-space:nowrap;color:${r.state === 'skipped' ? 'var(--ink-3)' : r.amrap ? 'var(--amrap)' : 'var(--ink)'}">${r.state === 'skipped' ? '—' : fmtW(r.weight) + ' × ' + r.reps}</span>` +
      `<span class="meta cp-line" style="color:${col}">${esc(resultLine(r))}</span>` +
      (r.e1rm ? `<span class="meta muted">e1RM <b class="ez-num" style="color:var(--ink)">${r.e1rm}</b>${r.best ? ' · best ' + r.best : ''}</span>` : '') + '</article>';
  }).join('');
  const sk = skippedSets(w).map((s) => {
    const shown = s.labels.length > 3 ? s.labels.slice(0, 3).join(', ') + ` +${s.labels.length - 3} more` : s.labels.join(', ');
    return `<div class="cp-row" data-skip="${esc(s.name)}"><span class="cp-main"><span class="label">${esc(s.name)}</span><span class="meta muted2">${esc(shown)}</span></span><span class="ez-num num-sm muted">${s.labels.length}</span></div>`;
  }).join('');
  const props = proposalsLine({ pending, serverProposals: (app.cache && app.cache.pending_proposals || []).length });
  const sync = pending > 0 ? `${pending} not synced yet. It sends itself when a connection is back.` : 'Synced.';
  const head = `<div><h1 class="${cover ? 'heading' : 'title'}" style="margin:0">Workout complete</h1><span class="meta muted2">${sm.done} sets logged · ${sm.skipped} skipped · <b class="ez-num cp-min">${sm.minutes} min</b>${w.endedEarly ? ' · ended early' : ''}</span></div>`;
  const note = cover ? '' : `<label class="caps muted" for="note">Note · optional</label><textarea id="note" rows="3" placeholder="How did it go?" class="cp-note">${esc(app.note || '')}</textarea>`;
  const scroll = cover ? 'left:12px;right:12px;top:8px;height:316px' : 'left:16px;right:16px;top:24px;bottom:104px';
  const inner = head + `<div class="cp-grid${res.length === 1 ? ' one' : ''}">${cards}</div>` +
    `<section class="cp-sec"><span class="caps muted">Saved on this phone</span><span class="body muted2" data-sync-line>${esc(sync)}</span><span class="label" data-proposals>${esc(props)}</span></section>` +
    (sk ? `<section class="cp-sec"><span class="caps muted">Skipped sets</span>${sk}</section>` : '') + note;
  return `<div class="abs cp-scroll" style="${scroll}">${inner}</div>` +
    `<div class="abs ${cover ? 'cvbtn' : ''}" style="${cover ? 'left:12px;right:12px;top:330px' : 'left:16px;right:16px;bottom:24px'}">${A('finishDone', EZ().Button({ label: 'Done', icon: 'check', variant: 'primary', size: cover ? null : 'lg', block: true }))}</div>`;
}
