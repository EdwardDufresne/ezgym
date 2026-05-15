---
phase: 1-prescription-engine
plan: 04
type: execute
wave: 3
depends_on: ["1-02", "1-03"]
files_modified:
  - api/main.py
  - api/workouts.py
autonomous: true
requirements: [API-08, API-10, API-15, PROG-08, PROG-09]
must_haves:
  truths:
    - "GET /api/v1/prescription/{week}/{day} returns the full T1/T2a/T3 prescription for that week and day"
    - "GET /api/v1/blocks/{id}/t2a-weights returns calculated T2a weights for all four exercises for the current week"
    - "POST /api/v1/workouts persists a workout with all T1/T2a/T3 sets and returns any new PRs"
    - "PUT /api/v1/blocks/{id}/transition-to-block-2 atomically sets block 2, week 7, updates T2a TMs, and returns the week 7 prescription"
  artifacts:
    - path: api/workouts.py
      provides: "Workout persistence and rep-max update data-access layer"
      min_lines: 90
    - path: api/main.py
      provides: "Prescription, t2a-weights, workouts, and block-2-transition endpoints"
      contains: "transition-to-block-2"
  key_links:
    - from: api/main.py
      to: api/prescription.py
      via: "build_prescription for the prescription endpoint"
      pattern: "build_prescription"
    - from: api/main.py
      to: api/workouts.py
      via: "save_workout for the workout-logging endpoint"
      pattern: "save_workout"
---

<objective>
Implement the data-facing endpoints: the prescription endpoint (API-15, the most complex
piece per CONTEXT.md), the T2a weights endpoint (API-08), workout logging with rep-max
updates (API-10), and the atomic Block 1->2 transition (PROG-08/09). These wire the pure
prescription layer (plan 02) and block layer (plan 03) into the user-facing API.

Purpose: Complete the Prescription Engine's API surface so Phase 2's frontend has stable
endpoints to integrate against. The Block 2 transition is the locked atomic single-call
workflow from CONTEXT.md.
Output: Four endpoints in `main.py`, backed by a new `workouts.py` data-access module.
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
build_prescription(week:int, day:int, block:dict) -> dict   # {t1, t2a, t3a, t3b, warmups}
get_t2a_prescription(week:int, t2a_tm:float, exercise:str) -> dict
calculate_t2a_weight(tm:float, percentage:float, rounding_precision:float) -> float
T2A_ROUNDING: dict   # exercise -> 5.0 or 2.5
DAY_EXERCISES: dict  # day -> {lift, t1_name, t2a_exercise, t2a_unit, t3a, t3b}

<!-- From api/blocks.py (plan 03): -->
get_block(block_id:int) -> dict | None
get_current_block() -> dict | None
row_to_dict(row) -> dict

<!-- From api/db.py (plan 01): db.get_connection() — WAL, foreign_keys ON, synchronous=NORMAL, row_factory=Row; db.init_db() -->
<!-- Tables (api/schema.sql): workouts, t1_sets, t2a_sets, t3_sets, rep_maxes -->
<!-- rep_maxes columns: id, block_id, lift, reps, weight, logged_at, workout_id, is_alltime -->
</interfaces>
</context>

<tasks>

<task type="auto">
  <name>Task 1: Build workout persistence and rep-max layer</name>
  <files>api/workouts.py</files>
  <read_first>
    - api/db.py (get_connection)
    - api/schema.sql (workouts, t1_sets, t2a_sets, t3_sets, rep_maxes column definitions)
    - requirements.md (lines 283-342: workouts/t1_sets/t2a_sets/t3_sets/rep_maxes tables; lines 381-395: POST /workouts behavior — rep_maxes update + return new PRs; lines 213-221: PR categories)
    - .planning/phases/1-prescription-engine/1-CONTEXT.md (duplicate-day overwrite decision: workout_id present = update, absent = create)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Anti-Patterns lines 516-523 — parameterized `?` queries only; API Endpoint Design POST /workouts lines 850-880 — request/response shape, overwrite behavior)
  </read_first>
  <action>
    Write `api/workouts.py` with these data-access functions (each opens a `db.get_connection()`).
    Use `?` parameterized queries for every statement — never string interpolation
    (RESEARCH.md Anti-Patterns, threat T-1-01).

    `save_workout(payload: dict) -> dict`: persists a full workout in a SINGLE transaction.
    The payload contains `block_id`, `week`, `day`, `lift`, optional `notes`, optional
    `workout_id`, and lists `t1_sets`, `t2a_sets`, `t3_sets`.
    - If `workout_id` is present (CONTEXT.md duplicate-day overwrite): DELETE existing
      t1_sets/t2a_sets/t3_sets for that workout_id, UPDATE the workouts row, reuse the id.
    - If absent: INSERT a new workouts row (`logged_at` = now UTC ISO 8601).
    - Insert child rows into t1_sets (set_type, set_number, weight, reps_target,
      reps_actual, is_amrap, drop_set_basis), t2a_sets (exercise, tm_used, pct_used, weight,
      reps_target, reps_actual, completed), t3_sets (exercise, set_type, set_number, weight,
      reps_actual, quality) — column names verbatim from schema.
    - Then call `update_rep_maxes(...)` (below) and return
      `{"workout_id": id, "new_prs": [...]}`. Commit once at the end; rollback on error.
    No RM-value validation (CONTEXT.md: trust user input).

    `update_rep_maxes(conn, workout_id, block_id, lift, t1_sets) -> list[dict]`: from the
    T1 sets, find rm_attempt-type sets with reps in {1,2,3,4,5,6,8,10}. For each, compare
    weight against existing rep_maxes:
    - Block PR: heaviest weight for this (block_id, lift, reps). Insert a rep_maxes row.
    - All-time PR: heaviest weight for this (lift, reps) across ALL blocks. If the new
      weight beats it, set `is_alltime`=1 on the new row and set `is_alltime`=0 on the
      previous all-time holder for that (lift, reps). Otherwise `is_alltime`=0.
    Insert rep_maxes rows with logged_at = now ISO. Return a list of new-PR dicts
    `{lift, reps, weight, is_alltime}` — these are surfaced to the frontend for celebration.
    Satisfies PR tracking groundwork (rep_maxes maintenance per requirements.md lines 213-221).

    `get_alltime_rm(conn, lift, reps) -> float | None`: heaviest rep_maxes weight where
    is_alltime=1 for that lift/reps. Used by the prescription endpoint (Task 2).

    `get_block_rm(conn, block_id, lift, reps) -> float | None`: heaviest rep_maxes weight
    for a block/lift/reps. Used to supply Block 2 "target to beat" data.
  </action>
  <verify>
    <automated>cd api && DATABASE_PATH=/tmp/jt20_wk_test.db python3 -c "import db; db.init_db(); import blocks,workouts; b=blocks.create_block({'tm_squat':315,'tm_bench':225,'tm_deadlift':405,'tm_ohp':155,'t2a_tm_rdl':295,'t2a_tm_bss':75,'t2a_tm_db_bench':60,'t2a_tm_db_ohp':45}); res=workouts.save_workout({'block_id':b['id'],'week':1,'day':1,'lift':'squat','t1_sets':[{'set_type':'rm_attempt','set_number':1,'weight':300,'reps_target':None,'reps_actual':10,'is_amrap':0,'drop_set_basis':None}],'t2a_sets':[],'t3_sets':[]}); assert 'workout_id' in res and isinstance(res['new_prs'],list), res; assert any(p['reps']==10 and p['weight']==300 for p in res['new_prs']), res; import os; [os.remove(f) for f in ['/tmp/jt20_wk_test.db','/tmp/jt20_wk_test.db-wal','/tmp/jt20_wk_test.db-shm'] if os.path.exists(f)]; print('OK')"</automated>
  </verify>
  <acceptance_criteria>
    - `api/workouts.py` exposes `save_workout`, `update_rep_maxes`, `get_alltime_rm`, `get_block_rm`
    - `save_workout` inserts workouts + child set rows in one transaction; reuses id when `workout_id` given
    - `update_rep_maxes` inserts rep_maxes rows and flips `is_alltime` correctly on new all-time PRs
    - `save_workout` returns `{workout_id, new_prs}`
    - All SQL uses `?` placeholders, no string interpolation
    - Verify command passes
  </acceptance_criteria>
  <done>Workout persistence writes all set tables atomically and maintains rep_maxes with correct is_alltime flagging.</done>
</task>

<task type="auto">
  <name>Task 2: Wire prescription, t2a-weights, workouts, and Block 2 transition endpoints</name>
  <files>api/main.py</files>
  <read_first>
    - api/main.py (current state after plan 03: app, API_PREFIX, health + six block endpoints, Pydantic models)
    - api/prescription.py (build_prescription, get_t2a_prescription, DAY_EXERCISES — plan 02)
    - api/blocks.py (get_block, get_current_block, update_t2a_tms, get_completed_days — plan 03)
    - api/workouts.py (save_workout, get_alltime_rm, get_block_rm — Task 1)
    - requirements.md (lines 368-395: prescription + workout endpoint behaviors; lines 226-241: Block 1->2 transition rules)
    - .planning/phases/1-prescription-engine/1-CONTEXT.md (lines 78-104: Block 2 Transition locked workflow — exact request body and atomic backend steps)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Pattern 4 — lines 459-514: atomic transition-to-block-2 endpoint; API Endpoint Design — lines 765-846: prescription/t2a-weights response shapes; Open Questions #2 lines 919-922 + Assumption A3 lines 904-905: prescription endpoint block-context decision)
  </read_first>
  <action>
    Add four endpoints to `api/main.py`, all under `API_PREFIX`.

    `GET /api/v1/prescription/{week}/{day}` (API-15): RESEARCH.md (Open Question #2,
    Assumption A3) flags the block-context question — should this endpoint implicitly use
    the current active block, or accept an explicit `block_id`? Apply RESEARCH.md's
    recommendation: DEFAULT to the current active block AND accept an OPTIONAL
    `?block_id=N` query parameter for future historical-prescription lookups. Resolve the
    block: if `block_id` is given, `blocks.get_block(block_id)`; otherwise
    `blocks.get_current_block()`. Return HTTP 404 if no block is resolved. Call
    `prescription.build_prescription(week, day, block)`. Then enrich the T1 section with
    PR data from a DB connection: `all_time_rm` = `get_alltime_rm(conn, lift, find_rm)`.
    If `week >= 7` (Block 2), also add `block1_target` = the Block 1 RM for the equivalent
    rep target — `get_block_rm` against the parent run's Block 1. If no equivalent exists,
    return null for that field. Return the assembled prescription. Validate `week` is 1-12
    and `day` is 1-4 (return HTTP 422 otherwise — this IS a real bounds error, distinct
    from CONTEXT.md's "trust RM input" rule which only covers weights/reps).

    `GET /api/v1/blocks/{id}/t2a-weights` (API-08): load the block via `get_block` (404 if
    none). For its `current_week`, call `prescription.get_t2a_prescription` for each of the
    four exercises (rdl/bss/db_bench/db_ohp) using the block's matching `t2a_tm_*` field.
    Return `{week, weights: {rdl:{...}, bss:{...}, db_bench:{...}, db_ohp:{...}}}` per the
    RESEARCH.md shape (lines 827-840). Rest weeks (6/12) return rest markers per exercise.

    `POST /api/v1/workouts` (API-10): accept a Pydantic `WorkoutCreate` model with
    `block_id:int, week:int, day:int, lift:str, notes:str|None, workout_id:int|None`, and
    `t1_sets/t2a_sets/t3_sets` as `list[dict]` (loose dicts — set shapes vary by tier).
    Call `workouts.save_workout(payload)`. Return `{workout_id, new_prs}` with HTTP 201.
    No RM validation (CONTEXT.md).

    `PUT /api/v1/blocks/{id}/transition-to-block-2` (PROG-08/09): accept the exact
    CONTEXT.md request body — Pydantic `Block2Transition` with `t2a_tm_rdl:float,
    t2a_tm_bss:float, t2a_tm_db_bench:float, t2a_tm_db_ohp:float`. Follow RESEARCH.md
    Pattern 4 (lines 459-514): guard that the block exists (404) and `block_number == 1`
    (return HTTP 409 if already Block 2). In a SINGLE atomic DB transaction: set
    `block_number`=2, `current_week`=7, and update the four `t2a_tm_*` fields. Then build
    and include the week 7 / day 1 prescription in the response so the frontend can render
    the next workout immediately. Response shape:
    `{block: {...updated block...}, week7_prescription: {...}}`. This matches the CONTEXT.md
    locked workflow (frontend-triggered, single atomic call, response carries next-week
    prescription). The drop-set basis switch to "rm" is automatic — it falls out of
    `build_prescription` reading week 7 from T1_TABLE (PROG-09), no extra code needed.
    Add a `transition_to_block_2(block_id, t2a_tms)` helper to `api/blocks.py` if the
    multi-field atomic update is cleaner there; otherwise inline it in main.py.
  </action>
  <verify>
    <automated>cd api && pip install -q fastapi 'httpx<1' 2>/dev/null; cd api && DATABASE_PATH=/tmp/jt20_p4_test.db python3 -c "from fastapi.testclient import TestClient; import main; c=TestClient(main.app); b=c.post('/api/v1/blocks',json={'tm_squat':315,'tm_bench':225,'tm_deadlift':405,'tm_ohp':155,'t2a_tm_rdl':295,'t2a_tm_bss':75,'t2a_tm_db_bench':60,'t2a_tm_db_ohp':45}).json(); bid=b['id']; pr=c.get('/api/v1/prescription/3/1'); assert pr.status_code==200, (pr.status_code,pr.text); assert 't1' in pr.json() and 't2a' in pr.json(); assert c.get('/api/v1/prescription/13/1').status_code==422; tw=c.get(f'/api/v1/blocks/{bid}/t2a-weights'); assert tw.status_code==200, tw.text; wk=c.post('/api/v1/workouts',json={'block_id':bid,'week':1,'day':1,'lift':'squat','t1_sets':[{'set_type':'rm_attempt','set_number':1,'weight':300,'reps_actual':10,'is_amrap':0}],'t2a_sets':[],'t3_sets':[]}); assert wk.status_code==201, wk.text; tr=c.put(f'/api/v1/blocks/{bid}/transition-to-block-2',json={'t2a_tm_rdl':310,'t2a_tm_bss':80,'t2a_tm_db_bench':65,'t2a_tm_db_ohp':50}); assert tr.status_code==200, tr.text; assert tr.json()['block']['block_number']==2 and tr.json()['block']['current_week']==7; assert 'week7_prescription' in tr.json(); import os; [os.remove(f) for f in ['/tmp/jt20_p4_test.db','/tmp/jt20_p4_test.db-wal','/tmp/jt20_p4_test.db-shm'] if os.path.exists(f)]; print('OK')"</automated>
  </verify>
  <acceptance_criteria>
    - `GET /api/v1/prescription/{week}/{day}` returns 200 with t1/t2a/t3 sections; 422 for out-of-range week/day
    - Prescription endpoint defaults to the current active block and accepts an optional `?block_id=N` query param
    - `GET /api/v1/blocks/{id}/t2a-weights` returns calculated weights for all four exercises
    - `POST /api/v1/workouts` returns 201 with `{workout_id, new_prs}`
    - `PUT /api/v1/blocks/{id}/transition-to-block-2` sets block_number=2, current_week=7, updates T2a TMs, returns `week7_prescription`; returns 409 if already Block 2
    - Block 2 prescription shows `drop_set_basis == "rm"`
    - Verify command passes
  </acceptance_criteria>
  <done>Prescription, t2a-weights, workout-logging, and atomic Block 2 transition endpoints all respond correctly.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| client → API | Workout payloads and path/query params cross from the browser into FastAPI handlers; untrusted input |
| API → SQLite | Workout/rep-max writes and prescription reads cross into the database |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-1-06 | Tampering | save_workout / update_rep_maxes SQL | mitigate | All statements use `?` parameterized queries — no string interpolation (RESEARCH.md Anti-Patterns) |
| T-1-07 | Tampering | prescription endpoint week/day path params | mitigate | Validate week in [1,12] and day in [1,4]; return 422 on out-of-range (RESEARCH.md Known Threat Patterns) |
| T-1-08 | Elevation of Privilege | transition-to-block-2 endpoint | mitigate | Guard `block_number == 1`; return 409 if already Block 2 — prevents re-running the transition and double-mutating TMs |
| T-1-09 | Tampering | POST /workouts overwrite path | accept | Locked CONTEXT.md decision — `workout_id` present overwrites; no RM-value validation; frontend owns the confirmation dialog |
</threat_model>

<verification>
- TestClient: create block -> GET prescription -> GET t2a-weights -> POST workout -> PUT transition-to-block-2
- Block 2 transition response carries the week 7 prescription with `drop_set_basis == "rm"`
- POST /workouts returns `new_prs` and updates rep_maxes
- Out-of-range week/day to prescription endpoint returns 422
- Prescription endpoint resolves the current block by default, optional `?block_id` honored
</verification>

<success_criteria>
- API-08/10/15 implemented and verifiable
- Block 1->2 transition is atomic and matches the CONTEXT.md locked workflow exactly
- PROG-08 (T2a TM update at transition) and PROG-09 (basis switch) satisfied
- Full Phase 1 API surface complete and integration-tested via TestClient
</success_criteria>

<output>
Create `.planning/phases/1-prescription-engine/1-04-SUMMARY.md` when done
</output>
