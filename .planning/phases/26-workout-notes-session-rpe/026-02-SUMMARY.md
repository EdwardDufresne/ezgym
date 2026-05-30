---
phase: 26-workout-notes-session-rpe
plan: "02"
subsystem: frontend
tags: [workout-notes, session-rpe, ui, draft-restoration, block-history]
dependency_graph:
  requires: [026-01]
  provides: [session-rpe-ui, notes-draft-restoration, rpe-history-display]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns:
    - rep-tab pill button row reused for RPE selection
    - appState ephemeral state (selectedRpe) snapshotted into draft for resume
    - omit-if-null display pattern for Block History lines (same as duration)
    - textContent only for user-supplied data (XSS safety)
key_files:
  created: []
  modified:
    - frontend/index.html
decisions:
  - renderRpeRow() called from renderWorkout() so RPE row always reflects current appState.selectedRpe
  - saveDraft() explicitly snapshots appState.selectedRpe (not inside appState.draft) into draft object before localStorage write
  - restoreWorkoutFromDraft() sets appState.selectedRpe then re-applies .active class to button rather than re-calling renderRpeRow() (row may not exist yet at call time without prescription)
metrics:
  duration: "~20 minutes"
  completed: "2026-05-30"
  tasks_completed: 2
  files_modified: 1
---

# Phase 26 Plan 02: Frontend RPE + Notes Summary

## One-liner

Session RPE 1-10 pill button row added to Notes section with toggle behavior, draft restoration for notes and RPE, and RPE display in Block History cards and Workout Detail.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | RPE button row, section rename, session_rpe payload, orphaned input removal | 1244f6c | frontend/index.html |
| 2 | Notes draft restoration, Block History RPE display, Workout Detail notes/RPE | 27b2389 | frontend/index.html |

## What Was Built

### Task 1

- **Section rename:** `#section-notes` header changed from "Notes" to "Notes & RPE" (D-06)
- **renderRpeRow():** New function builds 10 `.rep-tab` pill buttons (labels 1-10) inside `#section-notes .section-content` above the textarea. Toggle behavior: tap selects (sets `appState.selectedRpe`), tap again deselects (sets null). Only one button can be active at a time.
- **renderWorkout() call:** `renderRpeRow()` called at end of `renderWorkout()` so the row is present for every new workout start
- **Draft state init:** `appState.selectedRpe = null` added after `appState.draft = {...}` init block in `startWorkout()`
- **Payload:** `session_rpe: appState.selectedRpe ?? null` added to `handleCompleteWorkout()` payload alongside `notes` field (D-07 frontend side)
- **Orphaned `.input-rpe` removal:**
  - `.input-rpe { width: 52px; flex-shrink: 0; }` CSS rule removed (D-09)
  - `makeSetRow()` `if (!options.noRpe) { ... }` block removed — no more per-set RPE inputs in T2a rows (D-09)
  - T1 drop-set row `rpeInput` creation block removed (D-09)

### Task 2

- **saveDraft() patch:** After `const draft = { ...appState.draft, savedAt: Date.now() }`, adds `draft.selectedRpe = appState.selectedRpe ?? null` before `localStorage.setItem` — ensures RPE survives page refresh/resume (D-04 extension)
- **restoreWorkoutFromDraft() notes restore:** After `showView('workout')`, populates `#workout-notes` textarea from `draft.notes` if present (D-04 fix — previously broken)
- **restoreWorkoutFromDraft() RPE restore:** Sets `appState.selectedRpe` from `draft.selectedRpe`, then re-applies `.active` class to matching `.rep-tab` button in the RPE row if it exists in DOM
- **Block History RPE line:** After `card.appendChild(durationLine)` block, adds `<p class="block-card-line">RPE N</p>` guarded by `workout.session_rpe != null` (D-08 point 1) — same omit-if-null pattern as duration
- **Workout Detail notes/RPE section:** Before the set list render, appends a styled `div` to `setsEl` containing RPE label and/or notes text when `data.notes || data.session_rpe != null` (D-01, D-02, D-08 point 2). `textContent` used throughout — no `innerHTML` risk (T-26-03).

## Verification Results

| Check | Expected | Actual | Pass? |
|-------|----------|--------|-------|
| `grep -c "Notes & RPE"` | 1 | 1 | YES |
| `grep -v "^[ ]*[/*]" ... \| grep -c "input-rpe"` | 0 | 0 | YES |
| `grep -c "session_rpe"` | >= 3 | 6 | YES |
| `grep -c "selectedRpe"` | >= 3 | 12 | YES |
| `grep -c "draft.notes"` | >= 1 | 3 | YES |
| `grep -c "rpeLine\|rpeLabel"` | >= 1 | 8 | YES |
| `grep -c "draft.selectedRpe = appState.selectedRpe"` | 1 | 1 | YES |

## Deviations from Plan

None — plan executed exactly as written. All 7 action items from Task 1 and 3 action items from Task 2 implemented as specified.

## Threat Surface Scan

No new network endpoints, auth paths, or file access patterns introduced. All data rendered via `textContent` (not `innerHTML`). The `data.notes` and `workout.session_rpe` fields come from existing API endpoints (no new endpoints in this plan). Threat mitigations T-26-03, T-26-04, T-26-05 all applied as planned.

## Known Stubs

None — all data paths are wired to real appState values and API response fields.

## Self-Check: PASSED

- `frontend/index.html` modified: confirmed (2 commits touching the file)
- Commit 1244f6c exists: YES
- Commit 27b2389 exists: YES
- "Notes & RPE" in file: YES (1 occurrence)
- `input-rpe` non-comment refs: 0
- `session_rpe` refs: 6
- `selectedRpe` refs: 12
