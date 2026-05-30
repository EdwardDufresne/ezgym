---
phase: 29-offline-workout-resume
plan: 02
subsystem: ui
tags: [offline, draft, write-queue, localStorage, pwa, modal]

# Dependency graph
requires:
  - phase: 29-01
    provides: "draft.status='queued' field written to localStorage after offline workout completion; handleCompleteWorkout() navigates home after queueing"
provides:
  - "showPendingSyncModal(draft): reuses modal-draft-recovery with 'Workout Pending Sync' title and single Dismiss button"
  - "DOMContentLoaded branches on draft.status === 'queued' to show pending-sync vs resume modal"
  - "flushPendingWrites() success path clears queued draft and shows 'Workout synced' toast"
affects: [offline-workout-resume, draft-recovery]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Modal reuse pattern: showPendingSyncModal swaps title/description/buttons on modal-draft-recovery without adding a new dialog element"
    - "Draft cleanup on flush: checkAndLoadDraft() + status guard + clearDraft() + showToast() inside while loop success block"

key-files:
  created: []
  modified:
    - frontend/index.html

key-decisions:
  - "Added h2#draft-recovery-title to modal-draft-recovery HTML so both showDraftRecoveryModal and showPendingSyncModal can set distinct titles"
  - "showDraftRecoveryModal updated to reset button states (display, textContent) so modal can be reused cleanly after pending-sync use"
  - "Dismiss handler in showPendingSyncModal does NOT call clearDraft() (D-08 compliance)"

patterns-established:
  - "Modal reuse with JS-swapped content: add an id'd h2 to the dialog, then both callers set title/buttons before showModal()"

requirements-completed: []

# Metrics
duration: 3min
completed: 2026-05-30
---

# Phase 29 Plan 02: Offline Workout Resume Summary

**"Workout Pending Sync" modal on reload + draft-cleared success toast on flush complete the offline resume loop using the existing modal-draft-recovery dialog with JS-swapped content.**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-05-30T23:17:25Z
- **Completed:** 2026-05-30T23:19:48Z
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments

- Added `showPendingSyncModal(draft)` that reuses `modal-draft-recovery` with title "Workout Pending Sync", description `[dayLabel] · [liftName] — Nh ago`, and a single "Dismiss" button (Resume hidden, draft NOT cleared on dismiss)
- Updated `DOMContentLoaded` draft check to branch on `draft.status === 'queued'` — queued drafts show the new pending-sync modal; in-progress drafts still show the existing resume modal
- Added post-flush draft cleanup in `flushPendingWrites()` success path: checks `checkAndLoadDraft()` for `status === 'queued'`, then calls `clearDraft()` + `showToast('Workout synced: ...', 'success')`

## Task Commits

1. **Task 1: Add showPendingSyncModal and update DOMContentLoaded branching** - `588dc16` (feat)
2. **Task 2: Add post-flush draft cleanup in flushPendingWrites() success path** - `7df99f6` (feat)

**Plan metadata:** pending (docs commit follows)

## Files Created/Modified

- `frontend/index.html` - Added `h2#draft-recovery-title` to modal HTML; added `showPendingSyncModal(draft)`; updated `showDraftRecoveryModal` to set title and reset button states; branched DOMContentLoaded on `draft.status`; added 5-line draft cleanup block in `flushPendingWrites()` success path

## Decisions Made

- Added `h2#draft-recovery-title` to the `modal-draft-recovery` HTML (minor DOM addition — Rule 2) since neither the existing modal nor `showDraftRecoveryModal` had a title element, and the plan specified the pending-sync modal should show a distinct title. Also updated `showDraftRecoveryModal` to set "Resume Workout" and reset button states so the modal is always in a clean state regardless of which function opened it last.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added h2#draft-recovery-title to modal HTML and updated showDraftRecoveryModal**
- **Found during:** Task 1 (Add showPendingSyncModal)
- **Issue:** The plan specified setting a title in `showPendingSyncModal`, but `modal-draft-recovery` had no title element in the HTML. Also, `showDraftRecoveryModal` did not reset button states, meaning if the pending-sync modal ran first and hid the Resume button, a subsequent call to `showDraftRecoveryModal` would show no Resume button.
- **Fix:** Added `<h2 id="draft-recovery-title">` to modal HTML. Updated `showDraftRecoveryModal` to set title "Resume Workout", `style.display = ''` on Resume button, and reset Dismiss button text to "Yes, discard".
- **Files modified:** `frontend/index.html`
- **Verification:** Both modal functions set title/buttons explicitly; modal is always in correct state
- **Committed in:** `588dc16` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 missing critical)
**Impact on plan:** Required for correct behavior when both modal states can occur in a session. No scope creep.

## Issues Encountered

None. The existing modal structure was simpler than expected (no existing title element), handled via Rule 2 auto-fix.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Offline resume loop is complete: queued completion → home navigation (29-01) → pending-sync modal on reload → dismiss without clearing → flush clears draft + toast
- No further plans in phase 29
- Manual verification steps from the plan's `<verification>` block can be performed against the deployed app

---
*Phase: 29-offline-workout-resume*
*Completed: 2026-05-30*
