---
phase: 24-1rm-estimator
plan: "01"
subsystem: frontend
tags: [1rm-estimator, pr-board, workout-ui, epley-formula]
dependency_graph:
  requires: []
  provides: [estimateOneRM, updateProjRMDisplay, pr-board-5th-column, t1-proj-rm-inline]
  affects: [frontend/index.html]
tech_stack:
  added: []
  patterns: [epley-formula, in-place-dom-update, module-level-array-read]
key_files:
  created: []
  modified: [frontend/index.html]
decisions:
  - "Epley formula (w * (1 + r/30)) used per RESEARCH.md Q1 — better validated at 3-5RM range"
  - "r > 15 hard guard per RESEARCH.md Q2 — conservative cap, PR Board max is r=10"
  - "updateProjRMDisplay reads workUpSets in place (no full re-render) per D-09"
  - "t1-proj-rm element built dynamically inside renderWorkUpSection, not static HTML"
  - "updateProjRMDisplay called unconditionally in change/blur — function self-guards starred set"
metrics:
  duration: "~15 minutes"
  completed: "2026-05-29"
  tasks_completed: 6
  tasks_total: 6
  files_changed: 1
---

# Phase 24 Plan 01: 1RM Estimator Summary

**One-liner:** Epley 1RM estimation added to PR Board (5th column) and workout screen (inline #t1-proj-rm below work-up sets) with live change/blur updates.

## What Was Built

Seven targeted changes to `frontend/index.html`, all self-contained client-side:

1. **`estimateOneRM(w, r)` helper** — Epley formula `Math.round(w * (1 + r/30))`, returns actual weight for r=1, null for invalid inputs (w<=0, r<=0, r>15, non-finite).

2. **`updateProjRMDisplay()` helper** — Reads `workUpSets[]`, finds the starred set (`isRM===true`), computes projection, updates `#t1-proj-rm` text in place. Shows "Projected 1RM: ~X lbs" or clears to empty string.

3. **PR Board 5th column header** — `<th>Proj. 1RM</th>` added after Block in the `<thead><tr>`.

4. **PR Board Proj. 1RM cells in `renderPRBoard`** — `tdProj` cell appended per row in the `if (record)` branch; dash array extended to 4 entries for no-record rows; loading/error colspans updated from 4 to 5.

5. **`makeWorkUpRow` change/blur wiring** — `updateProjRMDisplay()` called after `saveDraft()` in both the `change` and `blur` event listeners on weight/reps inputs.

6. **`renderWorkUpSection` — `#t1-proj-rm` element** — `div#t1-proj-rm` appended last inside section content, with secondary color + label font + sm top margin. `updateProjRMDisplay()` called immediately after append to populate on re-render.

## Commits

| Task | Commit | Description |
|------|--------|-------------|
| 1 | 16de31c | feat(24-01): add estimateOneRM helper function (Epley formula) |
| 2 | eb13b01 | feat(24-01): add Proj. 1RM column header to PR Board table |
| 3 | e79fab7 | feat(24-01): add Proj. 1RM cell in renderPRBoard |
| 4 | 31dda9f | feat(24-01): add updateProjRMDisplay helper function |
| 5 | fe118b5 | feat(24-01): wire updateProjRMDisplay into makeWorkUpRow change/blur handlers |
| 6 | 2baebda | feat(24-01): add #t1-proj-rm element and call updateProjRMDisplay in renderWorkUpSection |

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None. All data sources wired: PR Board reads from existing `recordsMap[reps]`; inline projection reads from existing `workUpSets[]`.

## Threat Flags

None. Feature is read-only display — no new API endpoints, no new auth paths, no schema changes, no user input persisted.

## Self-Check

- [x] `function estimateOneRM` exists exactly once at line 3412
- [x] `function updateProjRMDisplay` exists exactly once at line 3429
- [x] `Proj. 1RM` header exists at line 1471 in thead
- [x] `estimateOneRM` called inside renderPRBoard at line 4416
- [x] `updateProjRMDisplay` called at lines 2855, 2861 (change/blur), 2968 (renderWorkUpSection)
- [x] `t1-proj-rm` element created at line 2963, referenced in getElementById at line 3430
- [x] colspan="5" on both loading and error placeholder rows
- [x] 4-dash array for no-record rows
- [x] No T2b contamination
- [x] All 6 commits exist in git log

## Self-Check: PASSED
