import { A, esc } from './common.js';
import { summary } from '../logic/session.js';

const EZ = () => window.EZ;

/** Is the cached next session already used up (started or done here) and waiting for a sync to move on? */
export function nextIsStale(cache, lastStartedSeq) {
  return !!cache && lastStartedSeq != null && cache.next_session && cache.next_session.seq <= lastStartedSeq;
}

export function renderToday(app, cover, now) {
  const w = app.w, rx = app.cache && app.cache.next_session;
  const top = app.bannerOn ? (cover ? 48 : 40) : 0;
  let body;
  const lifts = (r) => r.lifts.map((l) => l.name).join(' + ');
  const blk = (r) => (r.block ? `${r.block.name}, week ${r.block.wave_number}` : '');
  if (w && !w.ended) {
    const sm = summary(w, now);
    body = `<span class="caps">In progress · ${sm.done + sm.skipped} of ${sm.sets} sets</span><span class="title">${esc(w.title)}</span>` +
      `<span class="meta muted2">${esc(lifts(w.rx))} · ${esc(blk(w.rx))}</span>` +
      A('resumeWorkout', EZ().Button({ label: 'Resume workout', icon: 'play', variant: 'primary', size: cover ? 'cover' : 'lg', block: true }));
  } else if (!rx) {
    body = `<span class="caps muted">No program loaded</span><span class="body muted2">Open ezgym once with a connection to load the first session. After that it works without one.</span>` +
      A('retryLoad', EZ().Button({ label: 'Try again', variant: 'secondary', size: cover ? 'cover' : 'lg', block: true }));
  } else if (nextIsStale(app.cache, app.lastStartedSeq)) {
    body = `<span class="caps muted">Saved</span><span class="title">Done for today</span><span class="body muted2">The next session loads after your last sets sync.</span>` +
      A('retryLoad', EZ().Button({ label: 'Check now', variant: 'secondary', size: cover ? 'cover' : 'lg', block: true }));
  } else {
    body = `<span class="caps muted">Next session</span><span class="title">${esc(rx.title)}</span><span class="meta muted2">${esc(lifts(rx))} · ${esc(blk(rx))}</span>` +
      (rx.pending_proposal_count ? `<span class="meta muted2">${rx.pending_proposal_count} proposal${rx.pending_proposal_count > 1 ? 's' : ''} to review in the full app</span>` : '') +
      A('start', EZ().Button({ label: 'Start workout', icon: 'play', variant: 'primary', size: cover ? 'cover' : 'lg', block: true }));
  }
  return `<div class="screen${app.bannerOn ? ' has-banner' : ''}"><div class="stack"><div class="row sp"><h1 class="title" style="margin:0">Today</h1>${A('openSettings', EZ().IconButton({ icon: 'gear', label: 'Settings', size: cover ? 'cover' : null }))}</div>` +
    `<section class="panel">${body}</section>` +
    (app.store && app.store.volatile ? '<p class="meta" style="color:var(--red);margin:0">This browser cannot keep data on the phone. Sets are only held until the page closes.</p>' : '') + '</div></div>';
}
