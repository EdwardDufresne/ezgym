// The lift cards: a swipeable deck, one card per lift (design A: the mini ring), then the Add accessory card.
import { A, esc, fmtW, syncPill } from './common.js';
import { ringFor, summary, isWarm } from '../logic/session.js';
import { powerBlockWords } from '../logic/plates.js';
import { untrainedSlots } from '../logic/catalog.js';
import { restView, mmss } from '../logic/rest.js';

const EZ = () => window.EZ;
const warm = (x) => x.kind === 'bar' || x.kind === 'warmup';
const isLifted = (x) => x.state === 'done' || x.state === 'missed';   // skipped sets are not progress

/** Top set text and the "last time" line for a card. `last` maps lift key -> { weight, reps } from History. */
export function cardFacts(card, last) {
  if (card.main) {
    const works = card.steps.filter((s) => s.kind === 'work');
    const top = works.find((s) => s.amrap) || works[works.length - 1];
    const lt = last && last[card.key];
    return { top: top ? `${fmtW(top.weight)} × ${top.reps}${top.amrap ? '+' : ''}` : '—', topAmrap: !!(top && top.amrap), topWeight: top ? top.weight : 1, last: lt ? `${fmtW(lt.weight)} × ${lt.reps}` : '—', topStep: top };
  }
  const s = card.steps.find((x) => !x.aux) || card.steps[0], n = card.steps.filter((x) => !x.aux).length;
  return { top: `${n} × ${s.reps}${s.repsMax ? '–' + s.repsMax : ''}`, topAmrap: false, topWeight: 1, last: '—', topStep: null };
}

function cardProps(w, card, last) {
  const started = Object.keys(card.log).length > 0;
  const sets = ringFor(w, card).map((y, i) => (y.state === 'current' && !started ? { ...y, state: 'todo' } : y));
  const f = cardFacts(card, last);
  const p = { name: card.name, sets, ...f, done: card.done };
  if (card.done) {
    const t = f.topStep, lg = t && card.log[t.id];
    if (lg && lg.status !== 'skipped') { p.result = `${fmtW(lg.weight ?? t.weight)} × ${lg.reps}`; p.resultTone = t.amrap ? (lg.reps > t.reps ? 'green' : lg.status === 'missed' ? 'red' : null) : null; }
    else {
      const wk = card.steps.filter((x) => !warm(x) && !x.aux), n = wk.filter((x) => card.log[x.id] && card.log[x.id].status !== 'skipped').length;
      p.result = `${n} of ${wk.length} sets`;
    }
  }
  return p;
}

/** The next set of a card as a line: "First set · Warm-up 1", "205 × 5+", its plates or pin. */
export function nextLine(card) {
  if (card.done) return null;
  const s = card.steps[card.cur], started = Object.keys(card.log).length > 0;
  const w = card.draft && card.draft.weight != null ? card.draft.weight : s.weight;
  const text = (s.equipment === 'bodyweight' ? 'Bodyweight' : w == null ? '—' : fmtW(w) + (s.equipment === 'powerblock' ? ' lb / hand' : '')) + ' × ' + s.reps + (s.amrap ? '+' : '');
  return { label: (started ? 'Next set · ' : 'First set · ') + s.label, text, plates: s.accessory ? null : s.plates, pb: s.equipment === 'powerblock' && w != null ? powerBlockWords(w) : null };
}

function cardHtml(w, card, cover, last) {
  const p = cardProps(w, card, last), cls = 'ez-card' + (p.done ? ' is-done' : '');
  const doneN = p.sets.filter((x) => !warm(x) && isLifted(x)).length, total = p.sets.filter((x) => !warm(x)).length;
  const head = `<header class="ez-card__head"><h3 class="title">${esc(card.name)}</h3>` + (p.done ? `<span class="ez-card__done">${EZ().icon('check', 22)}Done</span>` : `<span class="meta ez-card__count">${doneN} / ${total}</span>`) + '</header>';
  const nl = nextLine(card);
  const nextLab = nl ? nl.label.split(' · ')[0] : '';
  const resClr = p.done && p.resultTone === 'green' ? 'var(--green)' : 'var(--ink)';
  const nextText = nl ? (cover ? nl.text.replace(' lb / hand', ' lb').replace('Bodyweight', 'BW') : nl.text) : '—';
  const big = `<div class="caps muted">${p.done ? 'Today' : nextLab}</div><div class="ez-num ${cover ? 'num-md' : 'num-lg'}" style="color:${resClr};white-space:nowrap">${p.done ? esc(p.result) : esc(nextText)}</div>`;
  const topAm = p.topAmrap ? ' is-amrap' : '';
  if (cover) {
    return `<article class="${cls}">${head}<div style="display:flex;align-items:center;gap:12px;flex:1;min-height:0"><div style="width:172px;flex:none">${EZ().SetRing({ sets: p.sets, id: 'c' + card.key, labels: false })}</div>` +
      `<div style="display:flex;flex-direction:column;gap:10px;min-width:0"><div>${big}</div><div style="display:flex;flex-direction:column;gap:6px"><div><div class="caps muted" style="white-space:nowrap">Top set</div><div class="ez-num num-sm${topAm}" style="white-space:nowrap">${esc(p.top)}</div></div></div></div></div></article>`;
  }
  const facts = `<dl class="ez-card__facts"><div><dt class="caps">Top set</dt><dd class="ez-num num-md${topAm}">${esc(p.top)}</dd></div><div><dt class="caps">${p.done ? 'Today' : 'Last time'}</dt><dd class="ez-num num-md${p.done && p.resultTone ? ' is-' + p.resultTone : ''}">${esc(p.done ? p.result : p.last)}</dd></div></dl>`;
  return `<article class="${cls}">${head}<div class="ring-wrap">${EZ().SetRing({ sets: p.sets, id: 'c' + card.key, labels: false, centre: `<div style="display:flex;flex-direction:column;align-items:center;gap:4px">${big}</div>` })}</div>${facts}</article>`;
}

export function renderCards(app, cover, now) {
  const w = app.w, sm = summary(w, now), n = w.cards.length, W = cover ? 348 : 323, G = cover ? 10 : 12, last = app.lastTop || {};
  const cards = w.cards.map((c, i) => `<div class="dcard" data-i="${i}" style="width:${W}px">${cardHtml(w, c, cover, last)}</div>`).join('') + `<div class="dcard" data-i="${n}" style="width:${W}px">${EZ().LiftCard({ kind: 'add' })}</div>`;
  const left = cover ? 66 : 44, x = left - w.focus * (W + G);
  const dots = `<div style="display:flex;gap:10px;justify-content:center" aria-hidden="true">${w.cards.concat([0]).map((_, i) => `<span style="width:${i === w.focus ? 24 : 8}px;height:8px;border-radius:999px;background:${i === w.focus ? 'var(--ink)' : 'var(--line-strong)'}"></span>`).join('')}</div>`;
  const F = w.focus < n ? w.cards[w.focus] : null, nl = F ? nextLine(F) : null;
  const started = F && Object.keys(F.log).length > 0;
  const primary = !F ? 'Add accessory' : F.done ? 'Open ' + F.name : started ? 'Continue ' + F.name : 'Start ' + F.name;
  const block = w.rx.block ? `${w.rx.block.name}, week ${w.rx.block.wave_number}` : '';
  const rv = restView(w.rest, now);
  const restLine = rv ? `<span class="meta cards-rest ${rv.over ? 'is-over' : ''}" data-cards-rest>Rest <b class="ez-num">${mmss(rv.elapsed)}</b>${rv.paused ? ' · paused' : ''}</span>` : '';
  let h = '';
  if (!cover) {
    h += `<header class="abs" style="left:16px;right:16px;top:16px;display:flex;align-items:center;gap:12px"><div style="flex:1;display:flex;flex-direction:column;gap:2px"><h1 class="title" style="margin:0">${esc(w.title)}</h1>` +
      `<span class="meta muted">${esc(block)} · ${sm.done} of ${sm.sets} sets${sm.skipped ? ` · ${sm.skipped} skipped` : ''}</span>${restLine}</div>${A('openPrint', EZ().Button({ label: 'Print', variant: 'ghost' }))}${A('endAsk', EZ().Button({ label: 'End workout', variant: 'ghost' }))}</header>`;
    h += syncPill(app.syncView).replace('class="sync-pill', 'class="sync-pill cards-pill');
    h += `<div class="abs deck" data-swipe="deck" style="top:100px;left:0;right:0;height:540px"><div class="track" data-swipe-track data-x="${x}" style="transform:translateX(${x}px)">${cards}</div></div>`;
    h += `<nav class="abs" style="left:16px;right:16px;top:656px;display:flex;align-items:center;justify-content:space-between">${A('prev', EZ().Button({ label: '', icon: 'back', variant: 'secondary' }), w.focus === 0 ? ' class="dis"' : '')}${dots}${A('next', EZ().Button({ label: '', icon: 'next', variant: 'secondary' }), w.focus === n ? ' class="dis"' : '')}</nav>`;
    if (nl) h += `<section class="abs nextbox" style="left:16px;right:16px;top:732px"><span class="caps muted">${esc(nl.label)}</span><span style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><span class="ez-num num-md">${esc(nl.text)}</span>${nl.plates && nl.plates.length ? EZ().PlateList({ plates: nl.plates }) : nl.pb ? `<span class="meta muted2">${esc(nl.pb)}</span>` : ''}</span></section>`;
    else if (F) h += `<section class="abs" style="left:16px;right:16px;top:732px"><span class="label" style="color:var(--green)">${esc(F.name)} is done.</span></section>`;
    else h += `<section class="abs" style="left:16px;right:16px;top:732px;display:flex;flex-direction:column;gap:4px"><span class="caps muted">Not trained today</span><span class="label">${esc(untrainedSlots(w, w.catalog).join(' · ') || 'Every slot')}</span></section>`;
    h += `<div class="abs" style="left:16px;right:16px;bottom:24px">${A('openCard', EZ().Button({ label: primary, icon: F ? 'next' : 'plus', variant: 'primary', size: 'lg', block: true }))}</div>`;
  } else {
    h += `<header class="abs" style="left:12px;right:16px;top:8px;display:flex;align-items:center;gap:12px"><div class="endc">${A('endAsk', EZ().Button({ label: 'End workout', variant: 'ghost' }))}</div>` +
      `<div style="flex:1;display:flex;flex-direction:column;align-items:flex-end;gap:6px"><span class="heading">${esc(w.title)} · ${sm.done}/${sm.sets}</span>${dots}</div></header>`;
    h += syncPill(app.syncView).replace('class="sync-pill', 'class="sync-pill cards-pill');
    h += `<div class="abs deck" data-swipe="deck" style="top:88px;left:0;right:0;height:240px"><div class="track" data-swipe-track data-x="${x}" style="transform:translateX(${x}px)">${cards}</div>` +
      `<div class="abs arrow" style="left:2px;top:60px">${A('prev', EZ().Button({ label: '', icon: 'back', variant: 'secondary' }), w.focus === 0 ? ' class="dis"' : '')}</div>` +
      `<div class="abs arrow" style="right:2px;top:60px">${A('next', EZ().Button({ label: '', icon: 'next', variant: 'secondary' }), w.focus === n ? ' class="dis"' : '')}</div></div>`;
    h += `<div class="abs cvbtn" style="left:86px;width:308px;top:334px">${A('openCard', EZ().Button({ label: primary, icon: F ? 'next' : 'plus', variant: 'primary', block: true }))}</div>`;
  }
  return h;
}
