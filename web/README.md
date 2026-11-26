# ezgym web (chunk 3: the app shell)

Static files, native ES modules, no build step. Served from one origin together with the API (`/api/v2`).
Spec: `docs/spec-v2.md` ("App decisions"), events: `docs/api-v2.md`.

## Run locally
```bash
cd api && DATABASE_PATH=/tmp/ezgym-dev.db .venv/bin/uvicorn app.main:app --port 8000   # the real API
node web/tools/dev_server.cjs                                                            # http://localhost:8080
```
Open it at `http://localhost:8080` (service workers need localhost or https). Resize the window to 411x964 (open phone) or 480x565 (cover screen, under 700 px tall); the layout switches on viewport height.

## Tests
```bash
node --test web/test/*.test.mjs        # pure logic + shell consistency (no browser, no deps)
node --test web/e2e/smoke.test.cjs     # Chromium (Playwright) against a temp-DB uvicorn; SHOTS=<dir> saves screenshots
```
The e2e test serves a temp copy of `web/` (so it can ship a "new version" mid-test) behind a tiny server with a login-wall switch.

## After changing anything the app loads
1. `python3 web/tools/sync_design_system.py` only if `docs/design/design-system` changed (writes `web/ds/`).
2. `node web/tools/stamp.mjs` always. It hashes every file listed in `PRECACHE` in `sw.js` and writes the version into `sw.js` and `src/version.js`; the node tests fail if it is stale. A new file the app loads must also be added to `PRECACHE` (a test checks that every import is listed, so the app cannot break offline).

## Layout
| Path | What |
|---|---|
| `index.html`, `manifest.json`, `icons/` | shell (fullscreen display; regenerate icons with `node web/tools/make_icons.cjs`) |
| `sw.js` | versioned shell cache (cache-first), API GETs network-first with cached fallback, POSTs never touched |
| `src/logic/` | pure rules: `outbox.js` (sync state machine), `session.js` (workout reducer), `rest.js` (timer, buzz), `draft.js` (recovery), `update-gate.js`, `back.js` |
| `src/store.js`, `sync.js`, `api.js` | IndexedDB (kv + outbox), the sync engine, fetch wrappers |
| `src/platform.js`, `update.js` | wake lock, vibrate, Android back trap; service worker registration and the update gate |
| `src/ui/` | screens as HTML strings built from `window.EZ` (design system in `ds/`) |

## How the safety rules are met
- **Every set is saved the moment it is logged.** One IndexedDB transaction writes the workout state and appends the event to the outbox (`store.commit`), so they cannot disagree after a crash. Events get a client UUID and a strictly increasing `at`.
- **Sync** (`src/sync.js` over `logic/outbox.js`): batches in order; per event `accepted`/`duplicate` leave the queue, `retry` stays and backs off (2 s doubling to 5 min), `rejected` is parked in the outbox (visible in Settings, never resent, never dropped). Outage, 5xx: queue kept. A redirect to login (opaque redirect, 401/403, a 200 that is not JSON) is "not synced": queue kept, banner says "N not synced" with "Sign in to sync", which does a full-page navigation to `./?signin=...` (the service worker lets that one navigation reach the network so forward-auth runs and returns). A whole-batch 4xx is bisected to find the malformed event, which is then parked, not dropped.
- **Updates**: a new service worker installs and waits (no `skipWaiting` at install, no reload from the worker). The page applies it only at a launch or foreground return with no workout active (`decideUpdate`). A waiting worker also takes over when the last tab closes (browser rule), so the worker keeps serving a workout in progress the shell version it started on (`shellVersion` in IndexedDB) until it ends. Never a reload mid-workout.
- **Draft recovery**: the workout (cursor, draft numbers, rest start time) is saved on every action; reopening lands on the same set with the same rest timer, because the timer stores timestamps, not counters.
- **Wake lock** is re-requested on every `visibilitychange` to visible. **Rest buzz** (`navigator.vibrate`) at the target and at target + offset (Settings, default 3:00); a buzz that fell due while the phone slept is marked handled, not fired late.
- **Android back**: a history trap; dialogs close first, a workout asks "Leave the workout?", sub-screens pop, only Today asks "Close ezgym?" and only that confirm leaves the page.

## Not in this chunk
History, Program, Settings > plates/program/rest targets, the card deck, AUX/+Set, swap/add accessory, proposals review, charts (later chunks, ported from `prototypes/workout`). The workout screen is a single linear flow (ring for the current lift) rather than the prototype's card deck. Deploy (compose service, Traefik, forward-auth exemptions for manifest/icons) is chunk 5.
