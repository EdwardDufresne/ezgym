// The ring screen: one lift's sets as a ring, the numbers, the target loading, six fixed action slots (cover: three and a contextual fourth),
// one chalk button. Ported from the approved prototype (prototypes/workout), driven by logic/session.js.
import { A, esc, fmtW, syncPill } from './common.js';
import { ringFor, platesFor, isWarm, nextAfter } from '../logic/session.js';
import { powerBlockWords } from '../logic/plates.js';
import { restView, mmss } from '../logic/rest.js';

const EZ = () => window.EZ;
const weightText = (step, weight) => (step.equipment === 'bodyweight' ? 'BW' : weight == null ? '—' : fmtW(weight));
/** "50/hand" for a PowerBlock weight in a tight line (the bare number reads like a barbell load). */
const handText = (step, weight) => weightText(step, weight) + (step.equipment === 'powerblock' && weight != null ? '/hand' : '');
const unitOf = (step) => (step.equipment === 'powerblock' ? 'lb / hand' : 'lb');

function centre(w, card, step, cover, now) {
  const d = card.draft, rv = restView(w.rest, now);
  if (card.done) return `<span class="caps muted">All sets logged</span><span class="label">Tap a dot to correct a set</span>`;
  const amrapLbl = step.amrap ? (step.amrapText || 'AMRAP') : '';
  if (rv && !card.editing) {
    const from = w.rest && w.rest.card && w.rest.card !== card.key ? `<span class="caps next-lift">${esc(card.name)}</span>` : '';   // the rest began on another lift: say which one this is (own line, cut with … so a long name never spills out of the ring)
    const nextLine = `<span class="caps muted next-cap">Next · ${esc(step.label)}</span>${from}<span class="ez-num num-md" data-next-set>${handText(step, d.weight)} × ${d.reps}${step.amrap && d.reps === step.reps ? '+' : ''}</span>`;
    return EZ().TimerDisplay({ elapsed: mmss(rv.elapsed), target: mmss(rv.target), over: mmss(Math.max(0, rv.elapsed - rv.target)), state: rv.paused ? 'paused' : rv.over ? 'over' : 'resting' }) +
      // cover: the AMRAP label takes the "+ change" line inside the button, so it stays within the ring's inner box (a line under the box ran into the bottom dots and the star)
      (cover ? `<span class="wt-btn is-next" data-a="toggleWeight" role="button" aria-label="Change the next set's weight or reps" data-weight>${nextLine}` +
        (amrapLbl ? `<span class="wt-hint caps amrap-lbl" data-amrap-label>${esc(amrapLbl)}</span>` : `<span class="wt-hint caps">${EZ().icon('plus', 14)} change</span>`) + '</span>'
        : nextLine + (amrapLbl ? `<span class="caps amrap-lbl" data-amrap-label>${esc(amrapLbl)}</span>` : ''));
  }
  const lbl = ((card.editing ? 'Editing ' : cover && !step.accessory ? step.name + ' · ' : '') + (step.amrap && !cover ? `${step.label} · ${amrapLbl}` : step.label)).toUpperCase();   // cover: the AMRAP label sits in the weight button (below), a long caption wrapped over the ring's dots
  const missed = step.amrap && d.reps < step.reps;
  const reps = step.amrap ? (d.reps === step.reps ? d.reps + '+' : d.reps) : step.repsMax ? `${d.reps}<span style="font-size:.5em;color:var(--ink-3)"> /${step.reps}–${step.repsMax}</span>` : d.reps;
  const rc = missed ? 'var(--red)' : step.amrap ? 'var(--amrap)' : 'var(--ink)';
  const rt = card.editing && rv ? `<span class="meta rest-tick muted">Rest <b class="ez-num" style="color:var(--ink-2)">${mmss(rv.elapsed)}</b>${rv.paused ? ' · paused' : ''}</span>` : '';
  return `<span class="caps" style="color:${card.editing ? 'var(--ink)' : step.amrap ? 'var(--amrap)' : 'var(--ink-3)'}">${esc(lbl)}</span>` +
    (cover ? `<span class="wt-btn" data-a="toggleWeight" role="button" aria-label="Change the weight" data-weight><span class="ez-num num-xl">${weightText(step, d.weight)}</span>${step.amrap ? `<span class="wt-hint caps amrap-lbl" data-amrap-label>${esc(amrapLbl)}</span>` : '<span class="wt-hint caps">lb ±</span>'}</span>` : `<span class="ez-num num-hero" data-weight>${weightText(step, d.weight)}</span>`) +
    `<span style="display:flex;align-items:baseline;gap:6px"><span class="meta muted">${step.equipment === 'bodyweight' ? '' : unitOf(step) + ' '}×</span><span class="ez-num ${cover ? 'num-md' : 'num-lg'}" style="color:${rc}">${reps}</span></span>` +
    (step.amrap ? `<span class="amrap-tgt" style="color:${missed ? 'var(--red)' : 'var(--amrap)'}"><span class="meta">${missed ? 'missed · min' : 'beat'}</span><span class="ez-num num-md" data-amrap-target>${step.reps}</span></span>` : '') + rt;
}

function repsStepper(step, d, size) {
  const range = step.repsMax ? `${step.reps}–${step.repsMax}` : '';
  // cover: one short line ("10–12" or "reps"); open: "reps each arm · 10–12" for one-arm work. The AMRAP target ("beat 5") lives in the ring centre, so the pill reads "5+".
  const unit = size === 'cover' ? range || 'reps' : step.perSide ? `reps each arm${range ? ' · ' + range : ''}` : range ? `reps · ${range}` : 'reps';
  return A('reps', EZ().Stepper({ kind: step.amrap ? 'amrap' : 'reps', size, value: d.reps, min: step.reps, target: null, unit, step: 1, label: 'Reps' }), ' data-field="reps"');
}
function weightStepper(step, d) {
  return A('weight', EZ().Stepper({ kind: 'weight', size: 'compact', value: weightText(step, d.weight), unit: unitOf(step), step: step.stepW, label: 'Weight' }), ' data-field="weight"');
}

/** The heaviest per-side load of this card's sets of the same equipment, so the plate scale stays put between sets. */
function fitPlates(card, step) {
  const sum = (l) => l.reduce((a, b) => a + b, 0);
  let best = [];
  for (const s of card.steps) if (!s.accessory && s.equipment === step.equipment && sum(s.plates) > sum(best)) best = s.plates;
  return best;
}

/** What is on the bar / the pin for the set on screen: the TARGET loading only, no remove/add steps. */
function platePanel(w, card, step, cover) {
  const d = card.draft;
  if (card.done) return '';
  const eq = step.equipment;
  if (eq === 'bodyweight') return `<span class="caps muted">Bodyweight</span><span class="label pn-name">${esc(step.name)}</span>`;
  if (eq === 'powerblock') {
    if (d.weight == null || !EZ().PowerBlock) return `<span class="caps muted">PowerBlock</span><span class="label pn-name">${esc(step.name)}</span>${step.perSide ? '<span class="meta muted">one side at a time</span>' : ''}`;
    return (cover ? '' : '<span class="caps muted">PowerBlock · per hand</span>') + `<div class="pb-zone" style="--ez-pb-scale:${cover ? .7 : 1}">${EZ().PowerBlock({ weight: d.weight, caption: !cover })}</div>` + (cover ? `<span class="meta muted2">${esc(powerBlockWords(d.weight))}</span>` : '');
  }
  const plates = platesFor(w, step, d.weight);
  const cap = eq === 'pulley' ? 'Pulley · per side' : 'On the bar · per side';
  const empty = eq === 'pulley' ? 'No plates' : 'Empty bar';
  if (cover) return `<span class="caps muted">${eq === 'pulley' ? 'Pulley · per side' : 'Per side'}</span><span class="cv-plates${plates.length > 6 || plates.length === 4 ? ' is-dense' : ''}">${EZ().PlateList({ plates, empty })}</span>`;   // 3 columns of 48 x 32 pills; 4 or 7+ plates use 4 narrower columns, so no pill sits alone on a second row
  return `<div style="display:flex;flex-direction:column;gap:2px;width:100%"><span class="caps muted">${cap}</span>` +
    EZ().HalfBar({ plates, fitTo: fitPlates(card, step), variant: eq === 'pulley' ? 'pulley' : 'bar', width: 379, height: 100, caption: false, labels: false }) +
    `<span class="rg-plates" data-plate-pills>${EZ().PlateList({ plates, size: 'lg', empty })}</span></div>`;
}

/** Six fixed slots, always in the same place; dimmed when they do not apply, never moved. */
function actions(w, card, step, cover) {
  const sz = cover ? 'cover' : null, ed = card.editing, paused = w.rest && w.rest.pausedAt, done = card.done;
  const IB = (name, icon, label, on, extra = {}) => A(name, EZ().IconButton({ icon, label, size: sz, ...extra }), on ? '' : ' class="dis"');
  const warmLeft = !ed && !done && card.steps.some((s) => isWarm(s) && !s.aux && !card.log[s.id]);
  return [
    paused ? IB('resume', 'play', 'Resume', true, { active: true }) : IB('pause', 'pause', 'Pause', !!w.rest),
    IB('skip', 'skip', 'Skip', !done && !ed && !step.aux),
    IB('skipWarmups', 'skip-all', 'Skip warm-ups', warmLeft),
    IB('addSet', 'plus', '+ Set', !ed),
    IB('deleteAux', 'close', 'Delete set', !done && !!step.aux, { tone: 'red' }),
    IB('openSwap', 'swap', 'Swap', !done && !!step.accessory),
  ];
}

/** Cover: Pause, Skip and + Set stay put; the fourth slot is Delete set on an AUX set, Skip warm-ups while warm-ups are left, Swap on an
 *  accessory, and is simply absent otherwise (the three dimmed buttons it replaces only took room from the plates). */
function coverActions(w, card, step) {
  const all = actions(w, card, step, true);   // [pause, skip, skipWarmups, addSet, deleteAux, swap]
  const warmLeft = !all[2].includes('class="dis"');           // false while correcting a set, and once the lift is done
  const ctx = card.done ? '' : step.aux ? all[4] : warmLeft ? all[2] : step.accessory ? all[5] : '';   // Delete set and Swap work while correcting too
  return [all[0], all[1], all[3], ctx];
}

export function renderRing(app, cover, now) {
  const w = app.w, card = w.cards[w.focus], step = card.steps[card.cur];
  const ring = ringFor(w, card);
  const rg = EZ().SetRing({ sets: ring, id: 'w', label: card.name });
  const pos = card.cur + 1;
  const sub = card.done ? 'All sets logged' : card.editing ? 'Correcting a logged set' : w.rest ? `Resting · next ${step.label}` : step.label;
  const edit = (card.editing || app.adjustWeight) && !card.done;
  const bw = step.equipment === 'bodyweight';
  let h = `<div class="abs" data-swipe="ring" style="inset:0"><div class="abs" data-swipe-track data-x="0" style="inset:0">`;
  if (!cover) {
    h += `<header class="wk-head">${A('cards', EZ().Button({ label: 'Cards', icon: 'back', variant: 'secondary' }))}` +
      `<div class="mid"><span class="heading">${esc(card.name)}</span><span class="meta muted">${esc(sub)}</span></div>` +
      (card.editing ? A('cancelEdit', EZ().Button({ label: 'Cancel', icon: 'close', variant: 'secondary' })) : `<span class="ez-num num-sm muted2">${pos} / ${card.steps.length}</span>`) + '</header>';
    h += `<div class="abs" style="left:16px;top:76px;width:379px;height:379px">${rg}${syncPill(app.syncView)}<div class="abs" style="inset:21%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center">${centre(w, card, step, false, now)}</div></div>`;
    h += `<div class="abs" style="left:16px;right:16px;top:467px;display:flex;flex-direction:column;gap:8px">${card.done ? '' : (bw ? '' : weightStepper(step, card.draft)) + repsStepper(step, card.draft, 'compact')}</div>`;
    h += `<div class="abs" style="left:16px;right:16px;top:${bw ? 540 : 600}px;bottom:174px;display:flex;align-items:center;min-height:0;overflow:hidden">${platePanel(w, card, step, false)}</div>`;
    h += `<div class="abs acts" style="left:8px;right:8px;bottom:100px;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;align-items:start">${actions(w, card, step, false).join('')}</div>`;
    h += `<div class="abs" style="left:16px;right:16px;bottom:24px;display:flex;gap:12px">` +
      '<span class="slot-empty" aria-hidden="true"></span>' +   // the old Back slot, kept empty so Complete set does not move (a later round decides what lives here)
      (card.done ? A('cards', EZ().Button({ label: 'Back to cards', icon: 'check', variant: 'primary', size: 'lg', block: true }), ' style="flex:1;display:flex"')
        : A('complete', EZ().Button({ label: card.editing ? 'Save set' : 'Complete set', icon: 'check', variant: 'primary', size: 'lg', block: true }), ' style="flex:1;display:flex"')) + '</div>';
  } else {
    h += `<div class="abs" style="left:6px;top:6px;width:300px;height:300px">${rg}${syncPill(app.syncView)}<div class="abs" style="inset:22%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-align:center">${centre(w, card, step, true, now)}</div></div>`;
    h += `<div class="abs acts" style="left:312px;right:6px;top:6px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));row-gap:4px;column-gap:6px">${coverActions(w, card, step).join('')}</div>`;
    if (card.done) h += '';
    else if (edit) {
      h += `<div class="abs edit2" style="left:8px;right:8px;top:318px;display:grid;grid-template-columns:repeat(${bw ? 1 : 2},minmax(0,1fr));gap:8px">${bw ? '' : weightStepper(step, card.draft)}${repsStepper(step, card.draft, 'compact')}</div>`;
    } else {
      h += `<div class="abs" style="left:12px;width:216px;top:318px">${repsStepper(step, card.draft, 'cover')}</div>`;
      h += `<div class="abs acts" style="left:236px;width:72px;top:312px">${A('cards', EZ().IconButton({ icon: 'back', label: 'Cards', size: 'cover' }))}</div>`;
      h += `<div class="abs" style="left:316px;right:8px;top:200px;display:flex;flex-direction:column;gap:4px;overflow:hidden;height:106px">${platePanel(w, card, step, true)}</div>`;
      const nx = nextAfter(card);
      if (nx) h += `<div class="abs cv-next" style="left:316px;right:8px;top:312px;height:92px" data-then-set><span class="caps muted">${w.rest ? 'Then' : 'Next'} · ${esc(nx.label)}</span><span class="ez-num num-md">${handText(nx.step, nx.weight)} × ${nx.reps}${nx.amrap ? '+' : ''}</span></div>`;
    }
    h += `<div class="abs band${app.dialog || app.pick ? ' dis' : ''}" style="left:12px;top:421px;width:194px;height:132px;display:flex;gap:8px">` +
      (card.done ? A('cards', EZ().Button({ label: 'Cards', icon: 'check', variant: 'primary', size: 'cover' }), ' style="flex:1"')
        : A('complete', EZ().Button({ label: card.editing ? 'Save' : 'Done', icon: 'check', variant: 'primary', size: 'cover' }), ' style="flex:1"') +
          (card.editing ? A('cancelEdit', EZ().Button({ label: 'Cancel', icon: 'close', variant: 'secondary', size: 'cover' }), ' style="width:72px"')
            : '<span class="slot-empty" aria-hidden="true" style="width:72px"></span>')) + '</div>';   // the old Back slot, kept empty (a later round decides what lives here)
  }
  return h + '</div></div>';
}

/** Which dot did a tap land on? Returns the step index in the card or -1. */
export function stepIndexFromRing(target, x, y) {
  const ringEl = target.closest('.ez-ring');
  if (!ringEl) return -1;
  const g = target.closest('.ez-ring-set');
  if (g) return +g.getAttribute('data-i');
  let best = null, bd = 1e9;
  ringEl.querySelectorAll('.ez-ring-set').forEach((el) => { const r = el.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y); if (d < bd) { bd = d; best = el; } });
  return best && bd < 44 ? +best.getAttribute('data-i') : -1;
}
