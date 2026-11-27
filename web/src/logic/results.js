// Workout complete: what the session did, computed on the phone from the card logs (so it works offline).
// The server alone derives proposals; offline this screen says "Proposals after sync".
import { isWarm, epley } from './session.js';

export const e1rm = (weight, reps) => Math.round(epley(weight, reps));

/** The best e1RM per lift in past sessions (server /history top_sets), skipping the session just done. */
export function bestE1rm(history, lift, exceptSessionId) {
  let best = 0;
  for (const h of history || []) {
    if (h.id === exceptSessionId || h.status === 'deleted') continue;
    for (const t of h.top_sets || []) if (t.lift === lift && t.e1rm) best = Math.max(best, t.e1rm);
  }
  return Math.round(best);
}

/**
 * One result per main lift: its AMRAP set when it has one (beat N), else its last work set.
 * state: beat | matched | missed | under | skipped | done (no target to beat)
 */
export function liftResults(w, history) {
  const out = [];
  for (const c of w.cards) {
    if (!c.main) continue;
    const works = c.steps.filter((s) => s.kind === 'work' && !s.aux);
    const top = works.find((s) => s.amrap) || works[works.length - 1];
    if (!top) continue;
    const lg = c.log[top.id];
    const r = { lift: c.key, name: c.name, amrap: top.amrap, label: top.amrapText || '', beat: top.reps, min: top.reps, state: 'skipped' };
    if (lg && lg.status !== 'skipped') {
      const weight = lg.weight ?? top.weight;
      r.weight = weight; r.reps = lg.reps; r.e1rm = e1rm(weight, lg.reps);
      r.best = bestE1rm(history, c.key, w.sessionId);
      r.pr = r.best > 0 && r.e1rm > r.best;
      r.state = !top.amrap ? 'done' : lg.reps > top.reps ? 'beat' : lg.reps < top.reps ? 'missed' : 'matched';
    }
    out.push(r);
  }
  return out;
}

/** Sets that were never done, per card (warm-ups and AUX sets do not count). */
export function skippedSets(w) {
  const out = [];
  for (const c of w.cards) {
    const labels = c.steps.filter((s) => !isWarm(s) && !s.aux && (!c.log[s.id] || c.log[s.id].status === 'skipped')).map((s) => s.label);
    if (labels.length) out.push({ name: c.name, labels });
  }
  return out;
}

export function resultLine(r) {
  switch (r.state) {
    case 'beat': return `Beat ${r.beat} · +${r.reps - r.beat}`;
    case 'matched': return `Matched ${r.beat}`;
    case 'missed': return `Missed · below ${r.min}`;
    case 'skipped': return 'Skipped';
    default: return '';
  }
}

/** The proposals line: only the server derives them, so while events are unsent it says so. */
export function proposalsLine({ pending, serverProposals }) {
  if (pending > 0) return 'Proposals after sync';
  const n = serverProposals || 0;
  return n ? `${n} proposal${n > 1 ? 's' : ''} to review on Today` : 'No new proposals';
}
