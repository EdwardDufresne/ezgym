// Android back routing. Pure. The page keeps a history "trap" entry so the system back button always
// lands in our popstate handler; this decides what it does. It never closes the app silently: only
// the root (Today) can close, and only after a confirm.

/**
 * @param {{dialog: string|null, sheet: string|null, view: string, editing: boolean, navDepth: number, workoutActive: boolean}} s
 * view: 'today' | 'workout' | 'complete' | 'settings' | (any sub-screen)
 * @returns {{type: string, [k: string]: any}}
 */
export function routeBack(s) {
  if (s.dialog) return { type: 'closeDialog' };
  if (s.sheet) return { type: 'closeSheet' };
  if (s.view === 'workout') return s.editing ? { type: 'cancelEdit' } : { type: 'ask', dialog: 'leaveWorkout' };
  if (s.view === 'complete') return { type: 'ask', dialog: 'leaveComplete' };
  if (s.navDepth > 0) return { type: 'pop' };
  if (s.view !== 'today') return { type: 'tab', to: 'today' };
  return { type: 'ask', dialog: 'exitApp' };
}

/** Only this action may leave the page, and only from the Today root. */
export function mayClose(action, view) {
  return action === 'exitApp' && view === 'today';
}
