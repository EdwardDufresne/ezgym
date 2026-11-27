// Service worker update gate. Pure.
// A new service worker installs in the background and waits. It may only take over when no
// workout is in progress, and only at a launch (or when the app comes back to the foreground):
// never at End, never mid-workout, never as a surprise reload on Today.

/**
 * `workoutActive` means a workout is on screen or in progress: true while app.w exists, including the Complete
 * summary after End (the page is not idle until the person leaves it).
 * @param {{hasWaiting: boolean, workoutActive: boolean, moment: 'launch'|'foreground'|'idle'|'workout-ended'}} s
 * @returns {'none'|'wait'|'apply'}
 */
export function decideUpdate({ hasWaiting, workoutActive, moment }) {
  if (!hasWaiting) return 'none';
  if (workoutActive) return 'wait';
  return moment === 'launch' || moment === 'foreground' ? 'apply' : 'wait';
}

/** A controller change reloads the page only if it is safe: a workout may have started since the decision. */
export function shouldReloadOnControllerChange({ hadController, workoutActive, appliedByUs }) {
  if (!hadController) return false;      // first install: the page is already the new version
  if (workoutActive) return false;       // never reload mid-workout, whatever activated the worker
  return !!appliedByUs;                  // an update we asked for; otherwise leave the page alone until next launch
}
