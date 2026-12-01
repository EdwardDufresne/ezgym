// History: the list, the session detail and corrections. Pure (no DOM, no clock, no network).
//
// Everything the server knows arrives as GET /history and GET /history/{id}. Everything the person does is an event
// (set_corrected, aux_set_corrected, session_deleted, session_restored). Until the outbox has sent them
// the screen shows what the person asked for, marked "waiting to sync": `overlayList` and `applyPending` lay the
// unsent events over the server's data. Results (AMRAP, e1RM, proposals) are only ever derived by the server.
import { buildCards, isWarm, setCountsText } from './session.js';
import { stepWeight } from './plates.js';
import { e1rm } from './results.js';

export const LIFT_NAME = { squat: 'Squat', bench: 'Bench press', deadlift: 'Deadlift', press: 'Overhead press' };
export const UNDO_MS = 8000;
const clone = (o) => JSON.parse(JSON.stringify(o));
const pendingEntries = (entries) => (entries || []).filter((e) => e.status === 'pending').sort((a, b) => a.n - b.n);

/** Unsent events plus those the server accepted but the screens have not re-read yet (`sent`), so nothing flickers back. */
export const overlayEntries = (view) => ((view && view.entries) || []).concat(((view && view.sent) || []).map((e) => ({ ...e, status: 'pending' })));

/* ------------------------------------------------------------------ a session that has not reached the server */

const iso = (ms) => new Date(ms).toISOString();
const logOf = (lg, prescribed) => {
  if (!lg) return { status: 'unlogged', weight: null, reps: null, prescribed_weight: null, skip_reason: null, logged_at: null };
  if (lg.status === 'skipped') return { status: 'skipped', weight: null, reps: null, prescribed_weight: null, skip_reason: null, logged_at: null };
  return { status: 'logged', weight: lg.weight ?? null, reps: lg.reps, prescribed_weight: prescribed ?? null, skip_reason: null, logged_at: null };
};

/**
 * A finished workout as the History list row and the detail the server would send, built from the phone's own copy so the
 * session can be opened and corrected before it syncs. The shapes match GET /history and GET /history/{id}, so the same
 * screens and steppers draw it. Corrections are ordinary events behind the session's own in the outbox.
 * Returns { row, detail }; `local: true` marks both (the screens say "Not synced" until the server lists the session).
 */
export function localSession(w) {
  const logs = new Map();
  for (const c of w.cards) for (const s of c.steps) if (!s.aux) logs.set(s.slot, c.log[s.id]);
  const lifts = (w.rx.lifts || []).map((l) => ({ ...JSON.parse(JSON.stringify(l)), sets: l.sets.map((set) => ({ ...JSON.parse(JSON.stringify(set)), log: logOf(logs.get(set.slot), set.weight) })) }));
  const accessories = (w.rx.accessories || []).filter((a) => !a.added).map((a) => {
    const step = w.cards.flatMap((c) => c.steps).find((s) => !s.aux && s.accKey === a.key);
    return { ...JSON.parse(JSON.stringify(a)), chosen_name: step ? step.name : a.name, chosen_equipment: step ? step.equipment : a.equipment,
      logs: a.slots.map((slot) => ({ ...logOf(logs.get(slot), null), slot })) };
  });
  const added = w.cards.filter((c) => c.added).map((c) => {
    const steps = c.steps.filter((s) => !s.aux), f = steps[0] || {};
    return { key: c.key, name: c.name, sets: steps.length, reps: f.reps, reps_max: f.repsMax || null, per_side: !!f.perSide, equipment: f.equipment || 'bodyweight',
      logs: steps.map((s) => ({ ...logOf(c.log[s.id], null), slot: s.slot })) };
  });
  let k = 0;
  const aux = [];
  for (const c of w.cards) for (const s of c.steps) {
    const lg = c.log[s.id];
    if (s.aux && s.auxId && lg && lg.status !== 'skipped') aux.push({ aux_id: s.auxId, exercise: s.name, weight: lg.weight ?? null, reps: lg.reps, note: s.group || null, added_at: iso(w.startedAt + (++k)) });
  }
  const top = [];
  for (const c of w.cards) {
    if (!c.main) continue;
    const works = c.steps.filter((s) => s.kind === 'work' && !s.aux), t = works.find((s) => s.amrap) || works[works.length - 1], lg = t && c.log[t.id];
    if (lg && lg.status !== 'skipped') { const weight = lg.weight ?? t.weight; top.push({ lift: c.key, slot: t.slot, weight, reps: lg.reps, e1rm: weight ? e1rm(weight, lg.reps) : null }); }
  }
  let done = 0, skipped = 0, accDone = 0, accSkipped = 0, sets = 0, setsSkipped = 0;
  for (const c of w.cards) for (const s of c.steps) {
    const lg = c.log[s.id];
    if (s.aux) continue;
    if (lg && lg.status !== 'skipped') { sets++; if (!isWarm(s)) { if (s.accessory) accDone++; else done++; } } else if (lg) { setsSkipped++; if (!isWarm(s)) { if (s.accessory) accSkipped++; else skipped++; } }
  }
  const b = w.rx.block || {};
  const row = { id: w.sessionId, seq: w.seq, session_key: w.sessionKey, program_id: w.programId, block_key: b.key || '', wave: b.wave || 0, started_at: iso(w.startedAt), ended_at: w.endedAt ? iso(w.endedAt) : null,
    status: 'done', ended_early: !!w.endedEarly, minimum: false, note: w.noteSent || null, sets_logged: sets, sets_skipped: setsSkipped, work_logged: done, work_skipped: skipped, accessory_done: accDone, accessory_skipped: accSkipped, top_sets: top, deleted: false, local: true };
  const detail = { ...row, tms: w.rx.tms || {}, prescription: { tms: w.rx.tms || {}, lifts, accessories }, added_accessories: added, aux_sets: aux, plates: w.rx.plates || { inventory: [] } };
  return { row, detail };
}

/** The unsynced sessions to show above the server's list: those it does not list yet, newest first. */
export function localRows(local, list) {
  const known = new Set((list || []).map((h) => h.id));
  return Object.values(local || {}).map((x) => x.row).filter((r) => !known.has(r.id)).sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
}

/**
 * The local sessions to keep after the server's list was read: only those with an event still queued, sent-but-not-reread or
 * parked as rejected. Once the outbox holds nothing for a session the server knows it (a deleted one is not listed either).
 */
export function pruneLocal(local, entries) {
  const busy = new Set((entries || []).map((e) => e.event && e.event.session_id).filter(Boolean));
  return Object.fromEntries(Object.entries(local || {}).filter(([id]) => busy.has(id)));
}

/* ------------------------------------------------------------------ the list */

/** The sessions on screen and the recently deleted ones, with unsent deletes and restores already applied. */
export function overlayList(list, entries) {
  const state = new Map();     // id -> 'deleted' | 'restored', last unsent event wins
  const waiting = new Map();   // id -> number of unsent events
  for (const e of pendingEntries(entries)) {
    const id = e.event.session_id;
    if (!id) continue;
    waiting.set(id, (waiting.get(id) || 0) + 1);
    if (e.event.type === 'session_deleted') state.set(id, 'deleted');
    else if (e.event.type === 'session_restored') state.set(id, 'restored');
  }
  const shown = [], deleted = [];
  for (const h of list || []) {
    const s = state.get(h.id);
    const isDeleted = s === 'deleted' || (s !== 'restored' && h.status === 'deleted');
    const row = { ...h, status: isDeleted ? 'deleted' : h.status === 'deleted' ? 'done' : h.status, waiting: waiting.get(h.id) || 0 };
    (isDeleted ? deleted : shown).push(row);
  }
  return { shown, deleted };
}

export { dayLabel } from './dates.js';

/** One group per block and week, newest first: [{ key, label, rows }]. */
export function groupSessions(rows, blocks) {
  const name = (k) => { const b = (blocks || []).find((x) => x.key === k); return b && b.name ? b.name : String(k || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()); };
  const out = [];
  for (const h of rows) {
    const key = `${h.block_key}:${h.wave}`;
    let g = out[out.length - 1];
    if (!g || g.key !== key) { g = { key, label: `${name(h.block_key)} · week ${(h.wave || 0) + 1}`, rows: [] }; out.push(g); }
    g.rows.push(h);
  }
  return out;
}

/** The main-lift results of a session for the list: "Squat 205 × 8". */
export function resultsOf(h) {
  return (h.top_sets || []).map((t) => ({ lift: t.lift, name: LIFT_NAME[t.lift] || t.lift, weight: t.weight, reps: t.reps, e1rm: t.e1rm }));
}

/**
 * The set counts line. The one definition (setCountsText, same as Today and Workout complete): main-lift work sets and accessory sets apart,
 * warm-ups never count, skipped sets named. A server that predates `accessory_done` counted accessories as working sets: its line keeps the old wording.
 */
export function countsLine(h) {
  const done = h.working_sets_done ?? h.work_logged;
  if (done == null) return `${h.sets_logged} sets logged incl. warm-ups${h.sets_skipped ? ` · ${h.sets_skipped} skipped` : ''}`;
  const skipped = (h.working_sets_skipped ?? h.work_skipped ?? 0) + (h.accessory_skipped || 0);
  if (h.accessory_done == null) return `${done} working sets logged${skipped ? ` · ${skipped} skipped` : ''}`;
  return setCountsText({ done, acc: h.accessory_done, skipped });
}

export function minutesOf(h) {
  if (!h.started_at || !h.ended_at) return null;
  const m = Math.round((Date.parse(h.ended_at) - Date.parse(h.started_at)) / 60000);
  return Number.isFinite(m) && m >= 1 && m < 600 ? m : null;
}

/* ------------------------------------------------------------------ the detail */

/**
 * Lay the unsent events of this session over the server's detail. Returns a copy with `pendingSlots` (slots with an unsent
 * correction), `pendingAux` (aux ids not yet on the server) and `waiting` (how many unsent events touch this session).
 */
export function applyPending(detail, entries) {
  const d = clone(detail);
  const pend = pendingEntries(entries).filter((e) => e.event.session_id === d.id);
  d.pendingSlots = []; d.pendingAux = []; d.waiting = pend.length; d.deletedPending = false;
  const logOf = (slot) => {
    for (const lift of d.prescription.lifts) for (const s of lift.sets) if (s.slot === slot) return s;
    for (const a of d.prescription.accessories) { const i = a.slots.indexOf(slot); if (i >= 0) return { log: a.logs[i] }; }
    for (const a of d.added_accessories) { const i = a.logs.findIndex((l) => l.slot === slot); if (i >= 0) return { log: a.logs[i] }; }
    return null;
  };
  for (const { event: ev } of pend) {
    const p = ev.payload || {};
    if (ev.type === 'set_corrected') {
      const s = logOf(p.slot); if (!s) continue;
      const lg = s.log || (s.log = {});
      if ('reps' in p) { lg.reps = p.reps; lg.status = 'logged'; lg.skip_reason = null; }
      if ('weight' in p) lg.weight = p.weight;
      d.pendingSlots.push(p.slot);
    } else if (ev.type === 'aux_set_corrected') {
      const a = d.aux_sets.find((x) => x.aux_id === p.aux_id); if (!a) continue;
      if ('reps' in p) a.reps = p.reps;
      if ('weight' in p) a.weight = p.weight == null ? null : p.weight;
      d.pendingAux.push(p.aux_id);
    } else if (ev.type === 'aux_set_deleted') {
      d.aux_sets = d.aux_sets.filter((a) => a.aux_id !== p.aux_id);
    } else if (ev.type === 'aux_set_added') {
      d.aux_sets.push({ aux_id: p.aux_id, exercise: p.exercise, weight: p.weight == null ? null : p.weight, reps: p.reps, note: p.note || null, added_at: ev.at });
      d.pendingAux.push(p.aux_id);
    } else if (ev.type === 'session_deleted') d.deletedPending = true;
    else if (ev.type === 'session_restored') d.deletedPending = false;
  }
  return d;
}

const statusOf = (lg) => (!lg ? 'unlogged' : lg.status === 'skipped' ? 'skipped' : lg.reps != null ? 'logged' : 'unlogged');

/**
 * The detail as screen model: one section per lift or accessory in the order the workout shows them, the same rows
 * (warm-ups, work, FSL alternating with its paired accessory), every set with its logged numbers, AUX sets last.
 * `detail` is applyPending's result. `catalog` comes from the next-session payload (equipment of swapped names).
 */
export function buildDetail(detail, { catalog = [] } = {}) {
  const pres = detail.prescription;
  const accessories = pres.accessories.map((a) => ({ ...a, name: a.chosen_name || a.name, equipment: a.chosen_equipment || a.equipment }))
    .concat((detail.added_accessories || []).map((a) => ({ key: a.key, name: a.name, sets: a.sets, reps: a.reps, reps_max: a.reps_max, per_side: a.per_side, equipment: a.equipment, pairs_with: null, slots: a.logs.map((l) => l.slot), added: true })));
  const cards = buildCards({ lifts: pres.lifts, accessories }, { catalog });
  const logs = new Map();
  for (const lift of pres.lifts) for (const s of lift.sets) logs.set(s.slot, s.log);
  for (const a of pres.accessories) a.slots.forEach((slot, i) => logs.set(slot, a.logs[i]));
  for (const a of detail.added_accessories || []) for (const l of a.logs) logs.set(l.slot, l);
  const pendingSlots = new Set(detail.pendingSlots || []), pendingAux = new Set(detail.pendingAux || []);
  const sections = cards.map((c) => {
    const rows = c.steps.map((s) => {
      const lg = logs.get(s.slot) || null, status = statusOf(lg);
      return { id: s.slot, slot: s.slot, aux: false, auxId: null, step: s, label: s.label, group: s.group, warm: isWarm(s), amrap: s.amrap, status,
        weight: status === 'logged' ? (lg.weight ?? lg.prescribed_weight ?? s.weight) : null, reps: status === 'logged' ? lg.reps : null, pending: pendingSlots.has(s.slot) };
    });
    return { key: c.key, name: c.name, main: c.main, tm: c.main ? (pres.tms || {})[c.key] ?? null : null, rows, card: c };
  });
  const orphans = [];
  let n = 0;
  for (const a of [...(detail.aux_sets || [])].sort((x, y) => String(x.added_at).localeCompare(String(y.added_at)))) {
    const sec = sections.find((s) => s.name === a.exercise) || sections.find((s) => s.card.steps.some((st) => st.name === a.exercise));
    const proto = sec ? (sec.card.steps.find((st) => st.name === a.exercise) || sec.card.steps[0]) : null;
    const step = { ...(proto || { equipment: 'barbell', stepW: 5, reps: a.reps, kind: 'aux', name: a.exercise, accessory: false }), aux: true, amrap: false, kind: 'aux', name: a.exercise };
    const row = { id: 'aux:' + a.aux_id, slot: null, aux: true, auxId: a.aux_id, step, label: `AUX ${++n}`, group: 'AUX', warm: false, amrap: false, status: 'logged', weight: a.weight, reps: a.reps, note: a.note, exercise: a.exercise, pending: pendingAux.has(a.aux_id) };
    if (sec) sec.rows.push(row); else orphans.push(row);
  }
  if (orphans.length) sections.push({ key: 'aux', name: 'Other AUX sets', main: false, tm: null, rows: orphans, card: null });
  for (const s of sections) s.result = s.main ? liftResult(s) : null;
  return sections;
}

/** The AMRAP set of a main lift when it has one (else its last work set), with e1RM. Computed from what is on screen, so it follows unsent corrections. */
function liftResult(sec) {
  const works = sec.rows.filter((r) => !r.aux && r.step.kind === 'work');
  const top = works.find((r) => r.amrap) || works[works.length - 1];
  if (!top || top.status !== 'logged') return null;
  return { weight: top.weight, reps: top.reps, e1rm: top.weight ? e1rm(top.weight, top.reps) : null, amrap: top.amrap, beat: top.step.reps, label: top.step.amrapText || '' };
}

/** Group a section's rows for display: [{ label, rows }] in order, consecutive rows of one group together. */
export function groupRows(rows) {
  const out = [];
  for (const r of rows) {
    const g = out[out.length - 1];
    if (g && g.label === r.group) g.rows.push(r); else out.push({ label: r.group, rows: [r] });
  }
  return out;
}

export const findRow = (sections, id) => { for (const s of sections) for (const r of s.rows) if (r.id === id) return { row: r, section: s }; return null; };
const countRows = (sections, accessory) => sections.reduce((n, s) => n + s.rows.filter((r) => !r.warm && !r.aux && r.status === 'logged' && !!(r.step && r.step.accessory) === accessory).length, 0);
/** Logged main-lift work sets (work + FSL) of a detail; accessory sets are counted apart by accCountOf. */
export const setCountOf = (sections) => countRows(sections, false);
export const accCountOf = (sections) => countRows(sections, true);

/* ------------------------------------------------------------------ correcting a set */

/** Open a set for correcting: its logged numbers, else (skipped, never logged) the prescription, else the last number of the same exercise. */
export function startEdit(sections, id) {
  const f = findRow(sections, id);
  if (!f) return null;
  const { row, section } = f, s = row.step;
  let weight = row.weight, reps = row.reps;
  if (row.status !== 'logged') {
    weight = s.weight ?? null; reps = s.reps;
    if (weight == null && s.accessory) {
      const prev = section.rows.filter((r) => r.status === 'logged' && !r.aux && r.step.name === s.name && r.weight != null).pop();
      weight = prev ? prev.weight : s.startWeight ?? null;
    }
  }
  return { id, weight: weight ?? null, reps: reps ?? s.reps, was: row.status, wasWeight: row.weight, wasReps: row.reps };
}

/** One tap on a stepper: weights skip what the equipment cannot load (plates in force that day), reps go by one. */
export function stepEdit(edit, row, field, dir, inventory) {
  if (!edit) return edit;
  if (field === 'reps') return { ...edit, reps: Math.max(0, Math.min(200, edit.reps + dir)) };
  const s = row.step;
  return { ...edit, weight: stepWeight(s.equipment, edit.weight, dir, s.stepW, inventory) };
}

/** Did the numbers change (or is it a skipped set to un-skip)? */
export const editChanged = (edit) => edit.was !== 'logged' || edit.weight !== edit.wasWeight || edit.reps !== edit.wasReps;

/**
 * The events a correction sends. A prescribed set: set_corrected (reps + weight; reps un-skips it). An AUX set has no slot, so,
 * as in the workout, it is one aux_set_corrected on its aux_id (the row keeps its place and number; weight null clears it).
 */
export function correctionEvents(edit, row, { sessionId, programId, newId }) {
  if (!edit || !row || !editChanged(edit)) return [];
  const base = { session_id: sessionId, program_id: programId };
  if (row.aux) {
    return [{ ...base, type: 'aux_set_corrected', payload: { aux_id: row.auxId, reps: edit.reps, weight: edit.weight == null ? null : edit.weight } }];
  }
  return [{ ...base, type: 'set_corrected', payload: { slot: row.slot, reps: edit.reps, weight: edit.weight } }];
}

/* ------------------------------------------------------------------ delete and restore */

export const deleteEvent = (h, programId) => ({ type: 'session_deleted', session_id: h.id, program_id: programId, payload: {} });
export const restoreEvent = (id, programId) => ({ type: 'session_restored', session_id: id, program_id: programId, payload: {} });

/** Where the sessions of the list are known: the ids of sessions with unsent events. */
export const waitingIds = (entries) => new Set(pendingEntries(entries).map((e) => e.event.session_id).filter(Boolean));
