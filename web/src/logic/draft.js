// Draft recovery: the in-progress workout is saved to IndexedDB on every action. After the tab is
// killed, reopening restores the same card, set, draft numbers and rest timer.
// Pure: validates what was saved and decides which screen to open.
import { STATE_VERSION, firstOpen, isActive } from './session.js';
import { restView } from './rest.js';

/** Returns { w, repaired: [..] } or { w: null, reason } when the saved record cannot be used. */
export function restoreWorkout(saved) {
  if (!saved || typeof saved !== 'object') return { w: null, reason: 'none' };
  if (saved.v !== STATE_VERSION) return { w: null, reason: 'version' };
  if (!saved.rx || !Array.isArray(saved.cards) || !saved.cards.length || !saved.sessionId) return { w: null, reason: 'shape' };
  for (const c of saved.cards) if (!c || !Array.isArray(c.steps) || !c.steps.length || typeof c.log !== 'object' || c.log === null) return { w: null, reason: 'shape' };
  const w = JSON.parse(JSON.stringify(saved));
  const repaired = [];
  for (const c of w.cards) {
    if (!Number.isInteger(c.cur) || c.cur < 0 || c.cur >= c.steps.length) { c.cur = Math.max(0, firstOpen(c)); repaired.push('cur'); }
    if (!c.draft || typeof c.draft.reps !== 'number') {
      const s = c.steps[c.cur], lg = c.log[s.id];
      c.draft = lg && lg.status !== 'skipped' ? { weight: lg.weight, reps: lg.reps } : { weight: s.weight ?? s.startWeight ?? null, reps: s.reps };
      repaired.push('draft');
    }
  }
  if (!Number.isInteger(w.focus) || w.focus < 0 || w.focus > w.cards.length) { w.focus = 0; repaired.push('focus'); }
  if (w.screen !== 'ring' && w.screen !== 'cards') { w.screen = 'cards'; repaired.push('screen'); }
  if (w.screen === 'ring' && w.focus >= w.cards.length) { w.screen = 'cards'; repaired.push('screen'); }   // the ring has no card to draw on the Add accessory slot
  if (w.rest && (typeof w.rest.startedAt !== 'number' || typeof w.rest.target !== 'number')) { w.rest = null; repaired.push('rest'); }
  if (!w.accW || typeof w.accW !== 'object') w.accW = {};
  if (!Array.isArray(w.catalog)) w.catalog = [];
  return { w, repaired: [...new Set(repaired)] };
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
