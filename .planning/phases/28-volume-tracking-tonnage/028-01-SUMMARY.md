---
phase: 28-volume-tracking-tonnage
plan: "01"
subsystem: api+frontend
tags: [tonnage, volume-tracking, sql, block-history]
dependency_graph:
  requires: []
  provides: [tonnage-field-on-block-workouts, tonnage-card-line-in-block-history]
  affects: [api/main.py, frontend/app.js]
tech_stack:
  added: []
  patterns: [LEFT JOIN subquery aggregation, COALESCE for nullable sum, conditional DOM element append]
key_files:
  created: []
  modified:
    - api/main.py
    - frontend/app.js
    - api/tests/test_endpoints.py
decisions:
  - "COALESCE wraps each subquery tonnage result to convert NULL (no sets) to 0 rather than propagating NULL through the outer sum"
  - "t3_sets includes all set_type values in the subquery — no WHERE filter on set_type per D-05"
  - "Frontend guard uses `!= null && > 0` so a workout with zero tonnage shows no tonnage line"
  - "Math.round().toLocaleString() produces locale-formatted integer (e.g. 5,820 lbs) matching terse stat prefix style"
metrics:
  duration: "204 seconds"
  completed: "2026-05-31"
  tasks_completed: 2
  files_modified: 3
---

# Phase 28 Plan 01: Volume Tracking — Tonnage SQL JOINs + Block History Card Line Summary

**One-liner:** Per-workout tonnage via three LEFT JOIN subqueries on t1/t2a/t3_sets tables, rendered as "Tonnage · N,NNN lbs" conditional stat line on Block History cards.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 (RED) | Failing tonnage tests | 34cbe17 | api/tests/test_endpoints.py |
| 1 (GREEN) | Extend get_block_workouts SQL to compute tonnage | 95c1b54 | api/main.py, api/tests/test_endpoints.py |
| 2 | Render tonnage stat line on Block History cards | 465b462 | frontend/app.js |

## What Was Built

### Task 1 — API: Tonnage SQL (TDD)

Extended `get_block_workouts` in `api/main.py` (GET `/api/v1/blocks/{id}/workouts`).

The single-line SELECT was replaced with a multi-line query adding three LEFT JOIN subqueries:

```sql
LEFT JOIN (SELECT workout_id, SUM(weight * reps_actual) AS t1_tonnage FROM t1_sets GROUP BY workout_id) t1s ON t1s.workout_id = workouts.id
LEFT JOIN (SELECT workout_id, SUM(weight * reps_actual) AS t2a_tonnage FROM t2a_sets GROUP BY workout_id) t2s ON t2s.workout_id = workouts.id
LEFT JOIN (SELECT workout_id, SUM(weight * reps_actual) AS t3_tonnage FROM t3_sets GROUP BY workout_id) t3s ON t3s.workout_id = workouts.id
```

The SELECT list adds:
```sql
COALESCE(t1s.t1_tonnage, 0) + COALESCE(t2s.t2a_tonnage, 0) + COALESCE(t3s.t3_tonnage, 0) AS tonnage
```

`dict(r)` row conversion includes the new column automatically — no other return-path changes needed.

Three pytest tests added to `TestBlockWorkoutsTonnage`:
- `test_tonnage_present_as_zero_when_no_sets` — verifies COALESCE zero-sum path
- `test_tonnage_computed_from_t1_sets` — verifies correct arithmetic (300*10 + 270*3 = 3810)
- `test_tonnage_combines_t1_t2a_t3_sets` — verifies all three tables contribute (1500+1480+1620 = 4600)

### Task 2 — Frontend: Tonnage Card Line

Inserted a conditional block in `openBlockHistory()` in `frontend/app.js` immediately after the `session_rpe` block and before `deleteBtn`:

```javascript
if (workout.tonnage != null && workout.tonnage > 0) {
  const tonnageLine = document.createElement('p');
  tonnageLine.className = 'block-card-line';
  tonnageLine.textContent = 'Tonnage · ' + Math.round(workout.tonnage).toLocaleString() + ' lbs';
  card.appendChild(tonnageLine);
}
```

Card ordering is preserved: date → duration → RPE → tonnage → delete button.

## Verification Results

- `grep -A 40 "def get_block_workouts" api/main.py | grep -c "LEFT JOIN"` → **3**
- `grep -c "workout\.tonnage" frontend/app.js` → **2**
- `python3 -m pytest api/tests/ -q` → **333 passed**
- All 3 tonnage-specific tests pass (zero case + t1 case + combined case)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed incomplete t2a_sets payload in test**
- **Found during:** Task 1 GREEN phase — third tonnage test failed with `sqlite3.IntegrityError: NOT NULL constraint failed: t2a_sets.tm_used`
- **Issue:** The `test_tonnage_combines_t1_t2a_t3_sets` test payload omitted `tm_used` and `pct_used` required by the t2a_sets table schema
- **Fix:** Added `"tm_used": 295.0, "pct_used": 0.628` to match the NOT NULL schema constraint
- **Files modified:** `api/tests/test_endpoints.py`
- **Commit:** 95c1b54

## TDD Gate Compliance

- RED gate: commit `34cbe17` — `test(028-01): add failing tonnage tests` (3 tests failing, confirmed before implementation)
- GREEN gate: commit `95c1b54` — `feat(028-01): extend get_block_workouts SQL` (3 tests passing, 333 total passing)

## Known Stubs

None — tonnage is computed from real DB set data via SQL aggregation. The frontend reads `workout.tonnage` directly from the API response with no mock data.

## Threat Flags

None — this plan was fully within the accepted threat model. The new SQL is a read-only aggregation SELECT; no new write paths, auth paths, or network endpoints were introduced.

## Self-Check: PASSED

- `api/main.py` contains "LEFT JOIN" (3 occurrences), "COALESCE", "SUM(weight * reps_actual)", "AS tonnage"
- `frontend/app.js` contains `workout.tonnage` (2 occurrences), `tonnageLine`, `toLocaleString`, `Tonnage ·`
- `api/tests/test_endpoints.py` contains `TestBlockWorkoutsTonnage` class with 3 test methods
- Commits 34cbe17, 95c1b54, 465b462 all present in git log
