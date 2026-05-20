---
phase: 15-settings-ux-polish
plan: "02"
subsystem: frontend
tags: [block-history, delete, workout, ux, destructive-action]
dependency_graph:
  requires: [015-01]
  provides: [block-history-workout-delete]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [apiFetch-DELETE, showConfirmDialog-destructive, stopPropagation-card-vs-button]
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - apiFetch used for DELETE (not apiWrite) — offline-unsafe per D-04; catch block shows error toast, no re-render
  - stopPropagation on delete button prevents card click from firing openWorkoutDetail
  - 'Delete Permanently' label used in confirmation (different from openWorkoutDetail 'Delete Workout') to signal block-history context
metrics:
  duration: "3 minutes"
  completed: "2026-05-20T16:45:09Z"
  tasks_completed: 1
  tasks_total: 1
  files_changed: 1
---

# Phase 15 Plan 02: Block History — Delete Workout Entry Summary

Delete button added to each workout card in Block History; protected by a destructive confirmation dialog using apiFetch DELETE (offline-unsafe) with success re-render and error toast.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Add delete button to each workout card in openBlockHistory() | bc72c2c | frontend/index.html |

## What Was Built

### Task 1 — Delete button on Block History workout cards

Modified the `workouts.forEach` loop inside `openBlockHistory()` (lines 4703–4724):

- Added a `<button class="btn-icon">` with trash icon (🗑), aria-label "Delete workout entry", float-right inline style
- Button click handler calls `event.stopPropagation()` to prevent card's `openWorkoutDetail` click from firing
- `showConfirmDialog` called with:
  - title: `'Delete this workout?'`
  - body: `'This workout and all its logged sets will be permanently deleted. This cannot be undone.'`
  - confirmLabel: `'Delete Permanently'`
  - isDestructive: `true`
- `onConfirm` uses `apiFetch('/api/v1/workouts/' + workout.id, { method: 'DELETE' })` wrapped in try/catch
- Success path: `showToast('Workout entry deleted.', 'success')` then `openBlockHistory()` re-renders the list
- Error path: `showToast('Failed to delete. Check connection and try again.', 'error')`

## Deviations from Plan

None — plan executed exactly as written.

## Threat Mitigations Applied

| Threat ID | Applied |
|-----------|---------|
| T-15-03 | workout.id originates from server GET response (apiFetch); no user-typed input in DELETE path |
| T-15-04 | apiFetch throws on offline; catch block shows error toast, does not re-render list |

## Known Stubs

None — delete button fully wired to apiFetch DELETE and openBlockHistory() re-render.

## Threat Flags

None — no new network endpoints introduced; uses existing DELETE /api/v1/workouts/{id}.

## Self-Check

Files exist:
- frontend/index.html: FOUND (modified)
- .planning/phases/15-settings-ux-polish/015-02-SUMMARY.md: FOUND (this file)

Commits exist:
- bc72c2c: FOUND

## Self-Check: PASSED
