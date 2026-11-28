// The paper backup screen: the current session on one printable sheet. Always shown as black on white paper (also on
// screen, as a preview); the Print button calls window.print() and app.css has the @media print rules.
import { A, esc, coverBack, hdrBtn, backName, emptyCard } from './common.js';
import { nextIsStale } from './today.js';
import { printSource, printModel } from '../logic/print.js';
import { fullDate } from '../logic/dates.js';

const EZ = () => window.EZ;

function rowHtml(r) {
  const tgt = `<span class="pp-t">${esc(r.text)}</span>` + (r.amrap ? `<span class="pp-beat">beat ${esc(r.beat)}${r.amrapText && r.amrapText !== 'AMRAP' ? ' · ' + esc(r.amrapText) : ''}</span>` : '') + (r.hint ? `<span class="pp-beat">${esc(r.hint)}</span>` : '');
  return `<tr class="${r.partner ? 'is-partner' : ''}"><td class="pp-c"><i class="pp-box"></i></td><td>${esc(r.label)}</td><td class="pp-tg">${tgt}</td>` +
    `<td>${esc(r.plates)}</td><td class="pp-r">${esc(r.rest)}</td><td class="pp-w"></td></tr>`;
}

function liftHtml(l) {
  const groups = l.groups.map((g) => (g.name ? `<tr class="pp-g"><th colspan="6">${esc(g.name)}</th></tr>` : '') + g.rows.map(rowHtml).join('')).join('');
  return `<section class="pp-lift"><h2>${esc(l.name)}</h2>${l.note ? `<p class="pp-note">${esc(l.note)}</p>` : ''}` +
    `<table><thead><tr><th class="pp-c">Done</th><th>Set</th><th>Weight × reps</th><th>Per side</th><th class="pp-r">Rest</th><th class="pp-w">Actual</th></tr></thead><tbody>${groups}</tbody></table></section>`;
}

export function renderPrint(app, cover, now) {
  const stale = !(app.w && !app.w.ended) && nextIsStale(app.cache, app.lastStartedSeq);
  const src = printSource({ w: app.w, cache: app.cache, stale });
  // cover: Back is the band button and nobody prints from the closed phone, so the heading is the whole header and the sheet stops above the band
  const head = cover ? '<div class="row no-print"><h1 class="title" style="margin:0;flex:1">Paper copy</h1></div>'
    : `<div class="row no-print" style="gap:8px">${hdrBtn('popScreen', backName(app), 'back', false)}<h1 class="title" style="margin:0;flex:1">Paper copy</h1>` +
    (src ? A('printNow', EZ().Button({ label: 'Print', variant: 'primary' })) : '') + '</div>';
  let sheet;
  if (!src) {
    sheet = app.cache ? emptyCard('print', 'Not ready to print', 'The next session loads after your last sets sync, then it can be printed.')
      : emptyCard('print', 'Nothing to print yet', 'Open ezgym once with a connection to load the session.');
  } else {
    const m = printModel(src, (app.cache && app.cache.settings) || {});
    const when = fullDate(now);
    sheet = `<article class="pp-sheet" data-print-sheet><header class="pp-head"><h1>${esc(m.title)}</h1><p>${esc(m.sub)} · session #${m.seq + 1}${m.live ? ' · in progress' : ''} · printed ${esc(when)}</p>` +
      `<p class="pp-key">Weights are per bar or per hand. Plates are per side. + means as many reps as you can; beat N is the number to beat. Tick each set as you lift it.</p></header>` +
      m.lifts.map(liftHtml).join('') + '</article>';
  }
  return `<div class="screen${cover ? ' has-band' : ''}${app.bannerOn ? ' has-banner' : ''}" data-print-screen><div class="stack">${head}${sheet}</div></div>${cover ? coverBack(app) : ''}`;
}
