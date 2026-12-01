// The workout around the sets. Pure: every function takes state and returns new state plus the event drafts
// the action produced. No DOM, no clock (`now` and `newId` come in through the context), no stamping (the store
// gives events their uuid and their strictly increasing `at`).
//
// The workout state `w` is plain JSON, saved to IndexedDB on every action and restored after the tab is killed:
//   { v, sessionId, programId, seq, sessionKey, title, startedAt, rx, cards, focus, screen, rest, undo,
//     accW, recents, view, ended, endedAt, endedEarly, noteSent, lastCompleteAt }
//   rx    the prescription payload (next_session) frozen at Start: the workout never changes under you
//   cards one per main lift (its warm-ups, work sets and FSL sets alternating with the paired accessory), one per
//         loose accessory, one per accessory added today. Each card is one ring screen:
//         { key, name, accessory, main, steps, log, cur, draft, editing, done }
//   steps the sets in order. A prescribed set has a server `slot`; an AUX set (+ Set) has none and an `auxId`.
//   log   { stepId: { status: 'done'|'missed'|'skipped', weight, reps } }
//   rest  ONE rest timer for the workout (timestamps only); it keeps running while you look at another lift (`card` = the lift it started on)
//   undo  the 8 s strip: AUX delete, swap, and every skip / skip warm-ups { kind, text, until, card, step, steps, inverse }
import { newRest, pauseRest, resumeRest } from './rest.js';
import { stepWeight, solvePlates, BAR } from './plates.js';
import { addKey } from './catalog.js';

export const STATE_VERSION = 2;
const WARM = new Set(['bar', 'warmup']);
const UNDO_MS = 8000;
/** Actions that leave a held accessory_added alone: navigation, the rest clock and edits of an unlogged draft. */
const HOLD_ADD_OK = new Set(['focus', 'next', 'prev', 'ringNav', 'openCard', 'cards', 'view', 'undo', 'pause', 'resume', 'buzzed', 'visibility', 'step', 'open', 'cancelEdit']);
export const DOUBLE_TAP_MS = 400;
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ------------------------------------------------------------------ building the cards from the prescription */

function expandPlates(perSide) {
  const out = [];
  for (const p of (perSide || []).slice().sort((a, b) => b.plate - a.plate)) for (let i = 0; i < p.count; i++) out.push(p.plate);
  return out;
}

/** "Pulley face pull" -> "FACE PULL", "One-arm PowerBlock row" -> "ROW": the short name on the ring's group label. */
export function shortName(name) {
  let n = String(name).replace(/\b(pulley|powerblock|one-arm|barbell|db)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!n) n = String(name);
  return n.toUpperCase();
}

const catalogRow = (catalog, name) => (catalog || []).find((o) => o.name === name) || null;
const equipmentOf = (acc, catalog) => acc.equipment || (catalogRow(catalog, acc.name) || {}).equipment || 'bodyweight';

function liftStep(lift, set) {
  const amrap = !!(set.amrap || set.kind === 'amrap' || (set.label && set.label.kind === 'amrap'));
  const kind = set.kind === 'amrap' ? 'work' : set.kind;   // an AMRAP set is a work set with amrap=true, so labels, Top set and PR ranking see it   // week-1 calibration sets are AMRAP @ 2 RIR with amrap=false
  const ringKind = kind === 'supplemental' ? 'fsl' : kind === 'work' && amrap ? 'amrap' : kind;
  return {
    id: set.slot, slot: set.slot, aux: false, auxId: null, accessory: false, accKey: null,
    kind, ringKind, sec: kind === 'bar' || kind === 'warmup' ? 'warm' : kind === 'work' ? 'work' : 'supp', n: set.n,
    lift: lift.lift, liftName: lift.name, name: lift.name,
    weight: set.weight, reps: set.reps, repsMax: set.reps_max || null, amrap,
    amrapText: set.label && set.label.text ? set.label.text : (amrap ? 'AMRAP' : ''),
    amrapLong: set.label && set.label.long_text ? set.label.long_text : '',
    calibration: !!set.calibration, main: !!set.main,
    plates: expandPlates(set.plates && set.plates.per_side), flags: (set.plates && set.plates.flags) || [],
    stepW: lift.step || 5, equipment: 'barbell', perSide: false, partnerOf: null, startWeight: null,
  };
}

function accStep(acc, i, catalog, partnerOf, accW, pairLift) {
  const row = catalogRow(catalog, acc.name);
  const start = accW && accW[acc.name] != null ? accW[acc.name] : row && row.start_weight ? row.start_weight : null;
  return {
    id: acc.slots[i], slot: acc.slots[i], aux: false, auxId: null, accessory: true, accKey: acc.key,
    kind: 'accessory', ringKind: partnerOf ? 'partner' : 'work', sec: partnerOf ? 'supp' : 'acc', n: i + 1,
    lift: acc.key, liftName: acc.name, name: acc.name,
    weight: null, reps: acc.reps, repsMax: acc.reps_max || null, amrap: false, amrapText: '', amrapLong: '', calibration: false, main: false,
    plates: [], flags: [], stepW: 2.5, equipment: equipmentOf(acc, catalog), perSide: !!acc.per_side, partnerOf: partnerOf || null, pairLift: partnerOf ? pairLift || null : null, startWeight: start,
  };
}

function relabel(card) {
  let auxN = 0;
  const partner = card.steps.find((s) => s.accessory && s.partnerOf);
  const groupOf = (s) => (s.sec === 'warm' ? 'WARM-UP' : s.sec === 'work' ? 'WORK' : s.sec === 'supp' ? (partner ? 'FSL · ' + shortName(partner.name) : 'FSL') : shortName(card.name));
  for (const s of card.steps) {
    s.group = groupOf(s);
    if (s.aux) { s.label = `AUX ${++auxN}`; continue; }
    s.label = s.kind === 'bar' ? 'Empty bar' : s.kind === 'warmup' ? `Warm-up ${s.n}` : s.kind === 'work' ? `Set ${s.n}` : s.kind === 'supplemental' ? `FSL ${s.n}` : s.partnerOf ? `${s.name} ${s.n}` : `Set ${s.n}`;
  }
  return card;
}

/** The ordered cards of a session: each lift with its sets (FSL alternating with the paired accessory), then loose accessories. */
export function buildCards(rx, { catalog = [], accW = {} } = {}) {
  const cards = [];
  const used = new Set();
  for (const lift of rx.lifts || []) {
    const partners = (rx.accessories || []).filter((a) => a.pairs_with && a.pairs_with.lift === lift.lift);
    partners.forEach((a) => used.add(a.key));
    const steps = [], supp = [];
    for (const set of lift.sets) (set.kind === 'supplemental' ? supp : steps).push(liftStep(lift, set));
    const longest = Math.max(supp.length, ...partners.map((a) => a.slots.length), 0);
    for (let k = 0; k < longest; k++) {
      if (supp[k]) steps.push(supp[k]);
      for (const a of partners) if (a.slots[k]) steps.push(accStep(a, k, catalog, supp[k] ? 'supplemental' : null, accW, lift.lift));
    }
    let workN = 0;
    for (const s of steps) if (s.kind === 'work') s.n = ++workN;   // the server's AMRAP set restarts n at 1; the labels run Set 1, 2, 3
    cards.push(newCard({ key: lift.lift, name: lift.name, accessory: false, main: true, steps }));
  }
  for (const a of rx.accessories || []) {
    if (used.has(a.key)) continue;
    cards.push(newCard({ key: a.key, name: a.name, accessory: true, main: false, added: !!a.added, steps: a.slots.map((_, i) => accStep(a, i, catalog, null, accW)) }));
  }
  return cards;
}

function newCard(c) {
  c.steps.forEach((s, i) => { s.i = i; });
  const card = { ...c, log: {}, cur: 0, draft: null, editing: false, done: false };
  relabel(card);
  return goTo({ accW: {} }, card, 0);
}

/* ------------------------------------------------------------------ small helpers */

export const isWarm = (s) => WARM.has(s.kind);
export const isActive = (w) => !!w && !w.ended;
export const stepsOf = (w) => w.cards.flatMap((c) => c.steps);
export const cardOf = (w, key) => w.cards.find((c) => c.key === key) || null;
export const inventoryOf = (w) => (w.rx.plates && w.rx.plates.inventory) || [];

export function firstOpen(card) {
  for (let i = 0; i < card.steps.length; i++) if (!card.log[card.steps[i].id]) return i;
  return -1;
}

function draftFor(w, card, i) {
  const s = card.steps[i], lg = card.log[s.id];
  if (lg && lg.status !== 'skipped') return { weight: lg.weight, reps: lg.reps };
  if (s.accessory && !s.aux) {
    // carry the last logged weight of this exercise forward; the app never prescribes one
    for (let k = i - 1; k >= 0; k--) {
      const p = card.steps[k], pl = card.log[p.id];
      if (p.accessory && (pl && pl.name || p.name) === s.name && pl && pl.status !== 'skipped') return { weight: pl.weight ?? null, reps: s.reps };
    }
    const mem = w.accW && w.accW[s.name];
    return { weight: mem != null ? mem : s.startWeight, reps: s.reps };
  }
  return { weight: s.weight, reps: s.reps };
}

/** A set that was logged or skipped again is no longer what the open "Skipped" undo strip would restore: drop it from the strip. */
function dropFromUndo(w, card, step) {
  const u = w.undo;
  if (!u || u.kind !== 'skip' || u.card !== card.key || !(u.steps || []).includes(step.id)) return;
  u.steps = u.steps.filter((id) => id !== step.id);
  u.inverse = u.inverse.filter((e) => e.payload.slot !== step.slot);
  if (!u.steps.length) w.undo = null;
}

function goTo(w, card, i) {
  if (i < 0) { card.cur = Math.max(0, card.steps.length - 1); card.editing = false; card.done = true; card.draft = draftFor(w, card, card.cur); return card; }
  card.done = false; card.cur = i; card.draft = draftFor(w, card, i); card.editing = !!card.log[card.steps[i].id];
  return card;
}

const ev = (w, type, payload) => ({ type, session_id: w.sessionId, program_id: w.programId, payload });
const restEv = (w, kind, step) => ev(w, 'rest_event', step && step.slot && !step.aux ? { kind, slot_after: step.slot } : { kind });

export function restKindOf(step) {
  if (step.aux) return step.restOf || 'work';
  if (step.kind === 'bar') return 'bar';
  if (step.kind === 'warmup') return 'warmup';
  // the week-1 calibration set is an AMRAP at 2 RIR with amrap=false: its rest is the AMRAP rest
  if (step.kind === 'work') return step.amrap || step.calibration ? 'amrap' : 'work';
  if (step.kind === 'supplemental') return 'supplemental';
  // the partner set of an FSL superset ends the pair: the timer after it is that lift's FSL rest, not the accessory rest
  if (step.accessory && step.partnerOf === 'supplemental') return 'supplemental';
  return 'accessory';
}

function targetFor(w, step, settings) {
  const t = (settings || {}).rest_targets || (w.rx.settings || {}).rest_targets || {};
  const kind = restKindOf(step);
  const lift = step.pairLift || step.lift;   // a partner set (and an AUX set added on one) takes its FSL lift's own rest
  const perLift = (kind === 'work' || kind === 'supplemental') && lift ? t[`${lift}:${kind}`] : undefined;   // Settings: each main lift's own work and FSL rest
  return perLift || t[kind] || 90;
}

export function startWorkout(rx, { sessionId, now, catalog, accW = {}, recents = [] }) {
  const cat = catalog || rx.catalog || [];
  const w = {
    v: STATE_VERSION, sessionId, programId: rx.program_id, seq: rx.seq, sessionKey: rx.session_key, title: rx.title,
    startedAt: now, rx, catalog: cat, rule: rx.rack_rule || null, accW: { ...accW, ...(rx.accessory_next || {}) }, recents: recents.slice(0, 8),
    cards: [], focus: 0, screen: 'cards', rest: null, undo: null, view: 'workout',
    ended: false, endedAt: null, endedEarly: false, noteSent: '',
  };
  w.cards = buildCards(rx, { catalog: cat, accW: w.accW });
  for (const c of w.cards) goTo(w, c, 0);
  const events = [{ type: 'session_started', session_id: sessionId, program_id: rx.program_id, payload: { seq: rx.seq, session_key: rx.session_key } }];
  return { w, events };
}

/** The next card (cyclic) that is not done; cards.length (the Add accessory card) when everything is. */
export function nextUndone(w, from) {
  const n = w.cards.length;
  for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (!w.cards[i].done) return i; }
  return n;
}

/** The set after the current one, for the cover's "Next" line: label, the numbers it will open on (an accessory keeps the weight
 *  being lifted when it is the same exercise), AMRAP flag. Null on the last open set. */
export function nextAfter(card) {
  if (card.done) return null;
  const cur = card.steps[card.cur];
  const nx = card.steps.find((x, i) => i > card.cur && !card.log[x.id]);
  if (!nx) return null;
  const weight = nx.accessory && !nx.aux ? (nx.name === cur.name ? card.draft.weight : nx.startWeight) : nx.weight;
  return { step: nx, label: nx.label, weight: weight ?? null, reps: nx.reps, amrap: !!nx.amrap };
}

/** Plates shown for a weight in the draft: the server's plan for the prescribed weight, the greedy stack otherwise. */
export function platesFor(w, step, weight) {
  if (step.equipment === 'bodyweight' || step.equipment === 'powerblock' || weight == null) return [];
  if (!step.accessory && weight === step.weight) return step.plates;
  const base = step.equipment === 'pulley' ? 0 : BAR;
  return solvePlates(weight, inventoryOf(w), { base }).plates;
}

/* ------------------------------------------------------------------ the reducer */

/**
 * @returns {{w, events: Array}} new state and the event drafts to append to the outbox in the same commit
 * ctx: { now, settings, newId }
 */
export function reduce(state, a, ctx = {}) {
  const now = ctx.now, newId = ctx.newId || (() => 'aux-' + Math.random().toString(16).slice(2));
  if (state.ended && a.type !== 'view' && a.type !== 'note') return { w: state, events: [] };
  const w = clone(state);
  if (w.undo && now > w.undo.until) w.undo = null;
  const events = [];
  // An added accessory's event is held while its Undo strip is open (the log is append-only, ADR 0002: a removal has no event).
  // It lives in the workout, so a reload commits it. Anything that is not plain navigation or draft editing sends it first, and
  // the event order stays "accessory_added, then its sets".
  if (w.pendingAdd && (now > w.pendingAdd.until || !HOLD_ADD_OK.has(a.type))) {
    events.push(w.pendingAdd.event); w.pendingAdd = null;
    if (w.undo && w.undo.kind === 'add') w.undo = null;
  }
  const idx = a.card != null ? w.cards.findIndex((c) => c.key === a.card) : w.focus;
  const card = w.cards[idx];
  const noop = () => ({ w: state, events: [] });
  const step = card && card.steps[card.cur];

  switch (a.type) {
    /* ---- navigation ---- */
    // the deck moves only on the cards screen: a deck swipe that lands after the ring opened would park the focus on the Add accessory
    // card behind a ring screen (nothing to draw), and that state is saved, so the app could never start again
    case 'focus': if (w.screen === 'ring') return noop(); w.focus = Math.max(0, Math.min(w.cards.length, a.i)); return { w, events };
    case 'next': if (w.screen === 'ring') return noop(); w.focus = Math.min(w.cards.length, w.focus + 1); return { w, events };
    case 'prev': if (w.screen === 'ring') return noop(); w.focus = Math.max(0, w.focus - 1); return { w, events };
    case 'ringNav': { const nf = w.focus + a.dir; if (nf < 0 || nf >= w.cards.length) return noop(); w.focus = nf; return { w, events }; }
    case 'openCard': if (w.focus >= w.cards.length) return noop(); w.screen = 'ring'; w.view = 'workout'; return { w, events };
    case 'cards': w.screen = 'cards'; w.view = 'workout'; return { w, events };
    case 'view': w.view = a.view; return { w, events };

    /* ---- the ring ---- */
    case 'complete': {
      if (!card || card.done) return noop();
      // a double tap: the second tap within DOUBLE_TAP_MS of the last one is ignored, or it would log the NEXT set at its prescribed numbers
      if (w.lastCompleteAt != null && now - w.lastCompleteAt < DOUBLE_TAP_MS && now >= w.lastCompleteAt) return noop();
      w.lastCompleteAt = now;
      const prev = card.log[step.id];
      const wasEditing = card.editing;
      const reps = card.draft.reps, weight = card.draft.weight;
      const miss = step.amrap && reps < step.reps;
      // saving a logged set with the numbers it already has is not a correction: no event (History's editChanged rule)
      const unchanged = !!prev && prev.status !== 'skipped' && (weight ?? null) === (prev.weight ?? null) && reps === prev.reps;
      if (step.aux) {
        const exercise = step.name, note = step.group;
        if (unchanged && step.auxId) {
          // nothing changed: no event
        } else if (prev && prev.status !== 'skipped' && step.auxId) {
          // a correction of a logged AUX set: one aux_set_corrected (the id stays; weight null clears it)
          events.push(ev(w, 'aux_set_corrected', { aux_id: step.auxId, reps, weight: weight == null ? null : weight }));
        } else {
          step.auxId = newId();
          events.push(ev(w, 'aux_set_added', { aux_id: step.auxId, exercise, reps, ...(weight != null ? { weight } : {}), note }));
        }
      } else {
        const payload = { slot: step.slot, reps };
        if (unchanged) {
          // nothing changed: no event
        } else if (prev && prev.status !== 'skipped') {
          payload.weight = weight == null ? null : weight;
          events.push(ev(w, 'set_corrected', payload));
        } else {
          if (weight != null) payload.weight = weight;
          if (!step.accessory && step.weight != null) payload.prescribed_weight = step.weight;
          events.push(ev(w, 'set_logged', payload));
        }
      }
      dropFromUndo(w, card, step);
      card.log[step.id] = { status: miss ? 'missed' : 'done', weight: weight ?? null, reps, ...(step.accessory ? { name: step.name } : {}) };
      if (step.accessory && weight != null) w.accW[step.name] = weight;
      if (!card.editing || !prev) {
        const nxt = card.steps[card.cur + 1];
        const straightIntoPartner = step.kind === 'supplemental' && nxt && nxt.accessory && nxt.partnerOf === 'supplemental';
        w.rest = straightIntoPartner ? null : { ...newRest({ now, target: targetFor(w, step, ctx.settings), after: step.label }), card: card.key };
      }
      finishCard(w, card, idx, !wasEditing);
      return { w, events };
    }
    case 'open': {
      if (!card || a.i < 0 || a.i >= card.steps.length || (a.i === card.cur && !card.done)) return noop();
      goTo(w, card, a.i);
      return { w, events };
    }
    case 'cancelEdit': { if (!card) return noop(); goTo(w, card, firstOpen(card)); return { w, events }; }
    case 'skip': {
      if (!card || card.done || step.aux) return noop();
      if (card.editing) {
        // D1: a logged set opened for editing has a live "Skip set". It leaves the rest timer alone and opens no undo strip (its dot is one tap away)
        const lg = card.log[step.id];
        if (!lg || lg.status === 'skipped') return noop();
        events.push(ev(w, 'set_skipped', { slot: step.slot }));
        dropFromUndo(w, card, step);
        card.log[step.id] = { status: 'skipped', weight: step.weight, reps: step.reps };
        finishCard(w, card, idx, false);
        return { w, events };
      }
      events.push(ev(w, 'set_skipped', { slot: step.slot }));
      card.log[step.id] = { status: 'skipped', weight: step.weight, reps: step.reps };
      const label = step.label;
      const done = finishCard(w, card, idx, true);
      // every skip is undoable for 8 s (11-25 limited the strip to AUX delete, swap and a skipped lift; 11-28 extended it to each Skip)
      w.undo = { kind: 'skip', text: done ? `Skipped the rest of ${card.name}` : `Skipped ${label}`, until: now + UNDO_MS, card: card.key, step: step.id, steps: [step.id], inverse: [ev(w, 'set_unskipped', { slot: step.slot })] };
      return { w, events };
    }
    case 'notDone': {
      if (!card || card.done || step.aux || !card.editing || !card.log[step.id]) return noop();
      events.push(ev(w, 'set_cleared', { slot: step.slot }));
      delete card.log[step.id];
      goTo(w, card, firstOpen(card));   // the cleared set is open again, so this lands on it or an earlier open one
      return { w, events };
    }
    case 'skipWarmups': {
      if (!card || card.done || card.editing) return noop();
      const skipped = [];
      for (const s of card.steps) {
        if (isWarm(s) && !s.aux && !card.log[s.id]) { events.push(ev(w, 'set_skipped', { slot: s.slot })); card.log[s.id] = { status: 'skipped', weight: s.weight, reps: s.reps }; skipped.push(s); }
      }
      if (!events.length) return noop();
      finishCard(w, card, idx, true);
      w.undo = { kind: 'skip', text: `Skipped ${skipped.length} warm-up${skipped.length === 1 ? '' : 's'}`, until: now + UNDO_MS, card: card.key, step: skipped[0].id, steps: skipped.map((s) => s.id), inverse: skipped.map((s) => ev(w, 'set_unskipped', { slot: s.slot })) };
      return { w, events };
    }
    case 'addSet': {
      if (!card || card.editing) return noop();
      addAux(w, card, newId());
      return { w, events };
    }
    case 'deleteAux': {
      if (!card || card.done || !step.aux) return noop();
      const lg = card.log[step.id];
      if (lg && lg.status !== 'skipped' && step.auxId) events.push(ev(w, 'aux_set_deleted', { aux_id: step.auxId }));
      delete card.log[step.id];
      card.steps.splice(card.cur, 1);
      card.steps.forEach((s, i) => { s.i = i; });
      relabel(card);
      goTo(w, card, firstOpen(card));
      return { w, events };
    }
    case 'step': {
      if (!card || card.done || !step) return noop();
      if (a.field === 'reps') card.draft.reps = Math.max(0, Math.min(200, card.draft.reps + a.dir));
      else card.draft.weight = stepWeight(step.equipment, card.draft.weight, a.dir, step.stepW, inventoryOf(w));
      return { w, events };
    }
    // Rest telemetry (rest_event, no UI): the taps, the moment the target buzz is due on time, the app going away and coming back.
    // slot_after = the set on screen, the one this rest leads to. Never per second, repeats of the same state are not sent.
    case 'pause': {
      const was = w.rest; w.rest = pauseRest(w.rest, now);
      if (was && !was.pausedAt) events.push(restEv(w, 'pause', step));
      return { w, events };
    }
    case 'resume': {
      const was = w.rest; w.rest = resumeRest(w.rest, now);
      if (was && was.pausedAt) events.push(restEv(w, 'resume', step));
      return { w, events };
    }
    case 'buzzed': {
      if (!w.rest) return { w, events };
      const first = w.rest.buzzes === 0 && a.buzzes >= 1;
      w.rest.buzzes = a.buzzes;
      if (first && a.onTime) events.push(restEv(w, 'target_reached', step));
      return { w, events };
    }
    case 'visibility': {      // w.vis is the last state sent: a repeat is not sent, and 'visible' only follows a 'hidden'
      const kind = a.hidden ? 'app_hidden' : 'app_visible';
      if (a.hidden ? w.vis === 'app_hidden' : w.vis !== 'app_hidden') return noop();
      w.vis = kind;
      events.push(restEv(w, kind, step));
      return { w, events };
    }

    /* ---- swap, add accessory, undo ---- */
    case 'swap': {
      if (!card || !step || !step.accessory) return noop();
      const key = step.accKey, old = step.name, to = a.name;
      if (!to || to === old) return noop();
      renameAccessory(w, key, to);
      remember(w, to);
      events.push(ev(w, 'accessory_swapped', { accessory: key, to }));
      w.undo = { kind: 'swap', text: `Swapped to ${to}`, until: now + UNDO_MS, card: card.key, inverse: [ev(w, 'accessory_swapped', { accessory: key, to: old })] };
      return { w, events };
    }
    case 'addAccessory': {
      const row = a.row;
      if (!row || w.cards.some((c) => c.accessory && c.name === row.name)) return noop();
      const taken = new Set(w.cards.map((c) => c.key));
      const key = addKey(row.name, taken);
      const sets = a.sets || 3;
      const acc = { key, name: row.name, sets, reps: row.reps, reps_max: row.reps_max || null, per_side: !!row.per_side, equipment: row.equipment, added: true, slots: Array.from({ length: sets }, (_, i) => `added:${key}:${i + 1}`) };
      const c = newCard({ key, name: row.name, accessory: true, main: false, added: true, steps: acc.slots.map((_, i) => accStep(acc, i, w.catalog, null, w.accW)) });
      goTo(w, c, 0);
      const prevFocus = w.focus;
      w.cards.push(c);
      w.focus = w.cards.length - 1;
      remember(w, row.name);
      // a second add inside the window: the first one is already sent by the flush above (addAccessory is not in HOLD_ADD_OK)
      w.pendingAdd = { until: now + UNDO_MS, event: ev(w, 'accessory_added', { key, name: row.name, sets, reps: row.reps, ...(row.reps_max ? { reps_max: row.reps_max } : {}), ...(row.per_side ? { per_side: true } : {}) }) };
      w.undo = { kind: 'add', text: `Added ${row.name}`, until: now + UNDO_MS, card: key, prevFocus, inverse: [] };
      return { w, events };
    }
    case 'undo': {
      const u = w.undo;
      if (!u || now > u.until) { w.undo = null; return { w, events }; }
      if (u.kind === 'add') {
        // nothing was sent yet, so undoing is just dropping the held event; a card with sets on it (cannot happen: logging sends the event) stays
        const i = w.cards.findIndex((c) => c.key === u.card);
        if (w.pendingAdd && i >= 0 && !Object.keys(w.cards[i].log).length) {
          w.cards.splice(i, 1); w.pendingAdd = null;
          w.focus = Math.max(0, Math.min(u.prevFocus, w.cards.length)); w.screen = 'cards';
        }
      } else if (u.kind === 'swap') renameAccessory(w, u.inverse[0].payload.accessory, u.inverse[0].payload.to);
      else {
        const i = w.cards.findIndex((c) => c.key === u.card);
        if (i >= 0) {
          const c = w.cards[i], si = c.steps.findIndex((x) => x.id === u.step);
          // only the sets still skipped come back: one logged in the meantime (tap its dot, Complete) stays logged
          const back = (u.steps || [u.step]).filter((id) => c.log[id] && c.log[id].status === 'skipped');
          for (const id of back) delete c.log[id];
          const slots = new Set(back.map((id) => (c.steps.find((x) => x.id === id) || {}).slot));
          u.inverse = u.inverse.filter((e) => slots.has(e.payload.slot));
          goTo(w, c, si >= 0 && back.includes(u.step) ? si : firstOpen(c));
          w.focus = i; w.screen = 'ring';
        }
      }
      events.push(...u.inverse);
      w.undo = null;
      return { w, events };
    }
    case 'dismiss': w.undo = null; return { w, events };

    /* ---- the end ---- */
    case 'end': {
      let skipped = 0;
      for (const c of w.cards) {
        c.steps = c.steps.filter((s) => !(s.aux && !c.log[s.id]));   // an AUX set never done just disappears
        for (const s of c.steps) {
          if (!c.log[s.id]) { events.push(ev(w, 'set_skipped', { slot: s.slot })); c.log[s.id] = { status: 'skipped', weight: s.weight, reps: s.reps }; skipped++; }
        }
        c.done = true;
      }
      const early = skipped > 0;
      events.push(ev(w, 'session_ended', { ended_early: early, minimum: false }));
      w.ended = true; w.endedAt = now; w.endedEarly = early; w.rest = null; w.view = 'complete'; w.undo = null;
      return { w, events };
    }
    case 'note': {
      // the note is typed on the summary, after the session ended: a second session_ended carries it (the projection keeps the last)
      const text = String(a.text || '').trim();
      if (!w.ended || !text || text === w.noteSent) return noop();
      w.noteSent = text;
      events.push(ev(w, 'session_ended', { ended_early: w.endedEarly, minimum: false, note: text }));
      return { w, events };
    }
    default: return noop();
  }
}

function remember(w, name) { w.recents = [name].concat((w.recents || []).filter((x) => x !== name)).slice(0, 8); }

/** Swap an accessory's exercise everywhere it appears (its own card or a lift's FSL partner), AUX sets included. Logged numbers stay. */
function renameAccessory(w, key, to) {
  const conf = (w.rx.accessories || []).find((a) => a.key === key);
  const row = conf && conf.configured_name === to ? { equipment: conf.equipment, reps: conf.reps, reps_max: conf.reps_max, per_side: conf.per_side, start_weight: null } : catalogRow(w.catalog, to);
  for (const c of w.cards) {
    let touched = false;
    for (const s of c.steps) {
      if (!s.accessory || s.accKey !== key) continue;
      s.name = to; s.liftName = to;
      if (row) { s.equipment = row.equipment || s.equipment; s.perSide = !!row.per_side; }
      if (!s.aux && !c.log[s.id] && row) { s.reps = row.reps; s.repsMax = row.reps_max || null; }
      if (!s.aux) { const mem = w.accW[to]; s.startWeight = mem != null ? mem : row && row.start_weight ? row.start_weight : null; }
      touched = true;
    }
    if (!touched) continue;
    if (c.accessory) c.name = to;
    relabel(c);
    if (!c.done && !c.editing) c.draft = draftFor(w, c, c.cur);
  }
}

/** Move to the first open set. When the card is finished the next lift's ring opens in place and the rest timer carries on
 *  (`advance`; the deck is one tap away on Cards). Only the last lift, or a finished lift corrected afterwards (advance false:
 *  the correction is not a hand-over), goes back to the cards: there the Add accessory card / the deck is the next thing.
 *  Returns whether it finished. */
function finishCard(w, card, idx, advance) {
  const wasDone = card.done;
  goTo(w, card, firstOpen(card));
  if (card.done && !wasDone) {
    w.focus = nextUndone(w, idx);
    w.screen = advance && w.focus < w.cards.length ? 'ring' : 'cards';
    return true;
  }
  return false;
}

/** + Set: an AUX set at the end of the section on screen, copying its last real set. */
function addAux(w, card, auxId) {
  const cur = card.steps[card.cur], sec = cur.sec;
  const wantPartner = cur.aux ? cur.of === 'partner' : cur.accessory && !!cur.partnerOf;
  const isPartner = (s) => (s.aux ? s.of === 'partner' : s.accessory && !!s.partnerOf);
  let end = -1, src = -1;
  card.steps.forEach((s, i) => { if (s.sec === sec) { end = i; if (isPartner(s) === wantPartner) src = i; } });
  if (src < 0) src = end;
  const base = card.steps[src], lg = card.log[base.id] && card.log[base.id].status !== 'skipped' ? card.log[base.id] : null;
  const weight = lg ? lg.weight : base.weight != null ? base.weight : (base.accessory ? (card.draft && cur === base ? card.draft.weight : base.startWeight) : null);
  const aux = {
    id: 'aux-' + auxId, slot: null, aux: true, auxId: null, pendingId: auxId, accessory: base.accessory, accKey: base.accKey, kind: 'aux', ringKind: 'aux',
    of: base.aux ? base.of : base.ringKind, sec, restOf: restKindOf(base), n: 0,
    lift: base.lift, liftName: base.liftName, name: base.name, weight, reps: lg ? lg.reps : base.reps, repsMax: null,
    amrap: false, amrapText: '', amrapLong: '', calibration: false, main: false,
    plates: !base.accessory && weight === base.weight ? base.plates.slice() : [], flags: [], stepW: base.stepW, equipment: base.equipment, perSide: base.perSide, partnerOf: null, pairLift: base.pairLift || null, startWeight: weight,
  };
  const at = end + 1;
  card.steps.splice(at, 0, aux);
  if (at <= card.cur) card.cur++;
  card.steps.forEach((s, i) => { s.i = i; });
  relabel(card);
  if (card.done) goTo(w, card, at);        // adding to a finished lift reopens it on the new set
  return aux;
}

/* ------------------------------------------------------------------ read-only views */

/**
 * The one set-count line: main-lift work sets (work + FSL) and accessory sets apart, warm-ups and AUX sets never counted, skipped sets
 * named. "16 work sets · 13 accessory · 2 skipped". `skipped` is the total across both.
 */
export const setCountsText = ({ done, acc, skipped }) => `${done} work sets${acc ? ` · ${acc} accessory` : ''}${skipped ? ` · ${skipped} skipped` : ''}`;

export function summary(w, now) {
  // sets / done / skipped: every non-warm-up set (the "In progress · 9 of 29" line). mainDone / accDone / skipped counts: the finished-session lines
  let sets = 0, done = 0, skipped = 0, mainDone = 0, accDone = 0, mainSkipped = 0, accSkipped = 0;
  const tops = [];
  for (const c of w.cards) {
    for (const s of c.steps) {
      if (isWarm(s) || s.aux) continue;
      sets++;
      const lg = c.log[s.id];
      if (lg) {
        if (lg.status === 'skipped') { skipped++; if (s.accessory) accSkipped++; else mainSkipped++; }
        else { done++; if (s.accessory) accDone++; else mainDone++; }
      }
    }
  }
  const end = w.endedAt || now;
  return { sets, done, skipped, mainDone, mainSkipped, accDone, accSkipped, minutes: Math.max(1, Math.round((end - w.startedAt) / 60000)), tops };
}

/** How many sets this workout has logged (done or missed, warm-ups and AUX included; skipped ones are not logged). */
export function loggedCount(w) {
  let n = 0;
  for (const c of w.cards) for (const s of c.steps) { const lg = c.log[s.id]; if (lg && lg.status !== 'skipped') n++; }
  return n;
}

/** Discard: the workout is thrown away unsaved. The only event is session_deleted for the active session (the server
 *  folds a deleted session out of history, TMs and proposals and offers its seq again), and the cached "next session"
 *  goes back to the prescription this workout was started from, so Today offers the same session before the delete syncs. */
export function discardWorkout(w, cache) {
  const events = [{ type: 'session_deleted', session_id: w.sessionId, program_id: w.programId, payload: { reason: 'discarded' } }];
  const next = cache ? { ...cache, next_session: JSON.parse(JSON.stringify(w.rx)) } : cache;
  return { events, cache: next, lastStartedSeq: w.seq > 0 ? w.seq - 1 : null };
}

/** Ring dots for one card. */
export function ringFor(w, card) {
  return card.steps.map((s, i) => {
    const lg = card.log[s.id];
    const state = i === card.cur && !card.done ? 'current' : lg ? (lg.status === 'skipped' ? 'skipped' : lg.status === 'missed' ? 'missed' : 'done') : 'todo';
    return { kind: s.ringKind, group: s.group && s.group.length > 20 ? '' : s.group, weight: s.weight || 45, state };   // a long accessory name stays off the arc (the ring already says which set)
  });
}

export const epley = (weight, reps) => weight * (1 + reps / 30);
