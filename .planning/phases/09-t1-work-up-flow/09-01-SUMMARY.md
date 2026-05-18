# Phase 09-01 Summary — Week 6 T1 Skip

## What Was Done

Implemented the week 6 T1 suppress-all-output behavior in `api/prescription.py`:

1. **T1_TABLE week 6 `find_rm` set to `None`** — Changed from `1` to `None` to signal that week 6 is a rest/deload week with no T1 work sets to display.

2. **Guard added in `build_prescription()`** — After calling `get_t1_prescription(week)`, a branch on `t1["find_rm"] is None` now returns a skip payload `{"skip": True, "lift": ..., "t1_name": ..., "tm": ..., "display_name": ...}` instead of assembling full T1 set data. Non-skip weeks go through the existing path with `t1_payload = t1`.

3. **Warmup block removed entirely** — The `warmup_pcts`, `warmup_reps`, and `t1["warmup"]` block was dropped from `build_prescription()` per decision D-03 (pre-filled warmup rows removed from the workout UI).

4. **Return statement updated** — `"t1": t1` changed to `"t1": t1_payload`.

## Files Modified

- `api/prescription.py` — T1_TABLE week 6, `build_prescription()` guard + warmup removal
- `api/tests/test_prescription.py` — `_T1_TABLE_REF` week 6, warmup tests updated, new `TestBuildPrescriptionWeek6Skip` class added

## Test Results

**187 passed, 0 failures.**

New test class `TestBuildPrescriptionWeek6Skip` covers:
- `test_week6_t1_has_skip_true` — week 6 day 1 returns `skip: True`
- `test_week6_t1_no_warmup_key` — week 6 day 1 has no `warmup` key
- `test_week6_all_days_skip` (parametrized over days 1-4) — all 4 days return `skip: True`

Updated `TestBuildPrescriptionAllDays`:
- `test_warmup_sets_present` — now asserts `"warmup" not in result["t1"]`
- `test_warmup_weights_squat_day` — now asserts `"warmup" not in result["t1"]`

## Deviations from Plan

- The plan referenced a `sample_block` fixture, but the test file uses `SAMPLE_BLOCK` as a module-level dict constant. New test class uses `SAMPLE_BLOCK` directly (no fixture parameter), matching the existing test style.
- Week 12 also has `find_rm: 1` in the original table (not `None`). The plan only specified changing week 6. Week 12 was left as-is per the plan scope. (The guard will also suppress week 12 once its `find_rm` is set to `None`, but that is out of scope for this plan.)
