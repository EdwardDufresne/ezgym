// Small helpers shared by the screens. Screens return HTML strings built from the design system (window.EZ).
import { backLabel } from '../logic/back.js';
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const A = (name, inner, extra = '') => `<div data-a="${name}"${extra}>${inner}</div>`;
export const fmtW = (w) => String(Math.round(w * 100) / 100);
export const EZ = () => window.EZ;

export function syncBanner(v, cover) {
  if (v.kind === 'idle') return '';
  const label = v.kind === 'rejected' ? `${v.rejected} rejected` : v.text;
  const act = v.kind === 'auth' ? 'signin' : v.kind === 'rejected' ? 'openSettings' : (v.action === 'sync' ? 'syncNow' : '');
  const tag = act ? 'button type="button"' : 'div';
  const close = act ? 'button' : 'div';
  const sub = v.kind === 'auth' ? '' : v.kind === 'offline' ? '<span class="meta">Offline</span>' : v.kind === 'syncing' ? '<span class="meta">Syncing</span>' : v.kind === 'rejected' ? '<span class="meta">Kept on this phone</span>' : '';
  const action = v.actionLabel ? `<span class="act label">${esc(v.actionLabel)}</span>` : '';
  return `<${tag} class="banner is-${v.kind}" data-a="${act || 'none'}" role="status"><b class="label" data-sync-text>${esc(label)}</b>${sub}${action}</${close}>`;
}

/** The sync state on the workout screen, where a full-width banner would not fit: a small pill over the gap at the top of the ring. */
export function syncPill(v) {
  if (v.kind === 'idle') return '';
  const label = v.kind === 'auth' ? 'Sign in to sync' : v.kind === 'rejected' ? `${v.rejected} rejected` : v.text;
  const act = v.kind === 'auth' ? 'signin' : v.kind === 'rejected' ? 'none' : 'syncNow';
  return `<button type="button" class="sync-pill is-${v.kind}" data-a="${act}" data-sync-text><span class="caps">${esc(label)}</span></button>`;
}

/** The sync state in words ("4 not synced", "Sign in to sync", "2 rejected"), or '' when there is nothing to say. */
export const syncWords = (v) => (v.kind === 'idle' ? '' : v.kind === 'auth' ? 'Sign in to sync' : v.kind === 'rejected' ? `${v.rejected} rejected` : v.text);
/** The sync pill's quiet stand-in while a rest chip owns the slot the pill normally sits in: a small round count (a "!" for sign-in / rejected),
 *  not a control (the pill and its tap come back once the rest is over; the open screen's header says the same in words). `style` places it. */
export function syncBadge(v, style) {
  if (v.kind === 'idle') return '';
  const n = v.kind === 'auth' || v.kind === 'rejected' ? '!' : String(v.pending);
  return `<span class="sync-dot is-${v.kind}" data-sync-dot role="img" aria-label="${esc(syncWords(v))}" style="${style}">${n}</span>`;
}

/** The one header-button style (design system: Button, "Header actions"): a dark secondary pill with an icon and a label, 48 px open / 72 px cover.
 *  Delete session passes variant 'destructive' (red outline); nothing in a header is ghost, chalk or icon-only. */
export const hdrBtn = (action, label, icon, cover, variant = 'secondary', extra = '') => A(action, EZ().Button({ label, icon, variant, size: cover ? 'cover' : null }), extra);
/** What the Back button should say: the screen on top of the nav stack (where popScreen goes), or the fallback when the stack is empty. */
export const backName = (app, fallback = 'today') => backLabel((app && app.nav && app.nav.length ? app.nav[app.nav.length - 1] : fallback));
/** An empty or could-not-load state: the design system's EmptyState card. `attrs` carries a data- hook for tests. */
export const emptyCard = (icon, title, body, o = {}) => EZ().EmptyState({ icon, title, body, size: o.compact ? 'compact' : null, attrs: o.attrs });

/** The cover's Back: bottom-left, in the zone beside the cameras. Every cover sub-screen uses it (History detail, Program, Settings, Paper copy), so Back is always in one place. */
export const coverBack = (app, label = backName(app)) => `<div class="abs band${app && app.dialog ? ' dis' : ''}" style="left:12px;top:421px;width:194px;height:132px;display:flex">` +
  `<div data-a="popScreen" style="flex:1">${EZ().Button({ label, icon: 'back', variant: 'secondary', size: 'cover' })}</div></div>`;
