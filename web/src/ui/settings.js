import { A, esc } from './common.js';
import { mmss } from '../logic/rest.js';
const EZ = () => window.EZ;

export function renderSettings(app, cover) {
  const s = (app.cache && app.cache.settings) || {};
  const v = app.syncView, rej = (v.entries || []).filter((e) => e.status === 'rejected');
  const ha = s.ha_hooks || {};
  const sz = cover ? 'cover' : null;
  const toggle = (name, on, label, meta) => `<div class="opt-row"><div style="display:flex;flex-direction:column"><span class="label">${label}</span><span class="meta muted">${meta}</span></div>${A(name, EZ().Chip({ label: on ? 'On' : 'Off', tap: true, selected: on, tone: on ? 'green' : 'muted' }))}</div>`;
  const off = s.second_buzz_offset_s == null ? 180 : s.second_buzz_offset_s;
  return `<div class="screen is-settings${app.bannerOn ? ' has-banner' : ''}"><div class="stack">` +
    `<div class="row">${A('popScreen', EZ().IconButton({ icon: 'back', label: 'Back', hideLabel: true, size: sz }), '')}<h1 class="title" style="margin:0">Settings</h1></div>` +
    `<section class="panel"><span class="caps muted">Sync</span><span class="body" data-sync-detail>${v.pending ? `${v.pending} not synced` : 'Everything is synced'}${v.lastError ? ` · ${esc(v.lastError)}` : ''}</span>` +
    A('syncNow', EZ().Button({ label: v.kind === 'auth' ? 'Sign in to sync' : 'Sync now', variant: 'secondary', size: sz, block: true }), v.kind === 'auth' ? ' data-signin="1"' : '') +
    (rej.length ? `<span class="caps muted">Rejected (kept on this phone)</span>${rej.map((e) => `<div class="rej"><span class="meta">${esc(e.event.type)} ${esc((e.event.payload && e.event.payload.slot) || '')}</span><br><span class="meta muted2">${esc(e.lastCode || '')} ${esc(e.lastMessage || '')}</span></div>`).join('')}` + A('retryRejected', EZ().Button({ label: 'Retry rejected', variant: 'secondary', size: sz, block: true })) : '') + '</section>' +
    `<section class="panel"><span class="caps muted">Rest and screen</span>` +
    toggle('toggleBuzz', s.rest_buzz !== false, 'Rest buzz', 'Vibrate at the rest target and again later') +
    `<div class="opt-row"><div style="display:flex;flex-direction:column"><span class="label">Second buzz</span><span class="meta muted">After the target</span></div><div data-a="offset" style="width:200px">${EZ().Stepper({ kind: 'reps', size: 'compact', value: mmss(off), unit: '', step: 30, label: 'Second buzz offset' })}</div></div>` +
    toggle('toggleAwake', s.keep_awake !== false, 'Keep screen awake', 'During a workout') + '</section>' +
    `<section class="panel"><span class="caps muted">Home Assistant</span>` +
    toggle('toggleHaStart', ha.start !== false, 'On start', 'Gym mode and "lifting" on the house dashboard') +
    toggle('toggleHaEnd', ha.end !== false, 'On finish', 'Turn gym mode off again') +
    toggle('toggleHaRest', ha.rest !== false, 'Rest over', 'Notify the next set and plates') +
    '<span class="meta muted2">Only sent when the server has the links set up.</span></section>' +
    `<section class="panel"><span class="caps muted">Data</span><a class="label" style="color:var(--ink)" href="api/v2/export" target="_blank" rel="noopener">Download export (JSON)</a><a class="label" style="color:var(--ink)" href="api/v2/export.csv" target="_blank" rel="noopener">Download export (CSV)</a></section>` +
    `<section class="panel"><span class="caps muted">App</span><span class="body" data-version>Version ${esc(app.version || '…')}</span>${app.updateWaiting ? '<span class="meta muted2">A newer version is ready. It applies the next time you open the app, never during a workout.</span>' : ''}</section>` +
    '</div></div>';
}
