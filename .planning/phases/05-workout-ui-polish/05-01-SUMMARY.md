---
phase: "05"
plan: "01"
subsystem: frontend
tags: [dom-manipulation, css-cleanup, ux-polish, timer-removal, set-resequencing]
dependency_graph:
  requires: []
  provides: [T3-timer-removed, delete-button-standardized, set-resequencing]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [querySelectorAll-resequencing, parentElement-capture-before-remove]
key_files:
  created: []
  modified: [frontend/index.html]
decisions:
  - "Use parentElement captured before row.remove() so re-walk scans the correct container after removal"
  - "startsWith('Set ') guard in resequencing preserves AMRAP and other non-numeric set labels"
  - "No CSS change needed for delete button color — .btn-delete-set already uses color: var(--color-destructive)"
metrics:
  duration: "~25 minutes"
  completed: "2026-05-18"
  tasks_completed: 2
  tasks_total: 2
  files_modified: 1
---

# Phase 05 Plan 01: T3 Timer Removal and Delete Button Standardization Summary

## One-liner

Removed T3 embedded section timer (CSS + JS helpers + render block) and unified all delete buttons to red ✕ with immediate set resequencing after deletion.

## What Was Built

### Task 1: Remove T3 Embedded Section Timer (commit: 01ffe12)

Three surgical deletions from `frontend/index.html`:

1. **CSS block** (~lines 584-614): Removed `.section-timer`, `.section-timer-label`, `.section-timer-display`, `.section-timer-controls` rule-sets and the `/* T3 embedded section timer */` comment banner. The Settings VIEW banner at line ~616 was preserved intact.

2. **renderT3Section() render block** (~lines 2483-2529): Removed the entire `timerContainer` creation, `content.appendChild(timerContainer.firstElementChild)`, and the `btnT3Start/Reset/Preset` event wiring block. The `const markBtn = document.createElement('button');` line immediately following was preserved.

3. **JS module scope** (~lines 3134-3150): Removed `updateT3TimerDisplay()` function, `onT3TimerComplete()` function, and the `const t3Timer = createTimer(...)` line with its comment banner. The `MODULE: PR Board View` banner following was preserved.

Result: Zero references to `t3Timer`, `section-timer`, or `t3-timer` remain. `globalTimer` (FAB timer) untouched with 15 occurrences retained.

### Task 2: Standardize Delete Buttons and Add Set Resequencing (commit: 8122083)

Two targeted edits:

1. **makeSetRow() delete handler** (~line 2305): Replaced `row.remove(); saveDraft();` with a re-walk handler that captures `row.parentElement` before removal, calls `row.remove()`, then re-walks `parent.querySelectorAll('.set-row')` to renumber each row's `.set-label` textContent to `'Set ' + (idx + 1)` — guarded by `startsWith('Set ')` to preserve AMRAP and other non-numeric labels. Covers T1 warmup, T2a, T3A, and T3B rows (all route through makeSetRow()).

2. **renderDropSection() delete button text** (~line 2690): Changed `deleteBtn.textContent = 'Remove'` to `deleteBtn.textContent = '✕'`. The drop section's existing resequencing handler was left intact. The `.btn-delete-set` CSS class already applies `color: var(--color-destructive)` — no CSS change needed.

## Verification Results

All acceptance criteria passed:

| Check | Result |
|-------|--------|
| `grep -c 't3Timer' frontend/index.html` | 0 |
| `grep -c 'section-timer' frontend/index.html` | 0 |
| `grep -c 't3-timer' frontend/index.html` | 0 |
| `grep -c 'globalTimer' frontend/index.html` | 15 (untouched) |
| `const markBtn = document.createElement` present | Yes (4 occurrences) |
| `textContent = 'Remove'` count | 0 |
| `deleteBtn.textContent = '✕'` count | 2 (makeSetRow + drop section) |
| `parentElement` in delete handler | Present |
| `querySelectorAll('.set-row')` in makeSetRow handler | Present |
| `startsWith('Set ')` guard | Present |

## Decisions Made

- **parentElement capture before remove:** The `row.parentElement` reference must be captured before `row.remove()` is called, because after removal `row.parentElement` is null. This pattern is explicitly required by the plan.
- **startsWith('Set ') guard:** The drop section uses an inline row builder (not makeSetRow) and labels its rows with "Set N". T3 also uses makeSetRow. The guard is a defensive safety valve — drop section rows have numeric labels too, but the guard prevents accidentally renumbering "AMRAP" labels if they ever appear in makeSetRow-built sections.
- **No CSS change for delete color:** The plan confirmed `.btn-delete-set` already uses `color: var(--color-destructive): #ef4444` unconditionally (not hover-only), so D-13 was satisfied purely by the textContent change.

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None — no hardcoded empty values or placeholder UI introduced.

## Threat Flags

None — all changes are client-side DOM manipulation; no new network surface, auth paths, or API endpoints introduced.

## Self-Check: PASSED

| Item | Status |
|------|--------|
| frontend/index.html | FOUND |
| .planning/phases/05-workout-ui-polish/05-01-SUMMARY.md | FOUND |
| commit 01ffe12 (Task 1 — T3 timer removal) | FOUND |
| commit 8122083 (Task 2 — delete standardization + resequencing) | FOUND |
