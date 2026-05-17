---
phase: 03-pr-tracking-history
plan: 01
subsystem: api
tags: [fastapi, sqlite, pr-tracking, rep-maxes, block-history]

requires:
  - phase: 01-prescription-engine
    provides: "workouts.py PR logic, rep_maxes schema, blocks/db/prescription modules"

provides:
  - "POST /workouts returns split new_alltime_prs and new_block_prs with date field"
  - "GET /api/v1/rep-maxes/{lift} — all-time records per rep target for a lift (API-13)"
  - "GET /api/v1/rep-maxes/{lift}/block/{block_id} — block-scoped records (API-14)"
  - "GET /api/v1/blocks — block history list with starting_tms and final_1rms"
  - "GET /api/v1/blocks/{id}/summary — T1 and T2a progression for any block"

affects:
  - 03-pr-tracking-history
  - phase 3 frontend plans

tech-stack:
  added: []
  patterns:
    - "ALLOWED_LIFTS set constant for path-param validation (T-03-01 mitigation)"
    - "N+1 per-block final_1rms query accepted for solo-user bounded data set (T-03-04)"
    - "Week-join pattern: rep_maxes.workout_id → workouts.week for T1 progression bucketing"
    - "get_t2a_prescription(1, tm, exercise) for T2a starting_weight calculation"

key-files:
  created: []
  modified:
    - api/workouts.py
    - api/main.py
    - api/tests/test_endpoints.py

key-decisions:
  - "update_rep_maxes returns date key (logged_at ISO) in each PR dict for celebration modal"
  - "save_workout splits new_prs into new_alltime_prs/new_block_prs before return; internal variable name new_prs retained inside update_rep_maxes helper"
  - "ALLOWED_LIFTS constant defined at module level for reuse across both rep-maxes endpoints"
  - "block_id path param in rep-maxes/block endpoint not validated against existence (T-03-03 accepted — single user, no cross-tenant risk)"
  - "T2a starting_weight in block summary derived via prescription.get_t2a_prescription(1, tm, exercise) — reuses prescription module, no duplication"
  - "Week-6/week-12 1RM cutoff: week <= 6 goes to week6_1rm, week >= 7 goes to week12_1rm"

patterns-established:
  - "Pattern: All new endpoints close connection in try/finally block"
  - "Pattern: All SQL uses ? placeholders throughout (T-03-02 mitigation enforced)"
  - "Pattern: GET /blocks registered as @app.get — FastAPI handles GET/POST method distinction on same path automatically"

requirements-completed: [PR-01, PR-07, API-13, API-14]

duration: 9min
completed: 2026-05-16
---

# Phase 3 Plan 01: PR Tracking & History — Backend API Summary

**Split POST /workouts PR response into new_alltime_prs/new_block_prs arrays with dates, and added four read endpoints — rep-maxes by lift (API-13), rep-maxes by lift+block (API-14), block history list, and block progression summary — all with parameterized SQL and lift validation.**

## Performance

- **Duration:** ~9 min
- **Started:** 2026-05-16T23:22:23Z
- **Completed:** 2026-05-16T23:30:45Z
- **Tasks:** 3
- **Files modified:** 3

## Accomplishments

- `save_workout()` now returns `new_alltime_prs` and `new_block_prs` split from the internal PR list; each PR entry carries a `date` field for the celebration modal
- Added four new read endpoints: API-13, API-14, GET /blocks, GET /blocks/{id}/summary — all tested, all returning correct shapes
- Full test suite: 219 tests (all passing); endpoint suite grew from 32 to 38 tests

## Task Commits

Each task was committed atomically:

1. **Task 1: Split POST /workouts PR response** - `59404c0` (feat)
2. **Task 2: Add rep-maxes endpoints API-13 and API-14** - `02a6420` (feat)
3. **Task 3: Add GET /blocks and GET /blocks/{id}/summary** - `e11119e` (feat)

_Note: TDD tasks each had RED (test update) included in their feat commit (tests + implementation committed together after GREEN passed)._

## Files Created/Modified

- `api/workouts.py` — `update_rep_maxes` adds `date` key; `save_workout` returns split PR arrays
- `api/main.py` — Added ALLOWED_LIFTS constant; get_blocks_list, get_block_summary, get_rep_maxes_by_lift, get_rep_maxes_by_lift_and_block endpoints; updated module/handler docstrings
- `api/tests/test_endpoints.py` — Updated 2 existing PR tests to assert new_alltime_prs/new_block_prs; added TestRepMaxesEndpoints (3 tests), TestBlockHistoryEndpoints (3 tests)

## Decisions Made

- `ALLOWED_LIFTS` placed as a module-level constant (not inline per handler) for reuse across both rep-maxes endpoints and any future validation needs
- `T-03-03` accepted: block_id path params on rep-maxes/block and summary endpoints do not validate block existence (returns empty list or 404 naturally from data absence); single-user self-hosted app has no cross-tenant risk
- `T-03-04` accepted: N+1 final_1rms sub-query per block in GET /blocks is bounded to tens of blocks over the lifetime of the app; no optimization needed
- T2a `starting_weight` computed via `prescription.get_t2a_prescription(1, tm, exercise)` to reuse existing rounding and percentage logic rather than duplicating the 0.50 constant inline

## Deviations from Plan

None — plan executed exactly as written. All acceptance criteria met on first implementation pass.

## Issues Encountered

- No system Python with pip available on host; resolved by running tests inside `python:3.12-slim` Docker container mounted with the worktree's `api/` directory. Tests pass identically in container environment (same Python 3.12, same FastAPI version as production image).

## Threat Surface Scan

All new endpoints introduce new HTTP paths. Review against plan's threat model:
- `GET /rep-maxes/{lift}` — lift validated against ALLOWED_LIFTS (T-03-01 mitigated)
- `GET /rep-maxes/{lift}/block/{block_id}` — lift validated; block_id untrusted but bounded by SQLite filter (T-03-02 mitigated via ? placeholders; T-03-03 accepted)
- `GET /blocks` — no path params; returns all blocks (single-user app, T-03-03 accepted)
- `GET /blocks/{id}/summary` — raises 404 for missing block; all SQL parameterized (T-03-02 mitigated)

No new threat surface beyond what was already in the plan's STRIDE register.

## Next Phase Readiness

- All four backend endpoints required by Phase 3 frontend plans are now implemented and tested
- `new_alltime_prs` and `new_block_prs` response fields ready for PR celebration modal wiring (Plan 03-02)
- Block summary endpoint handles both in-progress and completed blocks correctly
- No blockers for Phase 3 frontend plans

## Self-Check: PASSED

- api/workouts.py: FOUND
- api/main.py: FOUND
- api/tests/test_endpoints.py: FOUND
- 03-01-SUMMARY.md: FOUND
- Commit 59404c0 (Task 1): FOUND
- Commit 02a6420 (Task 2): FOUND
- Commit e11119e (Task 3): FOUND

---
*Phase: 03-pr-tracking-history*
*Completed: 2026-05-16*
