// Program tab (brief 5.3): timeline of blocks with "you are here" -> a block's sessions (past with results, future prescribed
// by the server) -> a lift's TM history with an e1RM chart. Every number comes from the server; see logic/program.js.
import { A, esc, fmtW, coverBack, hdrBtn, backName, emptyCard } from './common.js';
import { tabBar } from './today.js';
import { timelineBlocks, tmRows, groupByWeek, stateText, sessionTitle, topSet, workLine, resultLine, fslLine, shortDate, tmChain,
  chartModel, LIFT_NAME, LIFT_SHORT } from '../logic/program.js';

const EZ = () => window.EZ;
const wrap = (app, cover, inner, tabs) => `<div class="screen${tabs ? ' has-tabs' : ' sub'}${app.bannerOn ? ' has-banner' : ''}"><div class="stack pg">${inner}</div></div>` + (tabs ? tabBar('program', cover) : cover ? coverBack(app) : '');
const note = (text) => `<p class="body muted2" data-pg-note>${esc(text)}</p>`;
const back = (app) => hdrBtn('popScreen', backName(app, 'program'), 'back', false, 'secondary', ' class="pg-back"');
/** The title, with Back above it on the open screen. On the cover Back is the band button (coverBack), so the title takes the top. */
const top = (app, cover, title) => cover ? `<h1 class="title" style="margin:0">${title}</h1>` : `${back(app)}<h1 class="title" style="margin:0">${title}</h1>`;

/* ---------- tab root ---------- */
function timelineHtml(app, cover) {
  const blocks = timelineBlocks(app.cache);
  const chev = EZ().icon('next', 22);
  let i = 0;
  const html = EZ().Timeline({ blocks: blocks.map((b) => ({ name: b.name, detail: b.detail, state: b.state, here: b.here, weeks: b.weekBar })) })
    .replace(/<li class="ez-tl__item/g, () => { const b = blocks[i++]; return `<li data-a="progBlock" data-key="${esc(b.key)}" role="button" tabindex="0" class="ez-tl__item`; })
    .replace(/<\/li>/g, `<span class="ez-tl__chev">${chev}</span></li>`);
  return `<div class="pg-tl${cover ? ' pg-c' : ''}">${html}</div>`;
}

function tmListHtml(app, cover) {
  const rows = tmRows(app.cache).map((r) => EZ().ListRow({ title: r.name, meta: r.meta, trail: `<span class="ez-num num-sm">${fmtW(r.tm)}</span>`, size: cover ? 'cover' : null })
    .replace('<button type="button"', `<button type="button" data-a="progLift" data-lift="${r.lift}"`)).join('');
  return `<div class="ez-group pg-group">${rows}</div>`;
}

export function renderProgram(app, cover) {
  const c = app.cache;
  if (!c) return wrap(app, cover, `<h1 class="title" style="margin:0">Program</h1>${emptyCard('program', 'Program is offline', 'The program loads when there is a connection.')}`, true);
  const sub = `${(c.program && c.program.name) || ''}`;
  if (!cover) {
    return wrap(app, cover, `<div class="pg-head"><h1 class="title" style="margin:0">Program</h1><span class="meta muted2">${esc(sub)} · ${c.completed_sessions || 0} done</span></div>` +
      `<span class="caps muted">Blocks</span>${timelineHtml(app, cover)}<span class="caps muted">Training maxes</span>${tmListHtml(app, cover)}`, true);
  }
  const tms = app.progCv === 'tms';
  const head = `<div class="pg-head row sp"><h1 class="title" style="margin:0">${tms ? 'Training maxes' : 'Program'}</h1>` +
    A('progCv', EZ().Button({ label: tms ? 'Blocks' : 'Maxes', variant: 'secondary', size: 'cover' }), ` data-v="${tms ? 'blocks' : 'tms'}"`) + '</div>';
  return wrap(app, cover, head + (tms ? tmListHtml(app, cover) : timelineHtml(app, cover)), true);
}

/* ---------- block detail ---------- */
function liftBlock(s, l) {
  const rows = [];
  rows.push(`<div class="pg-h"><span class="label">${esc(l.name)}</span><span class="meta muted2">${esc(s.tm_basis === 'used' ? 'TM used' : 'Current TM')} <b class="ez-num">${fmtW(l.tm)}</b></span></div>`);
  if (l.result) {
    const best = l.result.best;
    rows.push(`<span class="caps pg-k">Lifted</span><span class="ez-num pg-v">${esc(resultLine(l))}${best ? `<span class="meta muted2 pg-e"> · e1RM ${Math.round(best.e1rm)}</span>` : ''}</span>`);
    rows.push(`<span class="caps pg-k">Planned</span><span class="ez-num pg-v pg-dim">${esc(workLine(l))}</span>`);
    if (l.fsl) rows.push(`<span class="caps pg-k">FSL</span><span class="ez-num pg-v">${l.result.fsl_done} of ${l.result.fsl_total || l.fsl.sets} done · ${esc(fslLine(l))}</span>`);
  } else {
    rows.push(`<span class="caps pg-k">Work</span><span class="ez-num pg-v">${esc(workLine(l))}</span>`);
    if (l.fsl) rows.push(`<span class="caps pg-k">FSL</span><span class="ez-num pg-v">${esc(fslLine(l))}</span>`);
    const top = l.work[l.work.length - 1];
    if (top && top.plates) rows.push(`<span class="caps pg-k">Plates</span><span class="ez-num pg-v pg-dim">${esc(top.plates)}<span class="meta muted2"> per side, top set</span></span>`);
  }
  return `<div class="pg-lift">${rows.join('')}</div>`;
}

function sessionRow(app, s, cover) {
  const open = app.progOpen === s.seq;
  const tops = s.lifts.map((l) => { const t = topSet(l); return `<span class="ez-num num-sm${t.lifted ? '' : ' pg-dim'}">${esc(t.text)}</span>`; }).join('');
  const when = `${stateText(s)}${s.state === 'done' && s.started_at ? ' · ' + shortDate(s.started_at) : ''}`;
  const meta = cover ? `${s.lifts.map((l) => LIFT_SHORT[l.lift] || l.name).join(' + ')} · ${when}` : when;
  const lead = s.state === 'done' ? `<span style="color:var(--green);display:flex">${EZ().icon('check', 22)}</span>` : '';
  let row = EZ().ListRow({ title: sessionTitle(s, cover), meta, trail: tops, lead, chevron: false, size: cover ? 'cover' : null })
    .replace('<button type="button" class="', `<button type="button" data-a="progOpen" data-seq="${s.seq}" aria-expanded="${open}" class="${open ? 'pg-open ' : ''}`);
  if (s.state === 'next' || s.state === 'in_progress') row = row.replace('class="', 'class="pg-now ');
  return row + (open ? `<div class="pg-exp">${s.lifts.map((l) => liftBlock(s, l)).join('')}${s.tm_basis === 'current' ? '<span class="meta muted2 pg-basis">A bump after this block is not applied here.</span>' : ''}</div>` : '');
}

export function renderProgramBlock(app, cover) {
  const key = app.progBlockKey, st = (app.prog.blocks || {})[key];
  const meta = (app.cache && app.cache.blocks || []).find((b) => b.key === key);
  const title = (st && st.data && st.data.block.name) || (meta && meta.name) || 'Block';
  let body;
  if (!st || st.status === 'loading') body = note('Loading the block…');
  else if (!st.data) body = emptyCard('program', 'Block is offline', 'This block loads when there is a connection.');
  else {
    const d = st.data, b = d.block;
    const chips = Object.entries(d.current_tms).map(([k, v]) => EZ().Chip({ label: `${LIFT_NAME[k] || k} ${fmtW(v)}` })).join('');
    const weeks = groupByWeek(d.sessions).map((g) => `<span class="caps muted pg-wk">Week ${g.week}</span><div class="ez-group pg-group">${g.sessions.map((s) => sessionRow(app, s, cover)).join('')}</div>`).join('');
    body = `<span class="meta muted2">${esc(b.label)} · ${b.waves} week${b.waves === 1 ? '' : 's'} · ${d.sessions.length} sessions</span>` +
      `<span class="caps muted">${esc(d.current_tm_label)}</span><div class="pg-chips">${chips}</div>${weeks}` +
      (st.stale ? note('Showing the last copy saved on this phone.') : '');
  }
  return wrap(app, cover, `${top(app, cover, esc(title))}${body}`, false);
}

/* ---------- lift: TM history + chart ---------- */
export function chartSvg(d) {
  const m = chartModel(d.points, d.current_tm);
  if (!m) return '';
  const g = m.ticks.map((t) => `<line class="pg-grid" x1="${m.pad.l}" x2="${m.width - m.pad.r}" y1="${t.y.toFixed(1)}" y2="${t.y.toFixed(1)}"/><text class="pg-ax" x="${m.pad.l - 6}" y="${(t.y + 4).toFixed(1)}" text-anchor="end">${fmtW(t.v)}</text>`).join('');
  const xs = m.xTicks.map((t, i, a) => `<text class="pg-ax" x="${t.x.toFixed(1)}" y="${m.height - 6}" text-anchor="${i === 0 && a.length > 1 ? 'start' : a.length > 1 ? 'end' : 'middle'}">${esc(t.label)}</text>`).join('');
  const dots = m.dots.map((p) => `<circle class="pg-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5"/>`).join('');
  // the best session: a green point with its e1RM beside it (the label sits above the point, pulled in from the edges)
  const b = m.best, bx = Math.min(Math.max(b.x, m.pad.l + 14), m.width - m.pad.r - 14), by = Math.max(b.y - 9, 12);
  const bestMark = `<circle class="pg-best" cx="${b.x.toFixed(1)}" cy="${b.y.toFixed(1)}" r="6"/><text class="pg-best-t" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" text-anchor="middle">${esc(b.label)}</text>`;
  const label = `${d.name}: e1RM per session from ${fmtW(m.dots[0].e1rm)} to ${fmtW(m.dots[m.dots.length - 1].e1rm)} lb, training max ${fmtW(m.tmEnd.tm)} lb`;
  return `<figure class="pg-chart" data-chart><svg viewBox="0 0 ${m.width} ${m.height}" role="img" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet">${g}${xs}` +
    `<path class="pg-tm" d="${m.tmPath}"/>${m.dots.length > 1 ? `<path class="pg-e1" d="${m.e1rmPath}"/>` : ''}${dots}${bestMark}</svg>` +
    `<figcaption class="pg-legend meta"><span><i class="pg-key pg-key-e"></i>e1RM, session best (lb)</span><span><i class="pg-key pg-key-b"></i>Best</span><span><i class="pg-key pg-key-t"></i>Training max</span></figcaption></figure>`;
}

export function renderProgramLift(app, cover) {
  const lift = app.progLiftKey, st = (app.prog.lifts || {})[lift];
  const name = LIFT_NAME[lift] || lift;
  let body;
  if (!st || st.status === 'loading') body = note('Loading…');
  else if (!st.data) body = emptyCard('program', 'Lift history is offline', 'The history loads when there is a connection.');
  else {
    const d = st.data, chain = tmChain(d.history, 4);
    const nowCover = `<span class="meta muted2 ez-num">Now <b>${fmtW(d.current_tm)}</b> lb${chain.length > 1 ? ' · ' + chain.map(fmtW).join(' → ') : ''}</span>`;
    const now = cover ? nowCover : `<section class="panel pg-now-tm"><span class="caps muted">Now</span><span class="ez-num num-lg">${fmtW(d.current_tm)}<span class="meta muted2"> lb</span></span>` +
      (chain.length > 1 ? `<span class="meta muted2 ez-num">${chain.map(fmtW).join(' → ')}</span>` : '') + '</section>';
    const chart = d.points.length ? chartSvg(d) : emptyCard('program', 'No chart yet', 'The chart appears after your first finished session.', { compact: true });
    const hist = [...d.history].reverse().map((h, i) => {
      const date = h.set_at ? shortDate(h.set_at) : 'Start';
      const delta = h.delta == null ? '' : `${h.delta > 0 ? '+' : h.delta < 0 ? '−' : '±'}${fmtW(Math.abs(h.delta))}`;
      return `<div class="pg-hrow"><span class="ez-num num-sm pg-hv">${fmtW(h.tm)}${i === 0 ? '<span class="pg-badge">Now</span>' : ''}</span><span class="pg-hm"><span class="label">${esc(h.why)}</span><span class="meta muted2">${esc(date)}${delta ? ' · ' + delta + ' lb' : ''}</span></span></div>`;
    }).join('');
    body = now + `<span class="caps muted">e1RM per session</span>${chart}<span class="caps muted">Training max history</span><div class="pg-hist">${hist}</div>`;
  }
  return wrap(app, cover, `${top(app, cover, esc(name) + (cover ? '' : ' training max'))}${body}`, false);
}
