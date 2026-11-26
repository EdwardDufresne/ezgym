// Service worker registration and the update gate. The new worker waits; it is told to take over only
// at a launch or foreground return with no workout in progress (logic/update-gate.js decides).
import { decideUpdate, shouldReloadOnControllerChange } from './logic/update-gate.js';

export async function setupUpdates({ workoutActive, onState, win = window }) {
  const sw = win.navigator.serviceWorker;
  if (!sw) return { supported: false };
  const hadController = !!sw.controller;
  let appliedByUs = false, reg = null;
  const hasWaiting = () => !!(reg && reg.waiting);

  async function check(moment) {
    const active = await workoutActive();
    const d = decideUpdate({ hasWaiting: hasWaiting(), workoutActive: active, moment });
    if (d === 'apply') { appliedByUs = true; reg.waiting.postMessage({ type: 'SKIP_WAITING' }); }
    onState({ waiting: hasWaiting() && d !== 'apply' });
    return d;
  }

  sw.addEventListener('controllerchange', async () => {
    if (shouldReloadOnControllerChange({ hadController, workoutActive: await workoutActive(), appliedByUs })) win.location.reload();
    else onState({ waiting: hasWaiting() });
  });

  reg = await sw.register('sw.js', { scope: './' });
  reg.addEventListener('updatefound', () => {
    const nw = reg.installing;
    if (nw) nw.addEventListener('statechange', () => { if (nw.state === 'installed') check('idle'); });
  });
  await check('launch');
  win.document.addEventListener('visibilitychange', async () => {
    if (win.document.visibilityState !== 'visible') return;
    try { await reg.update(); } catch { /* offline */ }
    check('foreground');
  });
  return { supported: true, reg, check, version: () => askVersion(sw) };
}

export function askVersion(sw) {
  return new Promise((resolve) => {
    const target = sw.controller;
    if (!target) return resolve(null);
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data && e.data.version);
    target.postMessage({ type: 'VERSION' }, [ch.port2]);
    setTimeout(() => resolve(null), 1500);
  });
}
