import { A, esc, fmtW } from './common.js';
import { summary } from '../logic/session.js';
import { liftResults, skippedSets, resultLine, proposalsLine } from '../logic/results.js';
import { reviewRows } from '../logic/proposals.js';

const EZ = () => window.EZ;

export function renderComplete(app, cover, now) {
  const w = app.w, sm = summary(w, now), pending = app.syncView.pending;
  const res = liftResults(w, app.history || []);
  const cards = res.map((r) => {
    const col = r.state === 'beat' ? 'var(--green)' : r.state === 'missed' ? 'var(--red)' : 'var(--ink-2)';
    return `<article class="cp-res" data-lift="${esc(r.lift)}" data-state="${r.state}"><span class="cp-head"><span class="label">${esc(r.name)}</span>${r.pr ? EZ().Chip({ label: 'PR', tone: 'amrap', icon: 'star' }) : ''}</span>` +
      `<span class="ez-num ${cover || res.length > 1 ? 'num-md' : 'num-lg'}" style="white-space:nowrap;color:${r.state === 'skipped' ? 'var(--ink-3)' : r.amrap ? 'var(--amrap)' : 'var(--ink)'}">${r.state === 'skipped' ? '—' : fmtW(r.weight) + ' × ' + r.reps}</span>` +
      `<span class="meta cp-line" style="color:${col}">${esc(resultLine(r))}</span>` +
      (r.e1rm ? `<span class="meta muted">e1RM <b class="ez-num" style="color:var(--ink)">${r.e1rm}</b>${r.best ? ' · best ' + r.best : ''}</span>` : '') + '</article>';
  }).join('');
  const skAll = skippedSets(w);
  const sk = cover ? '' : skAll.map((s) => {
    const shown = s.labels.length > 3 ? s.labels.slice(0, 3).join(', ') + ` +${s.labels.length - 3} more` : s.labels.join(', ');
    return `<div class="cp-row" data-skip="${esc(s.name)}"><span class="cp-main"><span class="label">${esc(s.name)}</span><span class="meta muted2">${esc(shown)}</span></span><span class="ez-num num-sm muted">${s.labels.length} ${s.labels.length === 1 ? 'set' : 'sets'}</span></div>`;
  }).join('');
  const skLine = cover && skAll.length ? `<section class="cp-sec"><span class="caps muted">Skipped sets</span><span class="meta muted2" data-skip-line>${esc(skAll.reduce((n, s) => n + s.labels.length, 0))} skipped: ${esc(skAll.map((s) => `${s.name} ${s.labels.length} ${s.labels.length === 1 ? 'set' : 'sets'}`).join(', '))}</span></section>` : '';
  // once synced the server's proposals are listed here (title, old -> new, reason); before that only the line says "after sync"
  const listed = pending > 0 ? [] : reviewRows({ proposals: (app.cache && app.cache.pending_proposals) || [], suggestions: (app.cache && app.cache.pending_suggestions) || [], decided: app.decided || {} });
  const propList = listed.length ? `<section class="cp-sec" data-proposal-list><span class="caps muted">Proposals</span>` + listed.map((r) =>
    `<div class="cp-row" data-proposal="${esc(r.id)}"><span class="cp-main"><span class="label">${esc(r.title)}</span>${cover || !r.detail ? '' : `<span class="meta muted2">${esc(r.detail)}</span>`}</span><span class="ez-num num-sm" style="white-space:nowrap"><span class="muted">${esc(r.was)}</span> → ${esc(r.now)}</span></div>`).join('') + '</section>' : '';
  const props = proposalsLine({ pending, serverProposals: listed.length });
  const sync = pending > 0 ? `${pending} not synced yet. It sends itself when a connection is back.` : 'All synced';
  const head = `<div><h1 class="${cover ? 'heading' : 'title'}" style="margin:0">Workout complete</h1><span class="meta muted2">${sm.done} working sets logged · ${sm.skipped} skipped · <b class="ez-num cp-min">${sm.minutes} min</b>${w.endedEarly ? ' · ended early' : ''}</span></div>`;
  const note = cover ? '' : `<label class="caps muted" for="note">Note · optional</label><textarea id="note" rows="3" placeholder="How did it go?" class="cp-note">${esc(app.note || '')}</textarea>`;
  const scroll = cover ? 'left:12px;right:12px;top:8px;height:316px' : 'left:16px;right:16px;top:24px;bottom:104px';
  const inner = head + `<div class="cp-grid${res.length === 1 ? ' one' : ''}">${cards}</div>` +
    propList + `<section class="cp-sec"><div class="cp-row" data-sync-line><span class="${pending > 0 ? 'body muted2' : 'label'}">${esc(sync)}</span></div><span class="label" data-proposals>${esc(props)}</span></section>` +
    (sk ? `<section class="cp-sec"><span class="caps muted">Skipped sets</span>${sk}</section>` : skLine) + note;
  return `<div class="abs cp-scroll" style="${scroll}">${inner}</div>` +
    `<div class="abs ${cover ? 'cvbtn' : ''}" style="${cover ? 'left:12px;right:12px;top:330px' : 'left:16px;right:16px;bottom:24px'}">${A('finishDone', EZ().Button({ label: 'Done', icon: 'check', variant: 'primary', size: cover ? null : 'lg', block: true }))}</div>`;
}
