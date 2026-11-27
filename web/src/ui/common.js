// Small helpers shared by the screens. Screens return HTML strings built from the design system (window.EZ).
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
