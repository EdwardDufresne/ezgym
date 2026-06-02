---
phase: 32-ux-prescribed-reps-default-t1-t2a
plan: "01"
subsystem: frontend
tags: [ux, ghost-reps, t1, t2a, app.js]
dependency_graph:
  requires: []
  provides: [t1-ghost-reps, t2a-ghost-reps]
  affects: [frontend/app.js]
tech_stack:
  added: []
  patterns: [applyGhostRepBehavior ghost-fill pattern]
key_files:
  created: []
  modified:
    - frontend/app.js
decisions:
  - "Ghost fill uses else-if branch (not separate block) in makeWorkUpRow so saved values always take precedence"
  - "T2a ghost applied after content.appendChild(row) so element is in DOM before querySelector"
  - "No saved-value guard needed in renderT2aSection — makeSetRow called with repsVal=null always"
metrics:
  duration: "~10 minutes"
  completed: "2026-06-02"
  tasks_completed: 2
  tasks_total: 2
  files_changed: 1
---

# Phase 32 Plan 01: UX Prescribed Reps Default (T1/T2a) Summary

Ghost reps pre-fill extended to T1 work-up sets and T2a working sets using the existing `applyGhostRepBehavior` pattern.

## Tasks Completed

| Task | Description | Commit |
|------|-------------|--------|
| 1 | Apply ghost reps to T1 work-up sets in `makeWorkUpRow` | bb3b04c |
| 2 | Apply ghost reps to T2a working sets in `renderT2aSection` | 20d46f7 |

## What Was Built

Two surgical edits to `frontend/app.js`:

**Task 1 — makeWorkUpRow (line ~1266):** Added an `else if` branch after the `set.reps` saved-value guard. When no saved reps exist and `appState.prescription.t1.find_rm` is set, the reps input is pre-filled with that value and `applyGhostRepBehavior` is attached. Saved reps from draft restore take priority (the `if` branch short-circuits the ghost).

**Task 2 — renderT2aSection loop (line ~1722):** Inserted a ghost application block after `content.appendChild(row)` and before the draft push block. Uses `row.querySelector('.input-reps')` (same pattern as T3C) to get the input, guards against undefined prescription, then pre-fills and attaches ghost behavior using `appState.prescription.t2a.reps`.

## Verification

All success criteria pass:
- `grep -c "applyGhostRepBehavior(repsInput, appState.prescription.t1.find_rm)"` → 1
- `grep -c "applyGhostRepBehavior(repsInput, appState.prescription.t2a.reps)"` → 1
- T3C ghost behavior at line 1691 is unmodified (regression clear)
- T3A/T3B ghost calls at lines 1800/1831 unmodified

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None.

## Threat Flags

None — UX-only frontend change, no new network endpoints, no auth boundaries, no data schema changes.

## Self-Check: PASSED

- `frontend/app.js` modified: confirmed (2 commits)
- Commit bb3b04c exists: confirmed
- Commit 20d46f7 exists: confirmed
- T1 ghost call present at line 1271: confirmed
- T2a ghost call present at line 1732: confirmed
