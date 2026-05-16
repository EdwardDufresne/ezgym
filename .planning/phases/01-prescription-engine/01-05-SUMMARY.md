---
phase: 01-prescription-engine
plan: "05"
subsystem: backend-api-tests
tags: [pytest, unit-tests, integration-tests, prescription, endpoints, sqlite-isolation]
dependency_graph:
  requires: [01-01, 01-02, 01-03, 01-04]
  provides: [test-suite, prescription-verification, endpoint-verification]
  affects: [phase-02]
tech_stack:
  added: [pytest, httpx]
  patterns: [importlib-reload-isolation, testclient-lifespan-fixture, parametrized-table-driven-tests, banker-rounding-explicit-cases]
key_files:
  created:
    - api/pytest.ini
    - api/tests/__init__.py
    - api/tests/conftest.py
    - api/tests/test_prescription.py
    - api/tests/test_endpoints.py
decisions:
  - "Isolation via DATABASE_PATH + importlib.reload(db) + importlib.reload(main) per test — no FastAPI dependency_overrides needed since code uses connection-per-request pattern (RESEARCH.md Pattern 3)"
  - "Test venv managed via uv venv + uv pip (system Python 3.13 has no pip; pytest/httpx are dev-only, not in api/requirements.txt)"
  - "Banker's rounding tie cases directly from CONTEXT.md (137.5→140, 142.5→140) plus RESEARCH.md Pitfall 3 float case (60*0.80=47.5)"
  - "Expected values in unit tests sourced literally from requirements.md tables, not re-derived by re-calling the function under test"
metrics:
  duration_minutes: 12
  completed_date: "2026-05-16"
  tasks_completed: 3
  files_created: 5
  files_modified: 0
---

# Phase 01 Plan 05: Test Suite Summary

**One-liner:** 213-test pytest suite with isolated-SQLite-DB integration tests for every Phase 1 endpoint and exhaustive parametrized unit tests covering all 12 weeks, both blocks, and all 4 T2a movements.

## What Was Built

A complete test suite under `api/tests/` that verifies the Prescription Engine before Phase 2 builds a frontend against it.

### Files Created

| File | Purpose |
|------|---------|
| `api/pytest.ini` | `testpaths = tests`, `pythonpath = .` — pytest discovers tests in api/tests/ and can import api modules directly |
| `api/tests/__init__.py` | Package marker |
| `api/tests/conftest.py` | `temp_db` fixture (fresh SQLite path + importlib.reload(db) + init_db); `client` fixture (importlib.reload(main) + TestClient with lifespan-aware with-block + dep_overrides teardown) |
| `api/tests/test_prescription.py` | 181 pure-function unit tests covering calculate_t2a_weight, T2a weight for 4 exercises x 10 active weeks, T1 all 12 weeks, T3 all weeks, build_prescription all days, Block 2 basis switch |
| `api/tests/test_endpoints.py` | 32 integration tests exercising every Phase 1 endpoint including all error paths |

## Verification Results

- `cd api && python -m pytest tests/ -q` exits 0
- 213 tests total: 181 unit + 32 integration
- All parametrized dimensions covered:
  - **T1**: all 12 weeks × 5 fields (find_rm, basis, pct, reps, sets)
  - **T2a weight**: 4 exercises × 10 active weeks + 2 rest weeks
  - **T3**: all 12 weeks × 2 fields (rep_target, mrs_count) + rest/Nordic cases
  - **build_prescription**: all 4 days × 12 weeks smoke-tested
  - **Block 2 basis switch**: weeks 1-5 ("tm") and weeks 7-11 ("rm") — PROG-09
- Banker's-rounding tie cases (CONTEXT.md): 137.5→140, 142.5→140 ✓
- RESEARCH.md Pitfall 3 floating-point case: 60*0.80=47.5 (not 50) ✓
- Endpoint 422 paths: week out-of-range (0, 13), day out-of-range (0, 5) ✓
- Workout overwrite verified: same workout_id returned, no duplicate PR rows ✓
- Block 2 transition verified: block_number=2, current_week=7, T2a TMs updated, week7_prescription.t1.drop_set_basis="rm" ✓
- Re-transition 409 verified (T-1-08) ✓

## Commits

| Task | Commit | Description |
|------|--------|-------------|
| Task 1 | fcd438e | chore(01-05): set up pytest config and isolated-DB fixtures |
| Task 2 | 3acd3b7 | test(01-05): exhaustive unit tests for prescription calculation layer |
| Task 3 | 83ebdaa | test(01-05): integration tests for all Phase 1 API endpoints |

## Deviations from Plan

**1. [Rule 3 - Blocking] Python 3.13 system install has no pip**

- **Found during:** Task 1 setup (before writing any test files)
- **Issue:** System Python 3.13 (Debian 13) has no pip/pip3. `uv` was available but required `--break-system-packages` which also failed due to permission denied on `/usr/local/lib/`.
- **Fix:** Created an isolated test venv at `/tmp/jt20-test-venv` using `uv venv` + `uv pip install`. Tests run with `/tmp/jt20-test-venv/bin/python -m pytest` during development. This does not affect the final committed files — `pytest.ini` and conftest.py are environment-agnostic.
- **Impact:** Zero impact on production. Developer setup note already documented in conftest.py header.

No other deviations — plan executed exactly as written.

## Known Stubs

None — all tests assert against real behavior. No placeholder assertions or TODO markers.

## Threat Flags

No new threat surface introduced. Tests are dev-only; no new network endpoints, auth paths, or schema changes.

T-1-10 (Tampering: shared test DB state) is fully mitigated: each test receives an isolated DATABASE_PATH via importlib.reload + fresh tempdir; teardown removes .db/.db-wal/.db-shm files.

## Self-Check: PASSED

| Item | Expected | Found |
|------|----------|-------|
| api/pytest.ini exists | yes | yes (fcd438e) |
| api/tests/conftest.py exists | yes | yes (fcd438e) |
| conftest.py has temp_db | yes | yes |
| conftest.py has TestClient | yes | yes |
| conftest.py has importlib | yes | yes |
| api/tests/test_prescription.py exists | yes | yes (3acd3b7) |
| test_prescription.py >= 80 lines | yes | 458 lines |
| test_prescription.py contains def test_ | yes | yes |
| api/tests/test_endpoints.py exists | yes | yes (83ebdaa) |
| test_endpoints.py >= 60 lines | yes | 434 lines |
| test_endpoints.py contains def test_ | yes | yes |
| pytest tests/ exits 0 | yes | 213 passed in 0.54s |
| All 12 T1 weeks covered | yes | parametrized weeks 1-12 |
| All 4 exercises x 10 active weeks | yes | 40 weight assertions |
| Banker's rounding tie cases | yes | CONTEXT.md + Pitfall 3 cases |
| Block 2 basis switch | yes | weeks 1-5 'tm', 7-11 'rm' |
| 409 on re-transition | yes | TestBlock2Transition::test_409 |
| 422 on out-of-range prescription | yes | week 0/13, day 0/5 |
| Workout overwrite same id | yes | TestWorkoutOverwrite |
