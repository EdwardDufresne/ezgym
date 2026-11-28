// Android back routing. Pure. The page keeps a history "trap" entry so the system back button always
// lands in our popstate handler; this decides what it does. It never closes the app silently:
//   sheet/dialog  -> close it (More -> the 3 best first)
//   ring editing  -> cancel the correction
//   ring          -> ask "Back to the cards?" (the lift is saved where it is)
//   cards         -> ask "Leave the workout?" (to Today, the workout stays in progress)
//   complete      -> ask
//   history set being corrected -> cancel the correction (before the sub-screen pops)
//   inline detail -> collapse it (an opened session row, the cover's Maxes list)
//   sub-screen    -> pop;  tab root -> Today;  only Today (the root) may close, after a confirm.

/**
 * @param {{dialog: string|null, sheet: string|null, sheetMore: boolean, view: string, screen: string, editing: boolean, hdEdit?: boolean, navDepth: number, inline?: boolean}} s
 * view: 'today' | 'history' | 'historyDetail' | 'deleted' | 'program' | 'programBlock' | 'programLift' | 'workout' | 'complete' | 'settings'
 */
export function routeBack(s) {
  if (s.dialog) return { type: 'closeDialog' };
  if (s.sheet) return s.sheetMore && s.sheet === 'swap' ? { type: 'pickBack' } : { type: 'closeSheet' };
  if (s.view === 'workout') {
    if (s.screen === 'ring') return s.editing ? { type: 'cancelEdit' } : { type: 'ask', dialog: 'leaveRing' };
    return { type: 'ask', dialog: 'leaveWorkout' };
  }
  if (s.view === 'complete') return { type: 'ask', dialog: 'leaveComplete' };
  if (s.view === 'historyDetail' && s.hdEdit) return { type: 'cancelHdEdit' };
  if (s.inline) return { type: 'collapse' };
  if (s.navDepth > 0) return { type: 'pop' };
  if (s.view !== 'today') return { type: 'tab', to: 'today' };
  return { type: 'ask', dialog: 'exitApp' };
}

/** The name of the screen a Back button returns to, so the button says where it goes ("Today", "History") instead of "Back". `view` is the top of app.nav. */
const BACK_NAMES = { today: 'Today', history: 'History', program: 'Program', historyDetail: 'Session', deleted: 'Recently deleted', programBlock: 'Block', programLift: 'Lift', settings: 'Settings', print: 'Paper copy', workout: 'Workout', complete: 'Summary' };
export function backLabel(view) { return BACK_NAMES[view] || 'Back'; }

/** Only this action may leave the page, and only from the Today root. */
export function mayClose(action, view) {
  return action === 'exitApp' && view === 'today';
}
