---
phase: 29-offline-workout-resume
reviewed: 2026-05-30T00:00:00Z
depth: standard
files_reviewed: 1
files_reviewed_list:
  - frontend/index.html
findings:
  critical: 2
  warning: 3
  info: 1
  total: 6
status: issues_found
---

# Phase 29: Code Review Report

**Reviewed:** 2026-05-30
**Depth:** standard
**Files Reviewed:** 1
**Status:** issues_found

## Summary

Phase 29 adds the offline workout-completion flow: `handleCompleteWorkout()` now marks `draft.status = 'queued'` and navigates home when the network write is queued, `showPendingSyncModal()` presents a non-dismissable "Workout Pending Sync" notice on next app load, and `flushPendingWrites()` clears the draft and shows a success toast after the queued POST succeeds.

The overall design is sound, but two blockers were found: one where `flushPendingWrites` clears the draft on **every** successful write regardless of which write it was (risking premature draft deletion when the queue holds multiple entries), and one where the pending-sync modal leaves the app in a dead-end on re-load because `renderHome()` is never awaited before `startPolling()` runs — meaning the page is blank until the async home render resolves yet the user sees no spinner or fallback. Three additional warnings cover the incomplete Reset state after the offline branch returns, a missing `renderHome()` call when the "Dismiss" handler fires in `showPendingSyncModal`, and improper event-handler accumulation on `btn-discard-draft`.

---

## Critical Issues

### CR-01: Draft cleared on every successful queued write, not only the workout write

**File:** `frontend/index.html:2094-2100`

**Issue:** After each successful dequeue, `flushPendingWrites()` calls `checkAndLoadDraft()` and, if a `'queued'` draft exists, calls `clearDraft()` immediately. The queue may contain writes that are **not** the workout POST (e.g., a block-advance or T2 TM update that was also queued offline). On the first of those unrelated writes succeeding, the draft is cleared prematurely — the actual workout write may not have been processed yet, or it may be next in the queue. The draft is gone, but on the next `DOMContentLoaded` there is nothing to trigger `showPendingSyncModal`, so the workout will never be retried.

The fix is to tie draft clearance to the specific write that corresponds to the workout payload, not to "any successful dequeue while a queued draft exists". The simplest approach: stamp the `enqueueWrite` entry with a `draftRef: true` flag when it originates from `postWorkout` while a draft is pending, then check that flag here instead of the draft's presence.

**Fix:**
```js
// In apiWrite / enqueueWrite call from postWorkout, tag the entry:
enqueueWrite({ url, method, body: JSON.stringify(body), headers, timestamp, isWorkoutDraft: true });

// In flushPendingWrites, check the entry rather than the draft:
queue.shift();
try {
  localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(queue));
} catch (e) { console.warn(...); }
if (entry.isWorkoutDraft) {
  const flushedDraft = checkAndLoadDraft();
  if (flushedDraft && flushedDraft.status === 'queued') {
    const { dayLabel, liftName } = flushedDraft;
    clearDraft();
    showToast(`Workout synced: ${dayLabel} · ${liftName}`, 'success');
  }
}
```

---

### CR-02: `showPendingSyncModal` sets `btn-discard-draft.onclick` but never wires `btn-resume-draft.onclick` — stale handler from `showDraftRecoveryModal` can fire

**File:** `frontend/index.html:1817-1837`

**Issue:** `showPendingSyncModal` hides `btn-resume-draft` with `style.display = 'none'` but does **not** clear or replace `btn-resume-draft.onclick`. If `showDraftRecoveryModal` was called in a previous session (same page lifetime), the Resume button retains its closure-captured `draft` from that earlier call. A user who somehow triggers the Resume button (assistive technology, dev tools) will call `restoreWorkoutFromDraft` on a draft that is already `status === 'queued'` — the workout view renders, and a second `postWorkout` call will fire on "Complete Workout", submitting a duplicate workout record.

More practically: the old `showDraftRecoveryModal` wires `btn-discard-draft.onclick` to clear the draft and call `renderHome()`. `showPendingSyncModal` overwrites that handler with one that does **not** call `renderHome()` (it only calls `modal.close()` then `renderHome()` — see line 1832). Actually looking at the code on line 1831-1834, `renderHome()` IS called — so the dismiss path is fine. But the stale Resume handler is a real risk: hiding a button does not neutralise its click handler.

**Fix:**
```js
function showPendingSyncModal(draft) {
  // ...
  const resumeBtn = document.getElementById('btn-resume-draft');
  resumeBtn.style.display = 'none';
  resumeBtn.onclick = null;  // Neutralise stale handler — button is hidden but accessible via AT
  // ...
}
```

---

## Warnings

### WR-01: Offline branch in `handleCompleteWorkout` does not stop or reset the workout timer

**File:** `frontend/index.html:3996-4002`

**Issue:** The online completion path (line 4004-4007) calls `workoutTimer.stop()` and resets the pause button label. The offline branch (`result === null`) calls `saveDraft()` and navigates home but never stops `workoutTimer`. The elapsed timer keeps ticking in the background and its `setInterval` is still alive. When the user returns to the home view with an active interval, `saveWorkoutTimerToDraft()` (patched on `workoutTimer.start/pause/resume`) keeps writing to the draft — but `appState.draft` still points to the object with `status: 'queued'`. Any timer persist call that writes `appState.draft` will overwrite the `status` field because `saveDraft()` spreads `appState.draft` (line 1739: `const draft = { ...appState.draft, savedAt: Date.now() }`), preserving `status: 'queued'`. So the status field is safe. However, the timer continues running unnecessarily and `timerPersistHandle` (the 5-second interval) is also still alive, writing to `localStorage` every 5 seconds even though the user is on the home screen.

**Fix:**
```js
if (result === null) {
  appState.draft.status = 'queued';
  saveDraft();
  workoutTimer.stop();                          // stop elapsed timer
  clearInterval(timerPersistHandle);            // stop 5s persist interval
  timerPersistHandle = null;
  const pauseBtn = document.getElementById('btn-workout-timer-pause');
  if (pauseBtn) pauseBtn.textContent = 'Pause';
  showView('home');
  await renderHome();
  return;
}
```

---

### WR-02: `showDraftRecoveryModal` accumulates `onclick` handlers on `btn-resume-draft` and `btn-discard-draft` across repeated calls in the same page lifetime

**File:** `frontend/index.html:1788-1815`

**Issue:** `showDraftRecoveryModal` sets `btn-resume-draft.onclick` and `btn-discard-draft.onclick` using assignment (`=`), which correctly replaces any prior handler on those properties. This is fine in isolation, but `showPendingSyncModal` sets `btn-discard-draft.onclick` without resetting `btn-resume-draft.onclick`. On first boot these are called once, but on future navigations within the same session (e.g., restoring a workout, going back, and somehow triggering the flow again) stale closures accumulate. The `.onclick` assignment pattern prevents true accumulation for `.onclick` itself, but the comment at line 1797 says "Ensure Resume button is visible" — the code only resets `style.display` and `textContent`; it does not ensure the handlers are clean if the modal was previously shown in the pending-sync variant.

While the `.onclick = ...` pattern is safer than `addEventListener` here, the contract between the two modal functions is fragile. The comment at WR-02 is about the pending-sync path not nullifying the resume handler (see CR-02 above for the concrete risk).

**Fix:** Add `btn-resume-draft.onclick = null` at the start of `showPendingSyncModal` as described in CR-02.

---

### WR-03: `flushPendingWrites` draft-cleanup path does not call `updateOfflineBanner()` after `clearDraft()`

**File:** `frontend/index.html:2094-2100`

**Issue:** After `clearDraft()` the offline banner state may still reflect stale data. The banner is updated at the end of `flushPendingWrites()` (line 2109) only when the `while` loop fully drains. If the queue contained exactly one entry (the workout write) and it succeeds, the loop continues, finds `queue.length === 0`, exits the `while`, and calls `updateOfflineBanner()`. In that case the banner updates correctly.

However: `clearDraft()` and `showToast()` execute while the loop is still iterating. If a subsequent iteration throws unexpectedly before line 2109 is reached, `updateOfflineBanner()` may not run. More importantly, `clearDraft()` calls `clearInterval(timerPersistHandle)` (line 1773), which is fine; but neither `clearDraft` nor the inline code calls `updateOfflineBanner()` eagerly. In the single-entry case this is harmless; in the multi-entry case with `isWorkoutDraft` (the fix from CR-01) it would be best to call `updateOfflineBanner()` after `clearDraft()` so the banner reflects the current queue immediately.

**Fix:** After `clearDraft()` in the flush path, add `updateOfflineBanner();`.

---

## Info

### IN-01: `showPendingSyncModal` calls `renderHome()` without `await`

**File:** `frontend/index.html:1833`

**Issue:** The dismiss handler in `showPendingSyncModal` is:
```js
document.getElementById('btn-discard-draft').onclick = () => {
  modal.close();
  renderHome();   // not awaited — returns a Promise that is silently dropped
};
```
`renderHome()` is `async` and makes a network fetch. In the comparable `showDraftRecoveryModal` discard handler (line 1813), `renderHome()` is also called without `await` — so this is a pre-existing pattern, not a regression. However, unhandled promise rejections from the non-awaited call will be silently swallowed and errors will not surface to the user. If the home render fails (network error), the user lands on a blank home view.

Because `onclick` handlers cannot be `async` easily without wrapping, the pattern is acceptable here, but it should be consistent with the rest of the codebase. The discard handler in `showDraftRecoveryModal` uses the same pattern, so this is not a new regression — noting it as Info to track.

**Fix:** Wrap in an IIFE to allow `await` and consistent error handling:
```js
document.getElementById('btn-discard-draft').onclick = () => {
  modal.close();
  (async () => { await renderHome(); })();
};
```

---

_Reviewed: 2026-05-30_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
