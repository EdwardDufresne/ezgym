---
phase: 18-t2b-t2a-display-fixes-edit-exercises-collapsible
plan: 01
status: complete
completed_at: "2026-05-21"
---

# Plan 018-01 Summary — T2b display_name API fallback

## What was done

Changed `build_prescription()` in `api/prescription.py` (~line 421) from:

```python
"display_name": block.get(t2b_exercise_col, ""),
```

to:

```python
"display_name": block.get(t2b_exercise_col) or EXERCISE_DEFAULTS.get(f"t2b_{lift}", ""),
```

This ensures unconfigured T2b slots return the program default exercise name (e.g. "Bulgarian split squat" for squat day) instead of an empty string.

## Verification

- All 3 assertion tests pass: unconfigured fallback, user-configured value, empty-string fallback
- 302 existing API tests pass (0 regressions)
