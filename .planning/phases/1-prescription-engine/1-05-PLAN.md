---
phase: 1-prescription-engine
plan: 05
type: execute
wave: 4
depends_on: ["1-02", "1-04"]
files_modified:
  - api/tests/test_prescription.py
  - api/tests/test_endpoints.py
  - api/tests/conftest.py
  - api/pytest.ini
autonomous: true
requirements: [PROG-02, PROG-03, PROG-05, PROG-09]
must_haves:
  truths:
    - "Unit tests cover calculate_t2a_weight for both blocks, all 12 weeks, and all 4 T2a movements"
    - "Unit tests verify T1 prescription (RM target, drop-set basis, percentage, reps, sets) for all 12 weeks"
    - "Integration tests exercise the full endpoint surface via TestClient against an isolated SQLite database"
    - "pytest exits 0 with the full suite passing"
  artifacts:
    - path: api/tests/test_prescription.py
      provides: "Unit tests for the pure prescription calculation layer"
      min_lines: 80
      contains: "def test_"
    - path: api/tests/test_endpoints.py
      provides: "Integration tests for all Phase 1 API endpoints"
      min_lines: 60
      contains: "def test_"
    - path: api/tests/conftest.py
      provides: "pytest fixtures: isolated SQLite DB and TestClient"
  key_links:
    - from: api/tests/test_prescription.py
      to: api/prescription.py
      via: "import the calculation functions under test"
      pattern: "import prescription"
    - from: api/tests/conftest.py
      to: api/main.py
      via: "TestClient(main.app) fixture with an isolated DATABASE_PATH"
      pattern: "TestClient"
---

<objective>
Build the Phase 1 test suite: exhaustive unit tests for the prescription calculation layer
(ROADMAP success criterion 6 — all 12 weeks, both blocks, all 4 lifts) and integration
tests for every API endpoint. This is the verification gate that proves the Prescription
Engine is correct before Phase 2 builds a frontend against it.

Purpose: The prescription logic is the most complex and most consequential piece — a wrong
percentage or rounding error propagates into every workout. Exhaustive tests lock
correctness. CONTEXT.md Open Question 2 and RESEARCH.md (Pattern 3 — Testing) call for both
parametrized unit coverage of the pure functions and TestClient-driven integration coverage
of the endpoints.
Output: A passing pytest suite under `api/tests/`.
</objective>

<execution_context>
@$HOME/.claude/get-shit-done/workflows/execute-plan.md
@$HOME/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@.planning/ROADMAP.md
@.planning/REQUIREMENTS.md
@requirements.md
@.planning/phases/1-prescription-engine/1-CONTEXT.md
@.planning/phases/1-prescription-engine/1-RESEARCH.md

<interfaces>
<!-- From api/prescription.py (plan 02): -->
calculate_t2a_weight(tm, percentage, rounding_precision) -> float
get_t1_prescription(week) -> dict
get_t2a_prescription(week, t2a_tm, exercise) -> dict
get_t3_prescription(week, day) -> dict
build_prescription(week, day, block) -> dict
T1_TABLE, T2A_TABLE, T3_TABLE, DAY_EXERCISES, T2A_ROUNDING  # constant dicts

<!-- From api/db.py (plan 01): db.get_connection(), db.init_db(), db.DATABASE_PATH (env-driven) -->
<!-- All endpoints under /api/v1 (plans 03 + 04):
  POST /blocks, GET /blocks/current, GET /blocks/{id}, PUT /blocks/{id}/advance-week,
  PUT /blocks/{id}/complete, PUT /blocks/{id}/t2a-tms, GET /blocks/{id}/t2a-weights,
  GET /prescription/{week}/{day}, POST /workouts, PUT /blocks/{id}/transition-to-block-2,
  GET /health -->
</interfaces>
</context>

<tasks>

<task type="auto">
  <name>Task 1: Set up pytest config and fixtures</name>
  <files>api/pytest.ini, api/tests/conftest.py</files>
  <read_first>
    - api/db.py (DATABASE_PATH env var, init_db, get_connection — fixtures must point DB at an isolated location)
    - api/main.py (app instance — TestClient fixture wraps it)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Pattern 3 — lines 378-409: testing with TestClient and FastAPI dependency_overrides; Recommended Project Structure lines 200-218: tests live outside api/)
  </read_first>
  <action>
    Create the `api/tests/` directory. Write `api/pytest.ini` setting `testpaths = tests`
    and adding the `api/` directory to the import path (`pythonpath = .`) so tests can
    `import prescription`, `import main`, `import db`, etc., when pytest runs from `api/`.

    Write `api/tests/conftest.py` with the test fixtures. RESEARCH.md Pattern 3 prescribes
    the official FastAPI testing approach: a `TestClient` wrapping `main.app` with each test
    running against an ISOLATED SQLite database. Because this codebase uses the
    connection-per-request pattern (`db.get_connection()` reading `DATABASE_PATH` from the
    environment) rather than a single injectable `get_db` dependency, isolation is achieved
    by pointing `DATABASE_PATH` at a fresh per-test database before `db` and `main` are
    imported. Implement two function-scoped fixtures:

    - `temp_db`: sets `os.environ["DATABASE_PATH"]` to a unique fresh path inside a
      `tempfile.mkdtemp()` directory, then `importlib.reload`s `db` so it re-reads the env
      var (modules cache `DATABASE_PATH` at import time — reload is required for isolation).
      Calls `db.init_db()` to create schema + WAL on the fresh file. Yields the path. On
      teardown removes the temp directory including the `.db`, `.db-wal`, and `.db-shm`
      sidecar files SQLite creates in WAL mode.
    - `client` (depends on `temp_db`): `importlib.reload`s `main` AFTER `DATABASE_PATH` is
      set and `db` is reloaded, then yields `TestClient(main.app)` inside a `with` block so
      the lifespan startup runs. RESEARCH.md notes the official `app.dependency_overrides`
      mechanism — if plan 01/03/04 expose any FastAPI `Depends`-injected DB accessor, prefer
      overriding it with an in-memory (`:memory:`) connection per RESEARCH.md Pattern 3
      lines 389-409; if the code stays connection-per-request with no `Depends`, the
      reload-with-temp-path approach above is the equivalent isolation guarantee. Clear
      `app.dependency_overrides` on teardown if any override was registered.

    Document at the top of conftest.py: the suite requires `pytest` and `httpx` —
    a developer runs `pip install pytest httpx` before invoking tests (these are not in
    `api/requirements.txt`, which stays minimal for the production image per RESEARCH.md
    Standard Stack).
  </action>
  <verify>
    <automated>test -f api/pytest.ini && test -f api/tests/conftest.py && grep -q "temp_db" api/tests/conftest.py && grep -q "TestClient" api/tests/conftest.py && grep -q "importlib" api/tests/conftest.py</automated>
  </verify>
  <acceptance_criteria>
    - `api/pytest.ini` exists with `testpaths` and `pythonpath` config
    - `api/tests/conftest.py` defines `temp_db` and `client` fixtures
    - Each test gets an isolated SQLite DB via a fresh `DATABASE_PATH` + `importlib.reload` (no shared state)
    - `client` fixture wraps `main.app` in a `TestClient` `with` block so the lifespan handler runs
    - Teardown removes the `.db`, `.db-wal`, and `.db-shm` files
  </acceptance_criteria>
  <done>pytest is configured; fixtures provide an isolated SQLite DB and a lifespan-aware TestClient per test.</done>
</task>

<task type="auto">
  <name>Task 2: Write exhaustive prescription unit tests</name>
  <files>api/tests/test_prescription.py</files>
  <read_first>
    - api/prescription.py (the functions and tables under test)
    - requirements.md (lines 66-172: the authoritative T1/T2a/T3 tables — tests assert against these exact values)
    - .planning/phases/1-prescription-engine/1-CONTEXT.md (banker's rounding examples — 137.5->140, 142.5->140)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Pattern 3 — lines 411-457: parametrized test examples for T1 prescription, drop-set basis, and calculate_t2a_weight including banker's-rounding tie cases; Pitfall 3 lines 684-690: floating-point edge cases at 2.5 precision)
  </read_first>
  <action>
    Write `api/tests/test_prescription.py` — pure-function unit tests, no DB needed. Use
    `pytest.mark.parametrize` for table-driven coverage (RESEARCH.md Pattern 3 shows the
    exact structure for each test below).

    `test_calculate_t2a_weight_*`: parametrized over a table of (tm, pct, precision,
    expected) cases that EXERCISES BANKER'S ROUNDING explicitly — include the CONTEXT.md
    tie cases and the RESEARCH.md Pattern 3 cases (lines 447-457): a value landing on x.5
    of a precision unit must round to the nearest even multiple. Cover barbell precision 5.0
    and DB precision 2.5. Include at least one case per direction (rounds up, rounds down,
    exact, half-to-even tie). Also include a RESEARCH.md Pitfall 3 floating-point case at
    2.5 precision.

    `test_t2a_weight_all_movements_all_weeks`: parametrize over all 4 T2a exercises
    (rdl precision 5.0; bss/db_bench/db_ohp precision 2.5) x all 10 active weeks
    (1-5, 7-11; weeks 6 and 12 are rest). For each, assert `get_t2a_prescription` returns a
    weight equal to `calculate_t2a_weight(tm, T2A_TABLE[week]['pct'], T2A_ROUNDING[ex])`.
    Use a representative TM per exercise. This is ROADMAP criterion 6's T2a coverage.

    `test_t1_prescription_all_12_weeks`: parametrize over weeks 1-12. Assert each week's
    `get_t1_prescription` returns the find_rm, drop_set_basis, drop_set_pct, reps_per_set,
    and sets matching requirements.md lines 70-81. Explicitly assert weeks 6 and 12 have no
    drop sets, weeks 1-5 basis is "tm", weeks 7-11 basis is "rm" (PROG-03/PROG-09).

    `test_t3_prescription_all_weeks`: assert T3 rep targets and mrs_count per week match
    requirements.md lines 151-164; assert weeks 7 and 12 are rest weeks; assert day-1 T3A
    (Nordic) is flagged `prescribed: False`.

    `test_build_prescription_all_days`: for each day 1-4, assert `build_prescription`
    resolves the correct T1 lift (squat/bench/deadlift/ohp) and the correct T2a exercise
    (rdl/bss/db_bench/db_ohp) from DAY_EXERCISES, and includes warm-up sets.

    `test_block2_basis_switch`: for weeks 7-11 assert `build_prescription` yields T1
    `drop_set_basis == "rm"`; for weeks 1-5 assert `"tm"` (PROG-09 explicit coverage).

    Every assertion compares against the literal value from requirements.md — do not
    derive expected values by re-running the function under test.
  </action>
  <verify>
    <automated>cd api && pip install -q pytest 'httpx<1' 2>/dev/null; cd api && python3 -m pytest tests/test_prescription.py -q</automated>
  </verify>
  <acceptance_criteria>
    - `test_prescription.py` contains parametrized tests covering all 12 weeks for T1 and T3
    - T2a weight tests cover all 4 movements x all active weeks, both rounding precisions
    - Banker's-rounding tie cases explicitly asserted (including a 2.5-precision floating-point case)
    - Block 2 basis switch covered
    - `python3 -m pytest tests/test_prescription.py` exits 0
  </acceptance_criteria>
  <done>The prescription layer has exhaustive parametrized unit coverage; pytest passes for all 12 weeks, both blocks, 4 lifts.</done>
</task>

<task type="auto">
  <name>Task 3: Write endpoint integration tests</name>
  <files>api/tests/test_endpoints.py</files>
  <read_first>
    - api/tests/conftest.py (the `client` and `temp_db` fixtures)
    - api/main.py (the full endpoint surface)
    - requirements.md (lines 350-395: endpoint table and key behaviors)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Pattern 3 — lines 378-409: TestClient usage; API Endpoint Design — lines 714-880: per-endpoint request/response contracts and status codes)
  </read_first>
  <action>
    Write `api/tests/test_endpoints.py` using the `client` fixture from conftest (each test
    gets an isolated SQLite DB — RESEARCH.md Pattern 3).

    `test_health`: GET /api/v1/health returns 200 and `{"status":"ok"}`.

    `test_block_lifecycle`: POST /api/v1/blocks (201), GET /blocks/current returns it with
    `completed_days == []`, GET /blocks/{id} returns it, PUT /advance-week returns 409
    (no days logged), PUT /complete sets status "completed".

    `test_prescription_endpoint`: create a block, GET /api/v1/prescription/{week}/{day} for
    a sample of weeks across both blocks (e.g. 1, 5, 7, 11) — assert 200 and presence of
    `t1`, `t2a`, `t3a`, `t3b`. Assert GET /prescription/13/1 and /prescription/1/5 return
    422 (out of range). Assert the optional `?block_id=N` query param resolves a specific
    block (RESEARCH.md Open Question #2 — endpoint defaults to current block, accepts
    explicit block_id).

    `test_t2a_weights_endpoint`: create a block, GET /blocks/{id}/t2a-weights returns 200
    with all four exercise keys.

    `test_workout_logging_and_prs`: POST /api/v1/workouts with a rm_attempt T1 set; assert
    201 and `new_prs` contains the logged RM. POST a second heavier workout for the same
    rep target; assert the new PR is flagged `is_alltime`.

    `test_workout_overwrite`: POST a workout, then POST again with the returned
    `workout_id`; assert the same id is returned and child sets are replaced not duplicated
    (CONTEXT.md duplicate-day overwrite).

    `test_block2_transition`: create a block, PUT /blocks/{id}/transition-to-block-2 with
    new T2a TMs; assert 200, `block.block_number == 2`, `block.current_week == 7`, the four
    `t2a_tm_*` fields updated, and a `week7_prescription` present with
    `t1.drop_set_basis == "rm"`. Then PUT transition-to-block-2 again on the same block and
    assert 409 (already Block 2 — RESEARCH.md Pattern 4 guard).
  </action>
  <verify>
    <automated>cd api && pip install -q pytest 'httpx<1' 2>/dev/null; cd api && python3 -m pytest tests/ -q</automated>
  </verify>
  <acceptance_criteria>
    - `test_endpoints.py` covers health, block lifecycle, prescription, t2a-weights, workout logging, overwrite, and Block 2 transition
    - Out-of-range prescription requests asserted to return 422; optional `?block_id` param exercised
    - Workout overwrite verified to replace (not duplicate) child sets
    - Re-running transition-to-block-2 asserted to return 409
    - `python3 -m pytest tests/` exits 0 with the full suite passing
  </acceptance_criteria>
  <done>Every Phase 1 endpoint has an integration test using an isolated DB; the full pytest suite passes.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| test process → SQLite | Tests create and tear down isolated SQLite databases — no trust boundary crossed at runtime, but isolation failures cause flaky correctness signals |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-1-10 | Tampering | shared test DB state | mitigate | Each test gets a fresh `DATABASE_PATH` + `importlib.reload`; teardown removes `.db`/`.db-wal`/`.db-shm` — prevents cross-test contamination masking real bugs |
| T-1-SC | Tampering | pip install pytest/httpx | accept | pytest and httpx are canonical multi-year PyPI packages (RESEARCH.md Package Legitimacy Audit — Approved); installed only in the dev/test environment, never in the production image |
</threat_model>

<verification>
- `cd api && python3 -m pytest tests/ -q` exits 0
- Prescription unit tests cover all 12 weeks, both blocks, all 4 lifts (ROADMAP criterion 6)
- Integration tests exercise every endpoint including error paths (409, 422) against isolated SQLite DBs
- Banker's-rounding tie cases explicitly verified
</verification>

<success_criteria>
- ROADMAP success criterion 6 satisfied: parametrized unit tests cover prescription calculation for all 12 weeks, both blocks, all 4 lifts
- Full endpoint surface integration-tested via TestClient with per-test DB isolation
- pytest suite green — Phase 1 verified correct before Phase 2 frontend work
</success_criteria>

<output>
Create `.planning/phases/1-prescription-engine/1-05-SUMMARY.md` when done
</output>
