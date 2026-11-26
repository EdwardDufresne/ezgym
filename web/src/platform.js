// Browser features the workout leans on. Each is a no-op where the platform lacks it.

/** Wake lock held while a workout is open. The browser releases it on every fold/unfold or app switch, so re-request on every return to visible. */
export function createWakeLock({ wanted, nav = navigator, doc = document }) {
  let sentinel = null, gen = 0;
  async function acquire() {
    const my = ++gen;
    try {
      if (sentinel) { const old = sentinel; sentinel = null; old.release().catch(() => {}); }
      if (!wanted() || doc.visibilityState !== 'visible' || !nav.wakeLock) return;
      const s = await nav.wakeLock.request('screen');
      if (my !== gen) { s.release().catch(() => {}); return; }
      sentinel = s;
      s.addEventListener('release', () => { if (sentinel === s) sentinel = null; });
    } catch { /* denied or unsupported: the screen may sleep, the workout still works */ }
  }
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') acquire(); });
  return { acquire, release() { gen++; if (sentinel) { sentinel.release().catch(() => {}); sentinel = null; } }, held: () => !!sentinel };
}

export function vibrate(pattern, nav = navigator) {
  try { if (nav.vibrate) nav.vibrate(pattern); } catch { /* ignore */ }
}

/**
 * Android back trap. The page owns two history entries (root + trap). Every back press pops the trap,
 * we push it again and run `onBack`, so the system back button can never leave the page by itself.
 * close() is the only exit: it is called after the Today confirm, and walks back past both entries.
 */
export function installBackTrap({ onBack, win = window }) {
  let leaving = false;
  win.history.replaceState({ ez: 'root' }, '');
  win.history.pushState({ ez: 'trap' }, '');
  win.addEventListener('popstate', () => {
    if (leaving) return;
    win.history.pushState({ ez: 'trap' }, '');
    onBack();
  });
  return { close() { leaving = true; win.history.go(-2); } };
}
