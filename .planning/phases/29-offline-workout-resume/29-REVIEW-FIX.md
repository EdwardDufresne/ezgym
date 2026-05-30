---
phase: 29-offline-workout-resume
fixed_at: 2026-05-30T00:00:00Z
review_path: .planning/phases/29-offline-workout-resume/29-REVIEW.md
iteration: 1
findings_in_scope: 5
fixed: 4
skipped: 1
status: partial
---

# Phase 29: Code Review Fix Report

**Fixed at:** 2026-05-30
**Source review:** .planning/phases/29-offline-workout-resume/29-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 5 (CR-01, CR-02, WR-01, WR-02, WR-03)
- Fixed: 4
- Skipped: 1 (WR-02 resolved by CR-02 fix)

## Fixed Issues

### CR-01: Draft cleared on every successful queued write, not only the workout write

**Files modified:** `frontend/index.html`
**Commit:** 31cf2c2
**Applied fix:** Added `options = {}` parameter to `apiWrite`. When called from `postWorkout`, passes `{ isWorkoutDraft: true }` which stamps the queued entry with `isWorkoutDraft: true`. In `flushPendingWrites`, replaced the unconditional draft-check block with a guard `if (entry.isWorkoutDraft)` so draft clearance only fires when the workout POST specifically succeeds. WR-03's `updateOfflineBanner()` call was incorporated in the same block (see WR-03 below).

---

### CR-02: `showPendingSyncModal` leaves stale `btn-resume-draft.onclick` handler active

**Files modified:** `frontend/index.html`
**Commit:** 00b269a
**Applied fix:** In `showPendingSyncModal`, captured `btn-resume-draft` as `resumeBtn`, set `resumeBtn.onclick = null` immediately after hiding it. This neutralises any stale closure from a prior `showDraftRecoveryModal` call and prevents a hidden-but-accessible button from triggering a duplicate `postWorkout` via assistive technology.

---

### WR-01: Offline branch in `handleCompleteWorkout` does not stop or reset the workout timer

**Files modified:** `frontend/index.html`
**Commit:** 391417e
**Applied fix:** In the `result === null` branch of `handleCompleteWorkout`, added `workoutTimer.stop()`, `clearInterval(timerPersistHandle)`, `timerPersistHandle = null`, and a pause button label reset — matching the online completion path. The timer and 5-second persist interval no longer run while the user is on the home screen after an offline queue.

---

### WR-03: `flushPendingWrites` draft-cleanup path does not call `updateOfflineBanner()` after `clearDraft()`

**Files modified:** `frontend/index.html`
**Commit:** 31cf2c2
**Applied fix:** `updateOfflineBanner()` is called immediately after `clearDraft()` inside the `if (entry.isWorkoutDraft)` block, so the offline banner reflects the cleared queue without waiting for the queue-drained path at the bottom of the loop. (Incorporated into the CR-01 commit since both edits touch the same block.)

---

## Skipped Issues

### WR-02: `showDraftRecoveryModal` / `showPendingSyncModal` handler contract is fragile

**File:** `frontend/index.html:1788-1815`
**Reason:** WR-02's concrete fix recommendation ("Add `btn-resume-draft.onclick = null` at the start of `showPendingSyncModal` as described in CR-02") is identical to the CR-02 fix. The WR-02 fix was applied as part of the CR-02 commit (00b269a). No separate change is required.

---

_Fixed: 2026-05-30_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
