# Phase 29: Offline Workout Resume — Context

**Gathered:** 2026-05-30
**Status:** Ready for planning

<domain>
## Phase Boundary

Fix the disconnect between the draft recovery system and the write queue when a workout is completed offline.

**The gap:** When "Complete Workout" is tapped and the server is unreachable, `postWorkout()` queues the save and returns `null`. Currently:
1. The user stays on the workout screen with the Complete button re-enabled (duplicate-write risk)
2. The draft is kept in localStorage with no flag distinguishing "completed offline" from "abandoned mid-workout"
3. On next app load, the draft recovery modal shows "Unfinished workout" — misleading; the workout was completed
4. When `flushPendingWrites()` drains on reconnect, nothing happens — no draft cleanup, no feedback

This phase adds `draft.status = 'queued'` to mark completed-offline drafts, navigates home after queuing, shows a "Pending sync" modal on reload, and clears the draft with a toast on successful flush.

**Not in scope:** Per-set offline saving, server-side draft persistence, PR result recovery from queued saves (server response is lost in flush replay — PR display skipped for offline completions).

</domain>

<decisions>
## Implementation Decisions

### Post-queue UX (after offline completion)

- **D-01:** After `handleCompleteWorkout()` queues the save (`postWorkout()` returns `null`), immediately call `showView('home')` then `await renderHome()`. Do NOT clear the draft — it stays as the recovery signal.
- **D-02:** After navigating home, no additional toast or modal. The existing `banner-offline` ("1 write queued — waiting for connection") is the only signal. No changes to `updateOfflineBanner()`.
- **D-03:** Before navigating, set `appState.draft.status = 'queued'` and call `saveDraft()` to persist the flag to localStorage. This is the state marker that all other decisions read from.

### Draft State Marker

- **D-04:** Add `status: 'queued'` to the draft after enqueuing. The field is absent on normal in-progress drafts. `checkAndLoadDraft()` returns the draft as-is (no filtering on status) — the caller decides what to show based on the flag.
- **D-05:** No changes to `enqueueWrite()` or the queue entry format. The draft is the signal; the queue entry needs no type tag.

### Draft Recovery Modal (on app reload)

- **D-06:** In `DOMContentLoaded`, after `checkAndLoadDraft()`, branch on `draft.status`:
  - `draft.status === 'queued'` → call `showPendingSyncModal(draft)` (new function)
  - No status (in-progress) → call `showDraftRecoveryModal(draft)` (existing, unchanged)
- **D-07:** `showPendingSyncModal(draft)` uses the existing `modal-draft-recovery` dialog element. It changes:
  - Title: "Workout Pending Sync"
  - Description: `[draft.dayLabel] · [draft.liftName] — [elapsed]` (same format as the resume modal, same `formatTimeAgo()` call)
  - Buttons: single "Dismiss" button (no Resume). On dismiss: `modal.close()` → `renderHome()`. Draft stays in localStorage.
- **D-08:** The "Dismiss" button does NOT clear the draft. The draft persists until the flush succeeds (D-10).

### Post-flush Behavior (on reconnect)

- **D-09:** In `flushPendingWrites()`, after each successful `queue.shift()` + persist, check if `checkAndLoadDraft()` returns a draft with `status === 'queued'`. If yes:
  1. Read `draft.dayLabel` and `draft.liftName` before clearing
  2. Call `clearDraft()`
  3. Call `showToast('Workout synced: [dayLabel] · [liftName]', 'success')`
- **D-10:** If the flush fails (server error or network error), the draft stays intact with `status: 'queued'`. On the next app load, the "Pending sync" modal shows again (correct behavior).
- **D-11:** `updateOfflineBanner()` already clears the offline banner when the queue drains — no changes needed there.

### Claude's Discretion

- HTML/modal structure: planner decides whether to reuse `modal-draft-recovery` dialog with JS-swapped content, or add a separate `modal-pending-sync` element. Reusing the existing dialog is preferred (fewer DOM elements).
- Toast message wording: "Workout synced: Week N — Lift" vs. "Workout synced: [dayLabel] · [liftName]" — use whatever draft fields are cleanest; `draft.liftName` and `draft.dayLabel` are already present.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Frontend (primary target — all changes here)
- `frontend/index.html`
  - Lines ~1715–1773: `DRAFT_KEY`, `DRAFT_TTL_MS`, `saveDraft()`, `checkAndLoadDraft()`, `clearDraft()` — draft module
  - Lines ~1786–1808: `showDraftRecoveryModal(draft)`, `formatTimeAgo()` — existing resume modal (template for pending-sync modal)
  - Lines ~1809–1904: `restoreWorkoutFromDraft(draft)` — resume flow (unchanged by this phase)
  - Lines ~1963–2135: `enqueueWrite()`, `apiWrite()`, `flushPendingWrites()`, `updateOfflineBanner()` — write queue module
  - Lines ~2139+: `startPolling()` — triggers `flushPendingWrites()` on reconnect
  - Lines ~3752–3980: `handleCompleteWorkout()` — where D-01/D-02/D-03 changes happen (after `result === null` branch)
  - Lines ~5594–5630: `DOMContentLoaded` handler — where D-06 branching on `draft.status` goes

### Phase 4 context (offline system design)
- `.planning/milestones/v1.0-phases/` — original offline/draft design decisions (write queue, draft TTL, FIFO flush)

### No external specs
No ADRs or design docs beyond the above. Pattern matches existing Phase 4 / Phase 26 draft-field extension approach.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `modal-draft-recovery` dialog — existing `<dialog>` element with title, description, and two buttons. Can be repurposed for "Pending sync" modal by swapping content in JS (or a new dialog element can be added — planner decides).
- `formatTimeAgo(ms)` — already formats "Nh ago" / "Nm ago". Used as-is in `showPendingSyncModal`.
- `showToast(msg, type)` — already supports `type = 'success'`. Used for "Workout synced" toast in D-09.
- `clearDraft()` — already removes localStorage + clears `timerPersistHandle`. Called in D-09 after flush.
- `checkAndLoadDraft()` — already reads and parses draft. Used in D-09 to detect `status === 'queued'`.

### Established Patterns
- Draft field extension: add a field to `appState.draft`, then `saveDraft()` persists it. Same as how `selectedRpe`, `timerState`, `t3c`, etc. were added in prior phases. No schema changes needed.
- `apiWrite()` already returns `undefined` (not `null`) on network failure — caller checks `if (result === null)`. Confirmed: `postWorkout()` returns `null` when `apiWrite()` returns `undefined`. This is the branch to modify.
- `FAILED_WRITE_KEY` pattern: after a server-error flush, a separate key signals the error state. The `status: 'queued'` draft flag follows the same idea — a separate signal in localStorage distinguishing the "happy offline path" from the "error path".

### Integration Points
- `handleCompleteWorkout()` `result === null` branch (line ~3958): add `appState.draft.status = 'queued'`, call `saveDraft()`, then `showView('home')` + `renderHome()`. Remove `btn.disabled = false` / `btn.textContent` resets (user is navigated away).
- `DOMContentLoaded` draft check (line ~5617): branch on `draft.status === 'queued'` to call `showPendingSyncModal()` vs. `showDraftRecoveryModal()`.
- `flushPendingWrites()` success path (after `queue.shift()` + localStorage persist): add `draft.status` check and clearDraft + toast.

</code_context>

<specifics>
## Specific Ideas

- "Pending sync" modal title: "Workout Pending Sync" (distinct from "Resume Workout" — clear that it's a completed state)
- Modal description: same format as resume modal — `[dayLabel] · [liftName] — Nh ago`
- Toast on sync: `'Workout synced: [dayLabel] · [liftName]'` using `showToast(..., 'success')`
- The "Dismiss" button on the pending-sync modal should NOT clear the draft — draft must persist until flush succeeds

</specifics>

<deferred>
## Deferred Ideas

- **PR result recovery** — when a queued workout flushes, the server response (which includes `new_alltime_prs`, `new_block_prs`) is not captured. Showing PR results for offline completions would require either storing the PR data in the queue entry after flush, or a separate "fetch PRs for last workout" endpoint. Deferred — future phase if the gap is noticed.
- **Multiple queued writes edge cases** — if both a workout save and a block create are queued, the `status: 'queued'` draft check in `flushPendingWrites()` fires on the first successful flush regardless of which write it was. In practice this is fine (single-user, workout is always the latest write), but could be tightened with the queue-entry `type` tag approach rejected in D-05 if needed later.

</deferred>

---

*Phase: 29-offline-workout-resume*
*Context gathered: 2026-05-30*
