---
status: partial
phase: 29-offline-workout-resume
source: [29-VERIFICATION.md]
started: 2026-05-30T23:30:00Z
updated: 2026-05-30T23:30:00Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Complete a workout while offline and confirm landing behaviour
expected: After tapping Complete Workout with DevTools offline mode active, app navigates to home screen; workoutDraft in localStorage has status:queued; pendingWrites has 1 entry; Complete Workout button is no longer visible
result: [pending]

### 2. Reload app after offline completion and confirm modal content
expected: modal-draft-recovery opens with title 'Workout Pending Sync' (not 'Resume Workout'); description shows [dayLabel] · [liftName] — Nh ago format; only one button ('Dismiss') is visible — Resume button is hidden
result: [pending]

### 3. Tap Dismiss on the pending-sync modal and verify draft is preserved
expected: App navigates to home; workoutDraft key is still present in localStorage with status:queued
result: [pending]

### 4. Re-enable network and wait for flush; confirm success toast and draft removal
expected: Within the polling interval a 'Workout synced: [dayLabel] · [liftName]' success toast appears; workoutDraft key is removed from localStorage; pendingWrites is empty
result: [pending]

### 5. Reload after successful flush and confirm no modal
expected: No draft-recovery dialog appears; home screen renders normally
result: [pending]

## Summary

total: 5
passed: 0
issues: 0
pending: 5
skipped: 0
blocked: 0

## Gaps
