// Network access for the page. One place that turns fetch outcomes into the shape classifyResponse() reads.
// redirect: 'manual' is essential: forward-auth answers an expired login with a cross-origin 302, and a
// followed redirect would surface as an opaque TypeError, indistinguishable from being offline.
export const API = new URL('api/v2/', globalThis.document ? document.baseURI : 'http://localhost/').href;

async function call(path, { method = 'GET', body, timeoutMs = 15000, fresh = false, fetchFn = globalThis.fetch.bind(globalThis) } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchFn(API + path, {
      method, credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal: ctl.signal,
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...(fresh ? { 'x-ezgym-fresh': '1' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const contentType = r.headers.get('content-type') || '';
    const res = { status: r.status, type: r.type, redirected: r.redirected, contentType };
    let json = null;
    if (r.type !== 'opaqueredirect' && /json/i.test(contentType)) { try { json = await r.json(); } catch { json = null; } }
    return { res, json };
  } catch {
    return { res: null, json: null };
  } finally {
    clearTimeout(timer);
  }
}

export const postEvents = (events, opts) => call('events', { ...opts, method: 'POST', body: { events } });
// `fresh`: the service worker must not answer from its cache (it normally does after 3.5 s on a slow link)
export const getState = (opts) => call('state', opts);
export const getHistory = (opts) => call('history?limit=60&include_deleted=true', opts);
export const getHistoryDetail = (id, opts) => call('history/' + encodeURIComponent(id), opts);
export const getProgramBlock = (key, cycle, opts) => call(`program/blocks/${encodeURIComponent(key)}${cycle == null ? '' : '?macro_cycle=' + cycle}`, opts);
export const getProgramLift = (lift, opts) => call(`program/lifts/${encodeURIComponent(lift)}`, opts);
