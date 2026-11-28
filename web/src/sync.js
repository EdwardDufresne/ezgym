// Sync engine: flushes the outbox to POST /events in order, with retry and backoff.
// All I/O is injected (store, send, schedule), so the same code runs under node --test.
//
// Rules: events are only ever removed once the server says accepted or duplicate. A login redirect,
// an outage or a 5xx keeps the queue untouched. `rejected` events are parked and visible; only the person's "Retry rejected" re-queues them.
import { planBatch, classifyResponse, applyResults, applyBadBatch, nextRetryDelay, syncView, pendingOf, requeueRejected } from './logic/outbox.js';

export function createEngine({ store, send, onRefresh, schedule = (fn, ms) => setTimeout(fn, ms), cancel = (t) => clearTimeout(t), random = Math.random, onChange = () => {} }) {
  const st = { auth: false, offline: false, syncing: false, failures: 0, lastError: '', entries: [], single: false, warnings: [], sent: [] };
  let inflight = null, timer = null, again = false;

  const view = () => syncView(st);
  // `sent`: accepted by the server but not yet refreshed from it. The screens keep laying these over the cached data so a
  // correction or delete never flickers back to the old values between the ack and the refreshed GET.
  const emit = () => onChange({ ...view(), entries: st.entries, sent: st.sent, warnings: st.warnings, lastError: st.lastError });

  async function reload() { st.entries = await store.outbox(); }

  function arm(ms) {
    if (timer) cancel(timer);
    timer = schedule(() => { timer = null; flush(); }, ms);
  }

  async function run() {
    await reload();
    st.syncing = true; emit();
    try {
      for (let guard = 0; guard < 1000; guard++) {
        const batch = planBatch(st.entries, { single: st.single });
        if (!batch.length) { st.failures = 0; st.auth = false; st.single = false; st.lastError = ''; break; }
        const { res, json } = await send(batch.map((e) => e.event));
        const cls = classifyResponse(res);
        if (cls === 'auth') { st.auth = true; st.offline = false; st.lastError = 'Sign in to sync'; break; }
        if (cls === 'retry') { st.auth = false; st.offline = !res; st.failures++; st.lastError = res ? `Server error ${res.status}` : 'Offline'; arm(nextRetryDelay(st.failures, random())); break; }
        st.auth = false; st.offline = false;
        if (cls === 'bad') {
          const r = applyBadBatch(batch, res);
          if (r.updates.length) await store.outboxApply(r);
          st.single = r.singles; await reload(); continue;
        }
        const r = applyResults(batch, json && json.results);
        await store.outboxApply(r);
        for (const e of batch) if (r.removes.includes(e.n)) st.sent.push(e);
        st.warnings = st.warnings.concat(r.warnings);
        st.single = false;
        await reload();
        if (r.retryAny) { st.failures++; st.lastError = 'Waiting on the server'; arm(nextRetryDelay(st.failures, random())); break; }
        st.failures = 0;
      }
    } finally {
      st.syncing = false; await reload(); emit();
    }
    if (pendingOf(st.entries).length === 0 && !st.auth) {
      if (!onRefresh) { st.sent = []; emit(); }
      else { try { await onRefresh(); st.sent = []; emit(); } catch { /* the cached state stays, and so does the overlay of what was sent */ } }
    }
  }

  /** Single-flight: a call while a flush runs schedules exactly one more pass. */
  function flush() {
    if (inflight) { again = true; return inflight; }
    inflight = run().finally(() => { inflight = null; if (again) { again = false; flush(); } });
    return inflight;
  }

  return {
    flush,
    kick() { return flush(); },
    async refreshView() { await reload(); emit(); },
    getView: () => ({ ...view(), entries: st.entries, sent: st.sent, warnings: st.warnings, lastError: st.lastError }),
    async retryRejected() {
      await reload();
      const r = requeueRejected(st.entries);
      if (r.updates.length) await store.outboxApply(r);
      st.single = false; await reload(); emit();
      return flush();
    },
    markAuth(v) { st.auth = v; emit(); },
    isIdle: () => !inflight,
  };
}
