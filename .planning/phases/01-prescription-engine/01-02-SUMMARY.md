# Plan 01-02 Summary — Prescription Calculation Layer

**Status:** Complete
**Tasks:** 2/2
**Phase:** 01-prescription-engine

## What Was Built

### `api/prescription.py` — Pure prescription module (348 lines)

Four program constant tables and three assembly functions. No database access — entirely deterministic and unit-testable.

**Checkpoint decision recorded in code:** "3+" = N sets TOTAL, last set is AMRAP (Option A). Matches requirements.md line 83: "The `+` on sets means the last drop set has an optional AMRAP."

**Constants:**
- `T1_TABLE` — 12-week T1 prescription (find_rm, drop_set_basis, drop_set_pct, reps_per_set, sets, last_set_amrap). Weeks 6/12 have no drop sets.
- `T2A_TABLE` — 12-week T2a percentages and reps (weeks 6/12 are rest weeks, pct=None).
- `T3_TABLE` — 12-week T3 rep targets and MRS counts (weeks 7/12 are rest weeks).
- `DAY_EXERCISES` — Day 1–4 exercise roster with T2a unit (total vs per_hand) and Nordic curl flag.
- `T2A_ROUNDING` — Precision by exercise: 5.0 lbs barbell (RDL), 2.5 lbs per-hand DB.

**Functions:**
- `calculate_t2a_weight(tm, percentage, rounding_precision)` — Banker's rounding via Python stdlib `round()`. Locked per CONTEXT.md.
- `get_t1_prescription(week)` — Returns T1 row dict; raises KeyError for out-of-range week.
- `get_t2a_prescription(week, t2a_tm, exercise)` — Returns weight/reps/sets or `{"rest": True}` for rest weeks.
- `get_t3_prescription(week, day)` — Returns t3a/t3b dicts; handles Nordic curl (prescribed=False, PROG-07) and rest weeks.
- `build_prescription(week, day, block)` — Top-level assembler called by API-15. Adds warmup sets (40%×5, 55%×3, 70%×1 of T1 TM, rounded to 5 lbs).

### Test files

- `tests/test_prescription_tables.py` — Unit tests for T1/T2a/T3 tables and `calculate_t2a_weight` (banker's rounding edge cases, rest weeks, all 12 weeks).
- `tests/test_prescription_assembly.py` — Tests for all four assembly functions across multiple weeks, days, lifts, and block configs.

## Commits

- `a7fd847` test(01-02): add failing tests for prescription tables and calculate_t2a_weight
- `8e5d88d` feat(01-02): add prescription tables and calculate_t2a_weight
- `e2c0407` feat(01-02): add prescription assembly functions and tests

## Deviations

None. Checkpoint decision (drop-set "3+" interpretation) was resolved from requirements.md line 83 and recorded in module docstring.

## Requirements Satisfied

PROG-02, PROG-03, PROG-04, PROG-05, PROG-06, PROG-07, PROG-09
