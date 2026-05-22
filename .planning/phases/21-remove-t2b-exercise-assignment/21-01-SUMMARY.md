---
phase: 21-remove-t2b-exercise-assignment
plan: "01"
subsystem: api
tags: [prescription, t2b, skip-logic]
dependency_graph:
  requires: []
  provides: [t2b-skip-when-blank]
  affects: [api/prescription.py]
tech_stack:
  added: []
  patterns: [guard-clause on blank column value]
key_files:
  modified: [api/prescription.py]
  created: []
decisions:
  - "T2b skip condition extended to cover blank exercise column — no EXERCISE_DEFAULTS fallback for T2b"
metrics:
  duration: "5 minutes"
  completed_date: "2026-05-22"
---

# Phase 21 Plan 01: Remove T2b Exercise Assignment Summary

## One-Liner

Extended T2b skip logic in `build_prescription()` to treat a blank `exercise_t2b_{lift}` column as `skip: True`, eliminating EXERCISE_DEFAULTS fallback for T2b.

## What Was Built

Modified the T2b prescription block in `api/prescription.py` to skip T2b when the block's exercise column is blank. Previously, only `find_rm is None` (rest week) triggered the skip; now a blank column also triggers it.

**Change in `build_prescription()` (~L411-422):**

Before:
```python
if t2b_find_rm is None:
    t2b_payload = {"skip": True}
else:
    t2b_payload = {
        "find_rm": t2b_find_rm,
        "exercise": t2b_exercise_col,
        "display_name": block.get(t2b_exercise_col) or EXERCISE_DEFAULTS.get(f"t2b_{lift}", ""),
    }
```

After:
```python
if t2b_find_rm is None or not block.get(t2b_exercise_col):
    t2b_payload = {"skip": True}
else:
    t2b_payload = {
        "find_rm": t2b_find_rm,
        "exercise": t2b_exercise_col,
        "display_name": block.get(t2b_exercise_col),
    }
```

## Tasks

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Skip T2b prescription when the exercise column is blank | ead497b | api/prescription.py |

## Verification

- `python3 -c "import prescription"` exits 0 from `api/` — no syntax errors
- `grep -n "not block.get(t2b_exercise_col)"` matches line 415
- `grep -c "EXERCISE_DEFAULTS.get(f\"t2b_{lift}\"" prescription.py` returns 0
- All 233 parametrized prescription regression tests pass

## Success Criteria Met

- [x] Blank `exercise_t2b_{lift}` column yields `t2b: {"skip": True}` from `build_prescription()`
- [x] Non-blank column yields the real exercise name with no default substitution
- [x] No changes to T3A/T3B, T3C, or any Pydantic model

## Deviations from Plan

None - plan executed exactly as written.

## Known Stubs

None.

## Threat Flags

None — internal prescription logic only, no network endpoints or trust boundaries changed.

## Self-Check: PASSED

- api/prescription.py modified and committed at ead497b
- Import verification passed
- Pattern grep confirmed
- EXERCISE_DEFAULTS fallback removed (count = 0)
- 233 tests passing
