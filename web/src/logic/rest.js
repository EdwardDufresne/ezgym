// Rest timer: absolute timestamps only, so a killed and reopened tab shows the same timer. Pure.

export function newRest({ now, target, after }) {
  return { startedAt: now, pausedAt: null, pausedMs: 0, target, after: after || '', buzzes: 0 };
}

export function elapsedS(rest, now) {
  if (!rest) return 0;
  return Math.max(0, Math.floor(((rest.pausedAt || now) - rest.startedAt - rest.pausedMs) / 1000));
}

export function restView(rest, now) {
  if (!rest) return null;
  const elapsed = elapsedS(rest, now);
  return { elapsed, target: rest.target, paused: !!rest.pausedAt, over: elapsed > rest.target };
}

export function pauseRest(rest, now) { return rest && !rest.pausedAt ? { ...rest, pausedAt: now } : rest; }
export function resumeRest(rest, now) { return rest && rest.pausedAt ? { ...rest, pausedMs: rest.pausedMs + (now - rest.pausedAt), pausedAt: null } : rest; }

/** Seconds at which buzz k (0 = target, 1 = target + offset) is due. */
export function buzzAtS(rest, offsetS, k) { return rest.target + (k === 0 ? 0 : offsetS); }

/**
 * Which buzz to fire now. Buzzes go off at the target and at target + offset (settings, default 3:00).
 * `rest.buzzes` counts the ones already handled (fired or deliberately skipped). A buzz that fell due
 * more than STALE_MS ago (the tab was dead or the phone asleep) is marked handled without firing:
 * a buzz a minute late is noise. Returns { fire: bool, buzzes: newCount } (buzzes === rest.buzzes: nothing due).
 */
export const STALE_MS = 4000;
export function buzzDue(rest, now, { enabled = true, offsetS = 180 } = {}) {
  if (!rest || rest.pausedAt) return { fire: false, buzzes: rest ? rest.buzzes : 0 };
  const elapsedMs = Math.max(0, now - rest.startedAt - rest.pausedMs);
  let handled = rest.buzzes, fire = false;
  for (let k = handled; k < 2; k++) {
    const dueMs = buzzAtS(rest, offsetS, k) * 1000;
    if (elapsedMs < dueMs) break;
    handled = k + 1;
    if (enabled && elapsedMs - dueMs <= STALE_MS) fire = true;
  }
  return { fire, buzzes: handled };
}

/** True when the target (buzz 0) came due just now (within STALE_MS), not while the tab was dead: a stale one is not a real moment. */
export function targetOnTime(rest, now) {
  if (!rest || rest.pausedAt) return false;
  const lateMs = Math.max(0, now - rest.startedAt - rest.pausedMs) - rest.target * 1000;
  return lateMs >= 0 && lateMs <= STALE_MS;
}

export const BUZZ_PATTERNS = [[400], [300, 120, 300]];
export function mmss(t) { const s = Math.max(0, Math.floor(t)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
