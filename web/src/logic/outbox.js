// Outbox and sync state machine. Pure: no DOM, no fetch, no timers, `now` is always passed in.
// Entries live in the local store (IndexedDB) until the server confirms them. Nothing here ever
// deletes an entry the server has not accepted or recognised as a duplicate.
//
// Entry: { n, id, event, status: 'pending' | 'rejected', tries, lastCode, lastMessage, warning, addedAt }
//   n       = local arrival order (autoincrement key in the store); the queue is flushed in n order
//   status  = 'pending' until the server answers accepted/duplicate (then the entry is removed) or
//             rejected (then it stays here as status 'rejected', never resent, never dropped)

export const MAX_BATCH = 100;           // the API takes up to 500; smaller batches survive a weak link
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 5 * 60 * 1000;

/** Event time strictly increasing (the API folds events in (at, id) order and wants unique ms). */
export function nextEventMs(lastMs, nowMs) {
  return Math.max(nowMs, (lastMs || 0) + 1);
}

/** Give each draft ({type, session_id?, payload, program_id?}) an id and a strictly increasing `at`. */
export function stampEvents(drafts, lastMs, nowMs, newId) {
  const events = [];
  let last = lastMs || 0;
  for (const d of drafts) {
    last = nextEventMs(last, nowMs);
    const ev = { id: newId(), type: d.type, at: new Date(last).toISOString(), payload: d.payload || {} };
    if (d.session_id) ev.session_id = d.session_id;
    if (d.program_id) ev.program_id = d.program_id;
    events.push(ev);
  }
  return { events, lastMs: last };
}

export function newEntry(event, now) {
  return { id: event.id, event, status: 'pending', tries: 0, lastCode: null, lastMessage: null, warning: null, addedAt: now };
}

export function backoffMs(tries, rand = 0.5) {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, tries - 1));
  return Math.round(base * (0.75 + 0.5 * rand));
}

const byN = (a, b) => a.n - b.n;
export const pendingOf = (entries) => entries.filter((e) => e.status === 'pending').sort(byN);
export const rejectedOf = (entries) => entries.filter((e) => e.status === 'rejected').sort(byN);

/** The next request body: pending entries in order. `single` sends one at a time (after a whole-batch 4xx). */
export function planBatch(entries, { single = false, max = MAX_BATCH } = {}) {
  const pending = pendingOf(entries);
  return pending.slice(0, single ? 1 : max);
}

/**
 * What a fetch outcome means. `res` is null when the request threw (offline, timeout, DNS).
 * ok:    a JSON answer from the API
 * auth:  the login wall (forward-auth redirect, 401/403, or an HTML page where JSON should be): keep the queue
 * retry: the server or the link had a problem (5xx, 408, 429, network error): keep the queue, back off
 * bad:   the API itself said 400/413/422 with its JSON error body: a malformed event is in the batch, send singly
 *        to find it. Any other 4xx (404/405/410 from the edge, a WAF 400/413 with an HTML body) is not the
 *        API's verdict on an event, so it is 'retry': the queue stays and backs off.
 */
export function classifyResponse(res) {
  if (!res) return 'retry';
  const { status = 0, type = '', redirected = false, contentType = '' } = res;
  if (type === 'opaqueredirect' || type === 'opaque') return 'auth';
  if (status >= 300 && status < 400) return 'auth';
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 429 || status >= 500 || status === 0) return 'retry';
  if (status >= 400) return (status === 400 || status === 413 || status === 422) && /json/i.test(contentType) ? 'bad' : 'retry';
  if (redirected) return 'auth';
  if (!/json/i.test(contentType)) return 'auth';   // a 200 login page
  return 'ok';
}

/**
 * Apply the server's per-event results to the entries we sent.
 * Results are matched by event id, never by position. An event without a result, or with a status
 * we do not know, stays queued (retry): the safe default is never to drop.
 * Returns { removes: [n], updates: [{n, patch}], counts, retryAny, warnings: [{id, code}] }.
 */
export function applyResults(sent, results) {
  const byId = new Map((results || []).map((r) => [r.id, r]));
  const out = { removes: [], updates: [], counts: { accepted: 0, duplicate: 0, rejected: 0, retry: 0 }, retryAny: false, warnings: [] };
  for (const e of sent) {
    const r = byId.get(e.id);
    const status = r && r.status;
    if (status === 'accepted' || status === 'duplicate') {
      out.removes.push(e.n);
      out.counts[status]++;
      if (r.warning) out.warnings.push({ id: e.id, code: r.warning });
    } else if (status === 'rejected') {
      out.counts.rejected++;
      out.updates.push({ n: e.n, patch: { status: 'rejected', lastCode: r.code || 'rejected', lastMessage: r.message || '', tries: e.tries + 1 } });
    } else {
      out.counts.retry++;
      out.retryAny = true;
      out.updates.push({ n: e.n, patch: { tries: e.tries + 1, lastCode: (r && r.code) || 'no_result', lastMessage: (r && r.message) || '' } });
    }
  }
  return out;
}

/**
 * The whole batch got a 4xx. With several events: tell the engine to send them one at a time.
 * With a single event: that event is the malformed one; park it as rejected (kept, visible, never resent).
 */
export function applyBadBatch(sent, res) {
  if (sent.length > 1) return { singles: true, removes: [], updates: [] };
  const e = sent[0];
  return { singles: false, removes: [], updates: [{ n: e.n, patch: { status: 'rejected', lastCode: 'http_' + (res.status || 400), lastMessage: 'The server refused this event as malformed.', tries: e.tries + 1 } }] };
}

/** "Retry rejected": put every rejected entry back to pending (same events, same ids, so the server dedupes). */
export function requeueRejected(entries) {
  return { removes: [], updates: rejectedOf(entries).map((e) => ({ n: e.n, patch: { status: 'pending', tries: 0, lastCode: null, lastMessage: null } })) };
}

/** Engine-level wait before the next flush after a retry or a network failure. */
export function nextRetryDelay(failures, rand) {
  return backoffMs(Math.max(1, failures), rand);
}

/**
 * What the banner shows. `s` = { entries, auth, offline, syncing, error }.
 * The banner shows "N not synced" until the queue is empty; auth adds a "Sign in to sync" action.
 */
export function syncView(s) {
  const pending = pendingOf(s.entries || []).length;
  const rejected = rejectedOf(s.entries || []).length;
  if (pending === 0) return { kind: rejected ? 'rejected' : 'idle', pending, rejected, text: rejected ? `${rejected} rejected` : '', action: null, actionLabel: '' };
  const text = `${pending} not synced`;
  if (s.auth) return { kind: 'auth', pending, rejected, text, action: 'signin', actionLabel: 'Sign in to sync' };
  if (s.syncing) return { kind: 'syncing', pending, rejected, text, action: null, actionLabel: '' };
  return { kind: s.offline ? 'offline' : 'unsynced', pending, rejected, text, action: 'sync', actionLabel: 'Sync now' };
}
