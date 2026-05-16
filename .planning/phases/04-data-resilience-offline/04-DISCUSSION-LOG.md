# Phase 4: Data Resilience & Offline — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-15
**Phase:** 4-Data Resilience & Offline
**Areas discussed:** SW update behavior, Permanent write failure, Draft recovery UI pattern, Flush retry on mid-queue failure

---

## SW Update Behavior

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-apply immediately (`skipWaiting` + `clients.claim`) | New SW takes over the moment it's installed. Active tab reloads — draft recovery catches any in-progress workout. Simplest for a solo personal app. | ✓ |
| Wait for natural tab close | Browser default. New SW activates next time all tabs are closed. Zero disruption but could run old version for days. | |
| Show update banner | New SW installs silently; banner appears. User chooses when to reload. Most control, most code. | |

**User's choice:** Auto-apply immediately (Recommended)
**Notes:** Solo personal app, rare deploys. Draft recovery covers any active-workout disruption.

---

## Permanent Write Failure

| Option | Description | Selected |
|--------|-------------|----------|
| Pause queue + persistent error banner | Queue stops. A persistent top banner appears: "X writes failed to sync — tap to view." Tapping shows failed requests (endpoint + timestamp). User can dismiss after reviewing. | ✓ |
| Drop silently + continue | Failed write is removed; next write proceeds. No user notification. Clean queue, but silent data loss risk. | |
| Move to `failedWrites` + continue | Failed write stored in separate localStorage key; queue clears; count badge appears. More complex state but less disruptive than pausing. | |

**User's choice:** Pause queue + persistent error banner (Recommended)
**Notes:** Losing a logged workout is the worst failure mode for this app. Silent data loss unacceptable.

---

## Draft Recovery UI Pattern

| Option | Description | Selected |
|--------|-------------|----------|
| Blocking modal | Modal overlay before home screen content is interactive. Must choose Resume or Discard. Two-button confirm ("Yes, discard") prevents accidental discard. | ✓ |
| Passive top banner | Non-blocking bar at top of home screen. Day buttons immediately accessible. Risk: user starts new workout before noticing banner. | |
| Replace day-button area | 4 day buttons replaced with "Resume [Day]" and "Discard" CTAs. Blocking without being a modal. | |

**User's choice:** Blocking modal (Recommended)
**Notes:** High stakes — accidentally discarding a mid-workout draft with logged sets is a bad experience. Modal forces a conscious decision.

---

## Flush Retry on Mid-Queue Failure

| Option | Description | Selected |
|--------|-------------|----------|
| Stop + wait for next 10s poll cycle | Matches "no backoff" Key Decisions philosophy. Simple. On next health check, flush resumes. | ✓ |
| Retry with backoff (3 attempts: 1s, 2s, 4s) | Matches success criteria text exactly. Handles brief network blips without waiting 10s. | |
| Stop + retry once immediately, then wait | One instant retry covers most transient errors. Falls back to 10s poll cycle if that also fails. | |

**User's choice:** Stop + wait for next 10s poll cycle (Recommended)
**Notes:** Resolves contradiction between ROADMAP Key Decisions ("no exponential backoff") and success criteria ("with backoff on transient failures"). Key Decisions interpretation wins: simple polling cycle, no backoff logic.

---

## Claude's Discretion

- Offline banner exact text and positioning: fixed top, warning color background
- SW registration code location: inline in `index.html` on `DOMContentLoaded`
- `pendingWrites` entry schema: `{ url, method, body, headers, timestamp }`
- localStorage key names: `workoutDraft`, `pendingWrites`, `failedWrite`
- Timer resumes paused on draft restore (user re-taps to start)

## Deferred Ideas

None — discussion stayed within phase scope.
