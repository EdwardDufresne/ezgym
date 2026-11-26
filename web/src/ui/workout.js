// The workout screen: the ring for the lift in front of you, the numbers, the plates, one chalk button.
// Ported from the approved prototype (prototypes/workout), driven by logic/session.js.
import { A, esc, fmtW, syncPill } from './common.js';
import { stepsOf, ringFor, platesFor, isWarm } from '../logic/session.js';
import { restView, mmss } from '../logic/rest.js';

const EZ = () => window.EZ;

function centre(w, step, v, cover, now) {
  const d = w.draft, rv = restView(w.rest, now);
  if (w.allDone) return `<span class="caps muted">All sets logged</span><span class="label">End the workout when you are ready</span>`;
  const amrapLbl = step.amrap ? (step.amrapText || 'AMRAP') : '';
  if (rv && !w.editing) {
    return EZ().TimerDisplay({ elapsed: mmss(rv.elapsed), target: mmss(rv.target), over: mmss(Math.max(0, rv.elapsed - rv.target)), state: rv.paused ? 'paused' : rv.over ? 'over' : 'resting' }) +
      `<span class="caps muted">Next · ${esc(step.label)}</span><span class="ez-num ${cover ? 'num-sm' : 'num-md'}">${weightText(step, d.weight)} × ${d.reps}${step.amrap && d.reps === step.reps ? '+' : ''}</span>` +
      (amrapLbl ? `<span class="caps" style="color:var(--amrap)">${esc(amrapLbl)}</span>` : '');
  }
  const lbl = ((w.editing ? 'Editing ' : cover ? step.liftName + ' · ' : '') + (step.amrap ? `${step.label} · ${amrapLbl}` : step.label)).toUpperCase();
  const missed = step.amrap && d.reps < step.reps;
  const reps = step.amrap ? (d.reps === step.reps ? d.reps + '+' : d.reps) : step.repsMax ? `${d.reps}<span style="font-size:.5em;color:var(--ink-3)"> /${step.reps}–${step.repsMax}</span>` : d.reps;
  const rc = missed ? 'var(--red)' : step.amrap ? 'var(--amrap)' : 'var(--ink)';
  return `<span class="caps" style="color:${w.editing ? 'var(--ink)' : step.amrap ? 'var(--amrap)' : 'var(--ink-3)'}">${esc(lbl)}</span>` +
    `<span class="ez-num ${cover ? 'num-xl' : 'num-hero'}" data-weight>${weightText(step, d.weight)}</span>` +
    `<span style="display:flex;align-items:baseline;gap:6px"><span class="meta muted">${step.accessory && d.weight == null ? '' : 'lb '}×</span><span class="ez-num ${cover ? 'num-md' : 'num-lg'}" style="color:${rc}">${reps}</span></span>` +
    (step.amrap && !cover ? `<span class="caps" style="color:${missed ? 'var(--red)' : 'var(--amrap)'}">${missed ? 'missed' : 'beat ' + step.reps}</span>` : '');
}
const weightText = (step, weight) => (weight == null ? (step.accessory ? '—' : '?') : fmtW(weight));

function repsStepper(step, d, size) {
  return A('reps', EZ().Stepper({ kind: step.amrap ? 'amrap' : 'reps', size, value: d.reps, min: step.reps, target: step.reps, unit: step.repsMax ? `reps · ${step.reps}–${step.repsMax}` : 'reps', step: 1, label: 'Reps' }), ' data-field="reps"');
}
function weightStepper(step, d) {
  return A('weight', EZ().Stepper({ kind: 'weight', size: 'compact', value: weightText(step, d.weight), unit: step.accessory ? (step.equipment === 'powerblock' ? 'lb / hand' : 'lb') : 'lb', step: step.stepW, label: 'Weight' }), ' data-field="weight"');
}

function fitPlates(w, step) {
  const sum = (l) => l.reduce((a, b) => a + b, 0);
  let best = [];
  for (const s of stepsOf(w)) if (!s.accessory && s.lift === step.lift && sum(s.plates) > sum(best)) best = s.plates;
  return best;
}

function platePanel(w, step, cover) {
  const d = w.draft;
  if (w.allDone) return '';
  if (step.accessory) {
    const eq = step.equipment;
    if (eq === 'bodyweight') return `<span class="caps muted">Bodyweight</span><span class="label">${esc(step.liftName)}</span>`;
    if (eq === 'powerblock' && d.weight != null && EZ().PowerBlock) return `<div style="--ez-pb-scale:${cover ? .7 : 1}">${EZ().PowerBlock({ weight: d.weight, caption: !cover })}</div>`;
    return `<span class="caps muted">${esc(eq === 'pulley' ? 'Pulley' : eq === 'powerblock' ? 'PowerBlock' : 'Accessory')}</span><span class="label">${esc(step.liftName)}</span>` +
      (step.perSide ? '<span class="meta muted">per side</span>' : '');
  }
  const plates = platesFor(w, step, d.weight);
  const prescribed = d.weight === step.weight;
  if (cover) return `<span class="caps muted">Per side</span>${EZ().PlateList({ plates, size: 'lg', empty: 'Empty bar' })}`;
  return `<div style="display:flex;flex-direction:column;gap:2px;width:100%"><span class="caps muted">On the bar · per side</span>` +
    EZ().HalfBar({ plates, add: prescribed ? step.added : [], remove: prescribed && !w.editing ? step.removed : [], fitTo: fitPlates(w, step), width: 379, height: 152, caption: false }) + '</div>';
}

function actions(w, step, cover, now) {
  const sz = cover ? 'cover' : null, ed = w.editing, paused = w.rest && w.rest.pausedAt;
  const IB = (name, icon, label, on, extra = {}) => A(name, EZ().IconButton({ icon, label, size: sz, ...extra }), on ? '' : ' class="dis"');
  const warmLeft = !ed && stepsOf(w).some((s) => isWarm(s) && s.lift === step.lift && !w.log[s.slot]);
  const out = [
    paused ? IB('resume', 'play', 'Resume', true, { active: true }) : IB('pause', 'pause', 'Pause', !!w.rest),
    IB('skip', 'skip', 'Skip', !w.allDone),
    IB('skipWarmups', 'skip', 'Skip warm-ups', warmLeft),
  ];
  if (cover) out.push(IB('toggleWeight', 'swap', 'Weight', !w.allDone));
  out.push(IB('endAsk', 'close', 'End', true, { tone: 'red' }));
  return out;
}

export function renderWorkout(app, cover, now) {
  const w = app.w, steps = stepsOf(w), step = steps[w.cur];
  const ring = ringFor(w), lift = step.accessory && step.partnerOf ? ring.sets.length && steps[ring.indices[0]].liftName : step.liftName;
  const rg = EZ().SetRing({ sets: ring.sets, id: 'w', label: lift });
  const pos = ring.indices.indexOf(w.cur) + 1;
  const sub = w.allDone ? 'All sets logged' : w.editing ? 'Correcting a logged set' : w.rest ? `Resting · next ${step.label}` : step.label;
  const top = app.bannerOn ? (cover ? 48 : 40) : 0;
  let h = '<div class="abs" style="inset:0">';
  if (!cover) {
    h += `<header class="wk-head" style="top:${12 + top}px">${A('leaveAsk', EZ().Button({ label: 'Today', icon: 'back', variant: 'secondary' }))}` +
      `<div class="mid"><span class="heading">${esc(lift)}</span><span class="meta muted">${esc(sub)}</span></div>` +
      (w.editing ? A('cancelEdit', EZ().Button({ label: 'Cancel', variant: 'ghost' })) : `<span class="ez-num num-sm muted2">${pos} / ${ring.sets.length}</span>`) + '</header>';
    h += `<div class="abs" style="left:16px;top:${76 + top}px;width:379px;height:379px">${rg}${syncPill(app.syncView)}<div class="abs" style="inset:21%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center">${centre(w, step, null, false, now)}</div></div>`;
    h += `<div class="abs" style="left:16px;right:16px;top:${467 + top}px;display:flex;flex-direction:column;gap:8px">${w.allDone ? '' : weightStepper(step, w.draft) + repsStepper(step, w.draft, 'compact')}</div>`;
    h += `<div class="abs" style="left:16px;right:16px;top:${600 + top}px;bottom:174px;display:flex;align-items:center;min-height:0;overflow:hidden">${platePanel(w, step, false)}</div>`;
    h += `<div class="abs acts" style="left:8px;right:8px;bottom:100px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px;align-items:start">${actions(w, step, false, now).join('')}</div>`;
    h += `<div class="abs" style="left:16px;right:16px;bottom:24px;display:flex;gap:12px">` +
      (w.allDone ? A('endAsk', EZ().Button({ label: 'End workout', icon: 'check', variant: 'primary', size: 'lg', block: true }), ' style="flex:1;display:flex"')
        : A('back', EZ().Button({ label: 'Back', icon: 'back', variant: 'secondary', size: 'lg' }), w.cur === 0 ? ' class="dis"' : '') +
          A('complete', EZ().Button({ label: w.editing ? 'Save set' : 'Complete set', icon: 'check', variant: 'primary', size: 'lg', block: true }), ' style="flex:1;display:flex"')) + '</div>';
  } else {
    h += `<div class="abs" style="left:6px;top:${6 + top}px;width:300px;height:300px">${rg}${syncPill(app.syncView)}<div class="abs" style="inset:22%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-align:center">${centre(w, step, null, true, now)}</div></div>`;
    h += `<div class="abs acts" style="left:312px;right:6px;top:${6 + top}px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));row-gap:4px;column-gap:6px">${actions(w, step, true, now).join('')}</div>`;
    if (w.allDone) {
      h += '';
    } else if (w.editing || app.adjustWeight) {
      h += `<div class="abs edit2" style="left:8px;right:8px;top:${318}px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${weightStepper(step, w.draft)}${repsStepper(step, w.draft, 'compact')}</div>`;
    } else {
      h += `<div class="abs" style="left:12px;width:216px;top:318px">${repsStepper(step, w.draft, 'cover')}</div>`;
      h += `<div class="abs" style="left:236px;right:8px;top:308px;display:flex;flex-direction:column;gap:4px;overflow:hidden;height:96px">${platePanel(w, step, true)}</div>`;
    }
    h += `<div class="abs band${app.dialog ? ' dis' : ''}" style="left:12px;top:421px;width:194px;height:132px;display:flex;gap:8px">` +
      (w.allDone ? A('endAsk', EZ().Button({ label: 'End', icon: 'check', variant: 'primary', size: 'cover' }), ' style="flex:1"')
        : A('complete', EZ().Button({ label: w.editing ? 'Save' : 'Done', icon: 'check', variant: 'primary', size: 'cover' }), ' style="flex:1"') +
          (w.editing ? A('cancelEdit', EZ().Button({ label: 'Cancel', icon: 'close', variant: 'secondary', size: 'cover' }), ' style="width:72px"')
            : A('back', EZ().Button({ label: 'Back', icon: 'back', variant: 'secondary', size: 'cover' }), ' style="width:72px"' + (w.cur === 0 ? ' class="dis"' : '')))) + '</div>';
  }
  return h + '</div>';
}

/** Which dot did a tap land on? Returns the step index or -1. */
export function stepIndexFromRing(w, target, x, y, root) {
  const ringEl = target.closest('.ez-ring');
  if (!ringEl) return -1;
  const g = target.closest('.ez-ring-set');
  const idx = ringFor(w).indices;
  if (g) return idx[+g.getAttribute('data-i')] ?? -1;
  let best = null, bd = 1e9;
  ringEl.querySelectorAll('.ez-ring-set').forEach((el) => { const r = el.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y); if (d < bd) { bd = d; best = el; } });
  return best && bd < 44 ? idx[+best.getAttribute('data-i')] ?? -1 : -1;
}
