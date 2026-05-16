# Phase 4: Data Resilience & Offline — Context

**Gathered:** 2026-05-15
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 4 adds offline-first reliability on top of the completed Phases 1-3 app. It delivers:

- Service worker caching of the app shell (index.html, manifest.json, static assets) with auto-update on deploy
- Write queue (`pendingWrites` in localStorage) for failed POST/PUT requests, with FIFO flush on reconnect
- Connectivity detection via polling `/api/v1/health` every 10 seconds
- Graceful offline state: no crashes, offline banner while queue is non-empty
- Workout draft mirrored to localStorage in real-time (key: `workoutDraft`) with 24h recovery window
- Draft recovery modal on app load when stale draft detected
- Persistent error banner when a queued write is rejected by the server (non-network failure)

No new workout features, no new API endpoints, no new screens. Pure resilience layer on top of existing UI and API.

</domain>

<decisions>
## Implementation Decisions

### Service Worker Update Strategy

- **D-01:** Use `skipWaiting` + `clients.claim` for immediate SW update on deploy. The new SW takes over all open clients as soon as it installs. Any active workout tab reloads — the workout draft recovery (DATA-11/12) handles state restoration. As a solo personal app with rare deploys, auto-update is preferred over "stuck on old version" risk.

### Failed Write Handling

- **D-02:** `pendingWrites` queue flushes FIFO on reconnect. If a write fails with a network error (not a server error), flush stops and the app waits for the next health poll cycle (10 seconds). No exponential backoff. On next successful health check, flush resumes from where it left off.
- **D-03:** If a queued write fails with a permanent server error (4xx/5xx response — not a network failure), flush pauses and a persistent error banner appears: "1 write could not be synced — tap to view." Tapping shows the failed request details (endpoint + timestamp). Queue does not continue until user acknowledges. Silent data loss is not acceptable for a workout log.
- **D-04:** Transient vs permanent distinction: `TypeError` / no response = network error → wait for next poll. HTTP 4xx/5xx response received = server error → pause + alert.

### Connectivity Polling

- **D-05:** Poll `/api/v1/health` every 10 seconds. Polling pauses when `document.visibilityState === 'hidden'` (tab backgrounded/hidden) and resumes on `visibilitychange` event. This matches ROADMAP success criteria #5.
- **D-06:** No exponential backoff on polling interval — simple fixed 10-second cycle throughout.

### Draft Recovery UI

- **D-07:** Draft recovery uses a blocking modal overlay. On app load, if a draft exists started within the last 24 hours, the modal appears before home screen content is interactive. It shows: lift name, day, and time elapsed (e.g., "Unfinished Day 1 · Squat — 2h ago").
- **D-08:** Modal has two buttons: "Resume" (primary, accent blue) and "Yes, discard" (secondary, destructive). Two-word confirm label prevents accidental discard. No "cancel" — user must choose one.
- **D-09:** "Resume" navigates to workout screen with draft state restored (all logged sets, section states, timer state). "Yes, discard" clears `workoutDraft` from localStorage and shows home screen normally.
- **D-10:** Drafts older than 24 hours are silently deleted on app load — no modal shown.

### Draft Persistence

- **D-11:** Draft key `workoutDraft` in localStorage. Mirrors real-time as user logs sets (on every set change, not debounced). Includes: week, day, lift, all section states, all set data, notes, timer state.
- **D-12:** Timer state is an exception to real-time mirroring: persisted every 5 seconds (not every tick) to avoid excessive localStorage writes. Timer running state is saved but timer is NOT auto-started on resume — it starts paused, user taps to continue.
- **D-13:** Draft deleted automatically on successful `POST /api/v1/workouts` completion (LOG-11 / DATA-13).

### Service Worker Caching Scope

- **D-14:** SW uses cache-first strategy for static assets: `index.html`, `manifest.json`, all referenced static files. Cache name includes a version string to enable cache busting on deploy.
- **D-15:** SW does NOT cache API responses (network-first for API calls with no fallback). Data freshness is managed at the app layer via in-memory state, not the SW.
- **D-16:** On a fresh offline load (no in-memory data, no cache for API), the home screen shows "Unable to reach server" with the draft recovery option if a draft exists. This is the intended behavior per DATA-08/DATA-12 — no attempt to persist home-screen API data to localStorage.

### Claude's Discretion

- Offline banner exact text and positioning: top of screen, fixed position, dark red/warning background. Show while `pendingWrites.length > 0` or while persistent write error is active.
- SW registration code: inline in `index.html`, register on `DOMContentLoaded`.
- `pendingWrites` entry schema: `{ url, method, body, headers, timestamp }` — enough to replay the request.
- localStorage key names: `workoutDraft`, `pendingWrites`, `failedWrite` (singular — only one can be paused at a time per D-03).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Requirements

- `.planning/PROJECT.md` — Project context, stack, hosting, builder profile; confirms vanilla JS, single `index.html`, Docker/nginx serving
- `.planning/REQUIREMENTS.md` — DATA-01 through DATA-14 (all data persistence and offline requirements); PWA-01 through PWA-04 (service worker and manifest requirements)
- `.planning/ROADMAP.md` — Phase 4 goal, success criteria (all 13), key decisions (write queue vs draft separation, no backoff, no API caching)

### Program Specification

- `requirements.md` (repo root) — Original detailed spec; offline and resilience sections define expected behaviors

### Prior Phase Context

- `.planning/phases/1-prescription-engine/1-CONTEXT.md` — API patterns, SQLite schema, `/api/v1/health` endpoint (used for polling)
- `.planning/phases/2-workout-logging/2-CONTEXT.md` — `index.html` structure, workout screen section flow, visual design system, rest timer FAB; Phase 4 modifies this file
- `.planning/phases/03-pr-tracking-history/03-CONTEXT.md` — Phase 3 modifications to `index.html` and `api/main.py`; Phase 4 adds on top of Phase 3's final state

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets (from Phase 2/3)

- `frontend/index.html` — Single-page app; Phase 4 adds SW registration, write queue interceptor, draft save/restore, offline banner, draft recovery modal. All inline JS.
- `api/main.py` — FastAPI app with `/api/v1/health` endpoint (Phase 1) — lightweight polling target; returns `{"status": "ok"}`.
- `manifest.json` — Already specified (PWA-01); Phase 4 ensures SW caches it.

### Established Patterns

- Vanilla JS, no framework, no build step — all Phase 4 logic is inline JavaScript in `index.html`
- Async/await for API calls — Phase 4 wraps/intercepts these calls for write queue capture
- Dark theme, electric blue accent — offline banner uses warning color (not blue); error banner uses destructive color
- Single `index.html` — SW scope is naturally `./` from nginx root

### Integration Points

- Every `POST` and `PUT` in the existing fetch calls becomes a candidate for write queue interception (Phase 4 wraps the fetch layer or adds try/catch blocks around each write call)
- Home screen load sequence: on `DOMContentLoaded` → check for draft → if found and <24h, show recovery modal → else render home screen normally
- Connectivity polling: start on home screen, pause on `visibilitychange`, resume on reconnect; stop condition managed by a module-level timer handle

</code_context>

<specifics>
## Specific Ideas

- Draft recovery modal "Yes, discard" label (not just "Discard") is intentional — two-word label prevents casual tapping. Primary "Resume" is larger/accent; "Yes, discard" is text-button style.
- Timer resumes paused on draft restore — user explicitly re-taps to start. This avoids a surprise countdown starting immediately on resume.
- Offline banner is persistent while any write is queued — disappears only when `pendingWrites` is empty AND no `failedWrite` error exists.
- Server error pause (D-03): show banner with count + tap to expand; expanding shows: endpoint, timestamp, HTTP status code. One failed write at a time — if it fails, flush stops, user must resolve before queue continues.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 4-Data Resilience & Offline*
*Context gathered: 2026-05-15*
