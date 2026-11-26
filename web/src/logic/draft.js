// Draft recovery: the in-progress workout is saved to IndexedDB on every action. After the tab is
// killed, reopening restores the same set, the same draft numbers and the same rest timer.
// Pure: validates what was saved and decides which screen to open.
import { STATE_VERSION, buildSteps, firstOpen, isActive } from './session.js';
import { restView } from './rest.js';

/** Returns { w, repaired: [..] } or { w: null, reason } when the saved record cannot be used. */
export function restoreWorkout(saved) {
  if (!saved || typeof saved !== 'object') return { w: null, reason: 'none' };
  if (saved.v !== STATE_VERSION) return { w: null, reason: 'version' };
  if (!saved.rx || !Array.isArray(saved.rx.lifts) || !saved.sessionId || typeof saved.log !== 'object' || saved.log === null) return { w: null, reason: 'shape' };
  const steps = buildSteps(saved.rx);
  if (!steps.length) return { w: null, reason: 'empty' };
  const w = JSON.parse(JSON.stringify(saved));
  const repaired = [];
  if (!Number.isInteger(w.cur) || w.cur < 0 || w.cur >= steps.length) { w.cur = Math.max(0, firstOpen(w)); repaired.push('cur'); }
  if (!w.draft || typeof w.draft.reps !== 'number') {
    const s = steps[w.cur], lg = w.log[s.slot];
    w.draft = lg && lg.status !== 'skipped' ? { weight: lg.weight, reps: lg.reps } : { weight: s.weight, reps: s.reps };
    repaired.push('draft');
  }
  if (w.rest && (typeof w.rest.startedAt !== 'number' || typeof w.rest.target !== 'number')) { w.rest = null; repaired.push('rest'); }
  return { w, repaired };
}

/** The screen to open at launch: straight back into the workout if that is where it was left. */
export function initialView(w) {
  if (!isActive(w)) return 'today';
  return w.view === 'workout' ? 'workout' : 'today';
}

/** What the screen needs to show the same rest timer after a restore. */
export function restAfterRestore(w, now) {
  return restView(w.rest, now);
}
