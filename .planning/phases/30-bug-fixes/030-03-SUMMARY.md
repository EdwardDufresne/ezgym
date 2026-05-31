---
phase: 30-bug-fixes
plan: "03"
subsystem: prescription
tags: [bug-fix, t2b, prescription]
dependency_graph:
  requires: []
  provides: [t2b_payload_exercise_name_correct]
  affects: [api/prescription.py]
tech_stack:
  added: []
  patterns: []
key_files:
  created: []
  modified:
    - api/prescription.py
decisions:
  - t2b_payload exercise field uses block.get(t2b_exercise_col) — same as display_name
metrics:
  duration: "3 minutes"
  completed: "2026-05-31"
  tasks_completed: 1
  tasks_total: 1
---

# Phase 30 Plan 03: Fix t2b_payload exercise field Summary

## One-liner

Fixed `t2b_payload["exercise"]` to use `block.get(t2b_exercise_col)` (the column value) instead of `t2b_exercise_col` (the column key string), making it consistent with `display_name`.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Fix t2b_payload "exercise" value to use column value not column key | c3996c8 | api/prescription.py |

## What Was Built

A one-line fix in `api/prescription.py` at line 440. The `t2b_payload` dict construction was using the column key string (`t2b_exercise_col`, e.g. `"exercise_t2b_bench"`) as the `"exercise"` field value, while the adjacent `"display_name"` field already used `block.get(t2b_exercise_col)` (the actual value, e.g. `"Dumbbell lunges"`). Both fields now use the same expression.

## Deviations from Plan

None — plan executed exactly as written.

## Verification

- Automated test from plan passed: `t2b exercise = Dumbbell lunges`
- All 330 existing pytest cases passed (no regressions)
- `grep -n '"exercise"' api/prescription.py` shows line 440 as `"exercise": block.get(t2b_exercise_col),`

## Threat Surface Scan

The fix removes an information disclosure issue (T-30-03-01): the internal column key string (`exercise_t2b_bench`) was leaking to the API response and any downstream DB consumers. Post-fix, only the human-readable exercise name flows through.

No new threat surface introduced.

## Self-Check: PASSED

- [x] api/prescription.py modified correctly (line 440 changed)
- [x] Commit c3996c8 exists
- [x] 330 tests pass
