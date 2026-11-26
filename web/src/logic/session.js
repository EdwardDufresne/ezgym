// The workout around the sets. Pure: every function takes state and returns new state plus the
// event drafts the action produced. No DOM, no clock (`now` passed in), no ids (the store stamps them).
//
// The workout state `w` is plain JSON so it can be saved to IndexedDB on every action and restored
// after the tab is killed:
//   { v, sessionId, programId, seq, sessionKey, title, startedAt, rx, log, cur, draft, editing,
//     rest, view, ended, endedAt, endedEarly }
//   rx   = the prescription payload (next_session) frozen at Start: the workout never changes under you
//   log  = { slot: { status: 'done'|'missed'|'skipped', weight, reps } }
import { newRest, pauseRest, resumeRest } from './rest.js';

export const STATE_VERSION = 1;
const WARM = new Set(['bar', 'warmup']);
const EQUIP_FALLBACK = '';

const stepsCache = new WeakMap();

function expandPlates(perSide) {
  const out = [];
  for (const p of (perSide || []).slice().sort((a, b) => b.plate - a.plate)) for (let i = 0; i < p.count; i++) out.push(p.plate);
  return out;
}

function liftStep(lift, set, partnerName) {
  const kind = set.kind;
  const amrap = !!(set.amrap || (set.label && set.label.kind === 'amrap'));   // week-1 calibration sets are AMRAP @ 2 RIR with amrap=false
  const ringKind = kind === 'supplemental' ? 'fsl' : kind === 'work' && amrap ? 'amrap' : kind;
  return {
    slot: set.slot, lift: lift.lift, liftName: lift.name, kind, ringKind,
    group: kind === 'bar' || kind === 'warmup' ? 'WARM-UP' : kind === 'work' ? 'WORK' : (partnerName ? 'FSL · ' + partnerName.toUpperCase() : 'FSL'),
    label: kind === 'bar' ? 'Empty bar' : kind === 'warmup' ? `Warm-up ${set.n}` : kind === 'work' ? `Set ${set.n}` : `FSL ${set.n}`,
    weight: set.weight, reps: set.reps, repsMax: set.reps_max || null, amrap,
    amrapText: set.label && set.label.text ? set.label.text : (amrap ? 'AMRAP' : ''),
    amrapLong: set.label && set.label.long_text ? set.label.long_text : '',
    calibration: !!set.calibration, main: !!set.main,
    plates: expandPlates(set.plates && set.plates.per_side),
    removed: expandPlates(set.plates && set.plates.removed), added: expandPlates(set.plates && set.plates.added),
    flags: (set.plates && set.plates.flags) || [],
    stepW: lift.step || 5, accessory: false, equipment: 'barbell', partnerOf: null,
  };
}

function accStep(acc, i, liftKind) {
  const slot = acc.slots[i];
  return {
    slot, lift: acc.key, liftName: acc.name, kind: 'accessory', ringKind: liftKind ? 'partner' : 'work',
    group: liftKind ? 'FSL · ' + acc.name.toUpperCase() : acc.name.toUpperCase(),
    label: `${acc.name} ${i + 1}`, weight: null, reps: acc.reps, repsMax: acc.reps_max || null, amrap: false,
    amrapText: '', amrapLong: '', calibration: false, main: false, plates: [], removed: [], added: [], flags: [],
    stepW: 2.5, accessory: true, equipment: acc.equipment || EQUIP_FALLBACK, perSide: !!acc.per_side, partnerOf: liftKind || null,
  };
}

/** The ordered list of everything to do: each lift's sets, its supplemental sets alternating with the paired accessory, then loose accessories. */
export function buildSteps(rx) {
  if (stepsCache.has(rx)) return stepsCache.get(rx);
  const steps = [];
  const used = new Set();
  for (const lift of rx.lifts || []) {
    const partners = (rx.accessories || []).filter((a) => a.pairs_with && a.pairs_with.lift === lift.lift);
    partners.forEach((a) => used.add(a.key));
    const supp = [];
    for (const set of lift.sets) {
      if (set.kind === 'supplemental') supp.push(set);
      else steps.push(liftStep(lift, set));
    }
    const longest = Math.max(supp.length, ...partners.map((a) => a.slots.length), 0);
    for (let k = 0; k < longest; k++) {
      if (supp[k]) steps.push(liftStep(lift, supp[k], partners[0] && partners[0].name));
      for (const a of partners) if (a.slots[k]) steps.push(accStep(a, k, supp[k] ? 'supplemental' : null));
    }
  }
  for (const a of rx.accessories || []) {
    if (used.has(a.key)) continue;
    a.slots.forEach((_, i) => steps.push(accStep(a, i, null)));
  }
  steps.forEach((s, i) => { s.i = i; });
  stepsCache.set(rx, steps);
  return steps;
}

export const stepsOf = (w) => buildSteps(w.rx);
export const isWarm = (s) => WARM.has(s.kind);
export const isActive = (w) => !!w && !w.ended;

/** Greedy plate stack per side for a weight typed in with the stepper (heaviest first, pairs from the inventory). Prescribed sets use the server's plan. */
export function solvePlates(weight, inventory, bar = 45) {
  let left = (weight - bar) / 2;
  const out = [];
  for (const { plate, count } of (inventory || []).slice().sort((a, b) => b.plate - a.plate)) {
    let pairs = Math.floor(count / 2);
    while (pairs > 0 && left >= plate - 1e-9) { out.push(plate); left -= plate; pairs--; }
  }
  return { plates: out, exact: Math.abs(left) < 1e-9 };
}

export function platesFor(w, step, weight) {
  if (step.accessory || weight == null) return [];
  if (weight === step.weight) return step.plates;
  return solvePlates(weight, w.rx.plates && w.rx.plates.inventory, (w.rx.plates && w.rx.plates.bar) || 45).plates;
}

function ev(w, type, payload) {
  return { type, session_id: w.sessionId, program_id: w.programId, payload };
}

function restKind(step) {
  if (step.kind === 'bar') return 'bar';
  if (step.kind === 'warmup') return 'warmup';
  if (step.kind === 'work') return step.amrap ? 'amrap' : 'work';
  if (step.kind === 'supplemental') return 'supplemental';
  return 'accessory';
}

function targetFor(w, step, settings) {
  const t = (settings || w.rx.settings || {}).rest_targets || {};
  return t[restKind(step)] || 90;
}

export function firstOpen(w) {
  const steps = stepsOf(w);
  for (let i = 0; i < steps.length; i++) if (!w.log[steps[i].slot]) return i;
  return -1;
}

function draftFor(w, i) {
  const s = stepsOf(w)[i], lg = w.log[s.slot];
  if (lg && lg.status !== 'skipped') return { weight: lg.weight, reps: lg.reps };
  if (s.accessory) {
    // carry the last logged weight of this accessory forward; the app never prescribes one
    const steps = stepsOf(w);
    for (let k = i - 1; k >= 0; k--) {
      if (steps[k].lift === s.lift && w.log[steps[k].slot] && w.log[steps[k].slot].status !== 'skipped') return { weight: w.log[steps[k].slot].weight ?? null, reps: s.reps };
    }
    return { weight: null, reps: s.reps };
  }
  return { weight: s.weight, reps: s.reps };
}

function goTo(w, i) {
  if (i < 0) { w.cur = Math.min(w.cur, stepsOf(w).length - 1); w.editing = false; w.draft = draftFor(w, w.cur); w.allDone = true; return w; }
  w.allDone = false; w.cur = i; w.draft = draftFor(w, i); w.editing = !!w.log[stepsOf(w)[i].slot]; return w;
}

export function startWorkout(rx, { sessionId, now }) {
  const w = {
    v: STATE_VERSION, sessionId, programId: rx.program_id, seq: rx.seq, sessionKey: rx.session_key, title: rx.title,
    startedAt: now, rx, log: {}, cur: 0, draft: null, editing: false, allDone: false, rest: null, view: 'workout',
    ended: false, endedAt: null, endedEarly: false,
  };
  goTo(w, 0);
  const events = [{ type: 'session_started', session_id: sessionId, program_id: rx.program_id, payload: { seq: rx.seq, session_key: rx.session_key } }];
  return { w, events };
}

const clone = (o) => JSON.parse(JSON.stringify(o));

/**
 * @returns {{w, events: Array}} new state and the event drafts to append to the outbox in the same commit
 */
export function reduce(state, a, { now, settings } = {}) {
  if (state.ended && a.type !== 'view') return { w: state, events: [] };
  const w = clone(state), steps = stepsOf(w), step = steps[w.cur];
  const events = [];
  switch (a.type) {
    case 'complete': {
      if (w.allDone || !step) return { w: state, events };
      const prev = w.log[step.slot];
      const reps = w.draft.reps, weight = w.draft.weight;
      const miss = step.amrap && reps < step.reps;
      const payload = { slot: step.slot, reps };
      if (weight != null) payload.weight = weight;
      if (prev && prev.status !== 'skipped') events.push(ev(w, 'set_corrected', payload));
      else {
        if (!step.accessory && step.weight != null) payload.prescribed_weight = step.weight;
        events.push(ev(w, 'set_logged', payload));
      }
      w.log[step.slot] = { status: miss ? 'missed' : 'done', weight: weight ?? null, reps };
      if (!w.editing || !prev) {
        const nxt = steps[w.cur + 1];
        const straightIntoPartner = step.kind === 'supplemental' && nxt && nxt.accessory && nxt.partnerOf === 'supplemental';
        w.rest = straightIntoPartner ? null : newRest({ now, target: targetFor(w, step, settings), after: step.label });
      }
      goTo(w, firstOpen(w));
      return { w, events };
    }
    case 'back': {
      if (w.allDone) return { w: goTo(w, steps.length - 1), events };
      if (w.cur === 0) return { w: state, events };
      return { w: goTo(w, w.cur - 1), events };
    }
    case 'open': {
      if (a.i < 0 || a.i >= steps.length || (a.i === w.cur && !w.allDone)) return { w: state, events };
      return { w: goTo(w, a.i), events };
    }
    case 'cancelEdit': return { w: goTo(w, firstOpen(w)), events };
    case 'skip': {
      if (w.allDone || !step) return { w: state, events };
      events.push(ev(w, 'set_skipped', { slot: step.slot }));
      w.log[step.slot] = { status: 'skipped', weight: step.weight, reps: step.reps };
      goTo(w, firstOpen(w));
      return { w, events };
    }
    case 'skipWarmups': {
      let n = 0;
      for (const s of steps) {
        if (isWarm(s) && s.lift === (step && step.lift) && !w.log[s.slot]) {
          events.push(ev(w, 'set_skipped', { slot: s.slot })); w.log[s.slot] = { status: 'skipped', weight: s.weight, reps: s.reps }; n++;
        }
      }
      if (!n) return { w: state, events: [] };
      goTo(w, firstOpen(w));
      return { w, events };
    }
    case 'step': {
      if (w.allDone || !step) return { w: state, events };
      if (a.field === 'reps') w.draft.reps = Math.max(0, Math.min(200, w.draft.reps + a.dir));
      else {
        const stepW = step.stepW;
        const bar = step.accessory ? 0 : ((w.rx.plates && w.rx.plates.bar) || 45);
        const cur = w.draft.weight == null ? 0 : w.draft.weight;
        let next = Math.round((cur + a.dir * stepW) * 100) / 100;
        if (next < bar) next = step.accessory && a.dir < 0 ? null : bar;
        if (next === 0) next = null;
        w.draft.weight = next;
      }
      return { w, events };
    }
    case 'pause': w.rest = pauseRest(w.rest, now); return { w, events };
    case 'resume': w.rest = resumeRest(w.rest, now); return { w, events };
    case 'buzzed': if (w.rest) w.rest.buzzes = a.buzzes; return { w, events };
    case 'view': w.view = a.view; return { w, events };
    case 'end': {
      let skipped = 0;
      for (const s of steps) if (!w.log[s.slot]) { events.push(ev(w, 'set_skipped', { slot: s.slot })); w.log[s.slot] = { status: 'skipped', weight: s.weight, reps: s.reps }; skipped++; }
      const early = skipped > 0;
      events.push(ev(w, 'session_ended', { ended_early: early, minimum: false, ...(a.note ? { note: a.note } : {}) }));
      w.ended = true; w.endedAt = now; w.endedEarly = early; w.rest = null; w.view = 'complete'; w.allDone = true;
      return { w, events };
    }
    default: return { w: state, events };
  }
}

export function summary(w, now) {
  const steps = stepsOf(w);
  let sets = 0, done = 0, skipped = 0;
  const tops = [];
  for (const s of steps) {
    if (isWarm(s)) continue;
    sets++;
    const lg = w.log[s.slot];
    if (lg) { if (lg.status === 'skipped') skipped++; else done++; }
    if (s.main && s.amrap && lg && lg.status !== 'skipped') tops.push({ lift: s.liftName, weight: lg.weight, reps: lg.reps, beat: s.reps, missed: lg.status === 'missed', rir: s.amrapText });
  }
  const end = w.endedAt || now;
  return { sets, done, skipped, minutes: Math.max(1, Math.round((end - w.startedAt) / 60000)), tops };
}

/** Ring dots for one lift's group of steps (the lift and the accessories paired to it). */
export function ringFor(w) {
  const steps = stepsOf(w), cur = steps[w.cur];
  if (!cur) return { indices: [], sets: [] };
  const group = (s) => (s.accessory && s.partnerOf ? partnerLift(steps, s) : s.lift);
  const key = group(cur);
  const indices = steps.filter((s) => group(s) === key).map((s) => s.i);
  const sets = indices.map((i) => {
    const s = steps[i], lg = w.log[s.slot];
    const state = i === w.cur && !w.allDone ? 'current' : lg ? (lg.status === 'skipped' ? 'skipped' : lg.status === 'missed' ? 'missed' : 'done') : 'todo';
    return { kind: s.ringKind, group: s.group, weight: s.weight || 45, state };
  });
  return { indices, sets };
}

function partnerLift(steps, s) {
  // an accessory paired to a lift belongs to that lift's ring: the nearest earlier step of a real lift
  for (let k = s.i - 1; k >= 0; k--) if (!steps[k].accessory) return steps[k].lift;
  return s.lift;
}
