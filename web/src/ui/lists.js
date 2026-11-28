// Program: read-only for now (History lives in history.js). It shows what the server has told us.
import { esc, fmtW } from './common.js';
import { tabBar } from './today.js';

const EZ = () => window.EZ;
const LIFT = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };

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
