---
phase: 1-prescription-engine
plan: 03
type: execute
wave: 2
depends_on: ["1-01"]
files_modified:
  - api/main.py
  - api/blocks.py
autonomous: true
requirements: [PROG-01, PROG-08, PROG-10, API-02, API-03, API-04, API-06, API-07, API-09]
must_haves:
  truths:
    - "POST /api/v1/blocks creates a 12-week block at week 1, block 1, with T1 and T2a TMs persisted"
    - "GET /api/v1/blocks/current returns the active block with its completed-day list for the current week"
    - "GET /api/v1/blocks/{id} returns full block metadata"
    - "PUT /api/v1/blocks/{id}/advance-week increments current_week only when all 4 days of the week are logged"
    - "PUT /api/v1/blocks/{id}/complete marks the block status completed and sets completed_at"
    - "PUT /api/v1/blocks/{id}/t2a-tms updates the four T2a TM fields"
  artifacts:
    - path: api/blocks.py
      provides: "Block CRUD and lifecycle data-access functions"
      min_lines: 90
    - path: api/main.py
      provides: "Block management API routes mounted under /api/v1"
      contains: "/blocks"
  key_links:
    - from: api/main.py
      to: api/blocks.py
      via: "import block data-access functions"
      pattern: "from blocks import|import blocks"
    - from: api/blocks.py
      to: api/db.py
      via: "get_connection for all queries"
      pattern: "get_connection"
---

<objective>
Implement the block lifecycle API: create a block, fetch current/by-id block state, advance
the week, complete a block, and update T2a TMs. These endpoints own the `blocks` table and
the week-advancement guard (no skipping — week advances only when all 4 days are logged).

Purpose: Block management is the user's entry point (PROG-01 start a block) and the
backbone of program periodization (PROG-08/10 transitions). Building it as a separate
plan from prescription/workout endpoints keeps each plan within context budget.
Output: Six block endpoints (API-02/03/04/06/07/09) wired into `main.py`, backed by `blocks.py`.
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
<!-- From api/db.py (plan 01). Use these directly — no exploration needed. -->
db.get_connection() -> sqlite3.Connection   # WAL mode, foreign_keys ON, synchronous=NORMAL, row_factory=sqlite3.Row, check_same_thread=False
db.init_db() -> None                        # called on app startup via lifespan handler, schema + WAL already created

<!-- From api/main.py (plan 01): app: FastAPI instance; API_PREFIX = "/api/v1"; lifespan handler -->
<!-- blocks table columns (api/schema.sql): id, started_at, completed_at, current_week,
     block_number, parent_run_id, status, tm_squat, tm_bench, tm_deadlift, tm_ohp,
     t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp (all t2a_tm_* are REAL) -->
<!-- workouts table: id, block_id, logged_at, week, day, lift, notes -->
</interfaces>
</context>

<tasks>

<task type="auto">
  <name>Task 1: Build block data-access layer</name>
  <files>api/blocks.py</files>
  <read_first>
    - api/db.py (get_connection — every function in blocks.py opens a connection through it)
    - api/schema.sql (blocks table column names and the workouts table for the completed-days query)
    - requirements.md (lines 260-281: blocks table; lines 226-241: Block transition rules)
    - .planning/phases/1-prescription-engine/1-CONTEXT.md (Error Handling decisions — flexible day order, permissive API)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Anti-Patterns lines 516-523 — parameterized `?` queries only; Pitfalls 4 and 5 lines 691-704 — GET /blocks/current must return the active block, advance-week guard on the 4-day count; Days-Logged Tracking lines 655-664 — completed days are DERIVED via SELECT DISTINCT, never stored)
  </read_first>
  <action>
    Write `api/blocks.py` with these data-access functions, each opening its own connection
    via `db.get_connection()` and closing it (use a `with` block or try/finally). Use `?`
    parameterized queries for every statement — never string interpolation (RESEARCH.md
    Anti-Patterns, threat T-1-01).

    `create_block(tms: dict) -> dict`: inserts a row into `blocks` with `started_at` =
    current UTC ISO 8601 (`datetime.now(timezone.utc).isoformat()`), `current_week`=1,
    `block_number`=1, `status`='active', `parent_run_id`=None, and the four T1 TM ints
    (tm_squat/tm_bench/tm_deadlift/tm_ohp) and four T2a TM reals (t2a_tm_rdl/t2a_tm_bss/
    t2a_tm_db_bench/t2a_tm_db_ohp) from the `tms` dict. Returns the created block as a dict.
    Satisfies PROG-01.

    `get_block(block_id: int) -> dict | None`: SELECT * FROM blocks WHERE id=?. Returns
    dict or None.

    `get_current_block() -> dict | None`: SELECT the most recent block WHERE status='active'
    `ORDER BY id DESC LIMIT 1` (RESEARCH.md Pitfall 4 — this exact query shape prevents
    returning a stale completed block). Returns dict or None.

    `get_completed_days(block_id: int, week: int) -> list[int]`: SELECT DISTINCT day FROM
    workouts WHERE block_id=? AND week=? — returns the list of day numbers logged this week.
    Completed days are DERIVED here, never stored (RESEARCH.md Days-Logged Tracking). Used by
    the current-block endpoint and the advance-week guard.

    `advance_week(block_id: int) -> dict`: reads the block; counts completed days for
    `current_week` via get_completed_days; if fewer than 4 distinct days, raise a
    `ValueError("week not complete")` (the endpoint maps this to HTTP 409 — RESEARCH.md
    Pitfall 5). Otherwise UPDATE current_week = current_week + 1 (cap at 12) and return the
    updated block. This is the no-skip-days guard (ROADMAP success criterion 5, PROG-02).

    `complete_block(block_id: int) -> dict`: UPDATE status='completed',
    completed_at=now-ISO. Returns the updated block.

    `update_t2a_tms(block_id: int, t2a_tms: dict) -> dict`: UPDATE the four t2a_tm_* fields.
    Returns the updated block. (This is the simple API-09 path; the atomic Block 1->2
    transition is a separate endpoint in plan 04.)

    Helper: `row_to_dict(row)` converting a `sqlite3.Row` to a plain dict for JSON responses.
  </action>
  <verify>
    <automated>cd api && DATABASE_PATH=/tmp/jt20_blocks_test.db python3 -c "import db; db.init_db(); import blocks; b=blocks.create_block({'tm_squat':315,'tm_bench':225,'tm_deadlift':405,'tm_ohp':155,'t2a_tm_rdl':295,'t2a_tm_bss':75,'t2a_tm_db_bench':60,'t2a_tm_db_ohp':45}); assert b['current_week']==1 and b['block_number']==1 and b['status']=='active', b; assert blocks.get_block(b['id'])['tm_squat']==315; assert blocks.get_current_block()['id']==b['id']; import os; [os.remove(f) for f in ['/tmp/jt20_blocks_test.db','/tmp/jt20_blocks_test.db-wal','/tmp/jt20_blocks_test.db-shm'] if os.path.exists(f)]; print('OK')"</automated>
  </verify>
  <acceptance_criteria>
    - `api/blocks.py` exposes `create_block`, `get_block`, `get_current_block`, `get_completed_days`, `advance_week`, `complete_block`, `update_t2a_tms`, `row_to_dict`
    - `create_block` persists a row with week=1, block_number=1, status='active', ISO started_at
    - `get_current_block` uses `WHERE status='active' ORDER BY id DESC LIMIT 1`
    - `advance_week` raises `ValueError` when fewer than 4 distinct days logged for the week
    - `complete_block` sets status='completed' and completed_at
    - All functions use `db.get_connection()`, close connections, and use `?` placeholders
    - Verify command passes
  </acceptance_criteria>
  <done>blocks.py provides all block lifecycle data access with the no-skip-days guard enforced.</done>
</task>

<task type="auto">
  <name>Task 2: Wire block endpoints into FastAPI</name>
  <files>api/main.py</files>
  <read_first>
    - api/main.py (current state: app instance, API_PREFIX, health endpoint, lifespan startup — created in plan 01)
    - api/blocks.py (the data-access functions created in Task 1)
    - requirements.md (lines 350-366: endpoint table; lines 368-395: key API behaviors)
    - .planning/REQUIREMENTS.md (API-02, API-03, API-04, API-06, API-07, API-09)
    - .planning/phases/1-prescription-engine/1-RESEARCH.md (Known Threat Patterns lines 963-970 — Pydantic gt=0 on TM fields; State of the Art lines 884-894 — Annotated dependency syntax)
  </read_first>
  <action>
    Add six routes to `api/main.py`, all under `API_PREFIX` ("/api/v1"). Import with
    `from blocks import create_block, get_block, get_current_block, get_completed_days,
    advance_week, complete_block, update_t2a_tms`.

    Define Pydantic request models in main.py:
    - `BlockCreate`: tm_squat:int, tm_bench:int, tm_deadlift:int, tm_ohp:int,
      t2a_tm_rdl:float, t2a_tm_bss:float, t2a_tm_db_bench:float, t2a_tm_db_ohp:float.
      Apply `gt=0` validators to all eight TM fields (RESEARCH.md Known Threat Patterns —
      reject negative/zero TMs; this is a structural bounds check, distinct from CONTEXT.md's
      "trust RM input" rule which only covers logged set weights/reps).
    - `T2aTmUpdate`: t2a_tm_rdl:float, t2a_tm_bss:float, t2a_tm_db_bench:float,
      t2a_tm_db_ohp:float, all `gt=0`.

    Endpoints:
    - `POST /api/v1/blocks` (API-02): body `BlockCreate`, calls `create_block`, returns the
      block dict, HTTP 201.
    - `GET /api/v1/blocks/current` (API-03): calls `get_current_block`. If None, return HTTP
      404 `{"detail":"no active block"}`. Otherwise return the block plus a
      `completed_days` field = `get_completed_days(block_id, block['current_week'])`.
      IMPORTANT: register this route BEFORE `GET /api/v1/blocks/{id}` so "current" is not
      captured as an id path param.
    - `GET /api/v1/blocks/{id}` (API-04): calls `get_block`; 404 if None.
    - `PUT /api/v1/blocks/{id}/advance-week` (API-06): calls `advance_week`; catch
      `ValueError` and return HTTP 409 `{"detail":"week not complete - all 4 days must be logged"}`.
      On success return the updated block.
    - `PUT /api/v1/blocks/{id}/complete` (API-07): calls `complete_block`, returns updated block.
    - `PUT /api/v1/blocks/{id}/t2a-tms` (API-09): body `T2aTmUpdate`, calls
      `update_t2a_tms`, returns updated block.

    Per CONTEXT.md the API is permissive — do NOT validate RM reasonableness or enforce day
    order. The only block-level guard is advance-week's 4-day completeness check (plus the
    Pydantic `gt=0` bounds check on TM fields).
  </action>
  <verify>
    <automated>cd api && pip install -q fastapi 'httpx<1' 2>/dev/null; cd api && DATABASE_PATH=/tmp/jt20_ep_test.db python3 -c "from fastapi.testclient import TestClient; import main; c=TestClient(main.app); r=c.post('/api/v1/blocks',json={'tm_squat':315,'tm_bench':225,'tm_deadlift':405,'tm_ohp':155,'t2a_tm_rdl':295,'t2a_tm_bss':75,'t2a_tm_db_bench':60,'t2a_tm_db_ohp':45}); assert r.status_code==201, (r.status_code,r.text); bid=r.json()['id']; assert c.get('/api/v1/blocks/current').json()['completed_days']==[]; assert c.get(f'/api/v1/blocks/{bid}').status_code==200; aw=c.put(f'/api/v1/blocks/{bid}/advance-week'); assert aw.status_code==409, aw.status_code; assert c.put(f'/api/v1/blocks/{bid}/complete').json()['status']=='completed'; bad=c.post('/api/v1/blocks',json={'tm_squat':-5,'tm_bench':225,'tm_deadlift':405,'tm_ohp':155,'t2a_tm_rdl':295,'t2a_tm_bss':75,'t2a_tm_db_bench':60,'t2a_tm_db_ohp':45}); assert bad.status_code==422, bad.status_code; import os; [os.remove(f) for f in ['/tmp/jt20_ep_test.db','/tmp/jt20_ep_test.db-wal','/tmp/jt20_ep_test.db-shm'] if os.path.exists(f)]; print('OK')"</automated>
  </verify>
  <acceptance_criteria>
    - `POST /api/v1/blocks` returns 201 with a block containing an `id`; returns 422 for a negative TM
    - `GET /api/v1/blocks/current` returns the active block with a `completed_days` list
    - `GET /api/v1/blocks/{id}` returns 200 for an existing block, 404 otherwise
    - `PUT /advance-week` returns 409 when the week is incomplete
    - `PUT /complete` returns the block with `status == "completed"`
    - `/blocks/current` route is registered before `/blocks/{id}`
    - Verify command passes
  </acceptance_criteria>
  <done>Six block endpoints respond correctly; week advancement is guarded; permissive error model per CONTEXT.md with gt=0 TM bounds.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| client → API | Block create/update payloads and path params cross from the browser into FastAPI handlers; untrusted input |
| API → SQLite | Block writes and completed-day reads cross into the database |

## STRIDE Threat Register

| Threat ID | Category | Component | Disposition | Mitigation Plan |
|-----------|----------|-----------|-------------|-----------------|
| T-1-11 | Tampering | blocks.py SQL statements | mitigate | All queries use `?` parameterized placeholders — never string interpolation (RESEARCH.md Anti-Patterns) |
| T-1-12 | Tampering | TM fields on POST /blocks and PUT /t2a-tms | mitigate | Pydantic `gt=0` validators reject negative/zero training maxes (RESEARCH.md Known Threat Patterns) |
| T-1-13 | Elevation of Privilege | PUT /advance-week | mitigate | Server-side guard counts DISTINCT logged days; returns 409 if < 4 — prevents skipping weeks (RESEARCH.md Pitfall 5) |
| T-1-14 | Tampering | GET /blocks/current resolution | mitigate | Query restricted to `status='active' ORDER BY id DESC LIMIT 1` — prevents serving a stale completed block (RESEARCH.md Pitfall 4) |
</threat_model>

<verification>
- TestClient round-trip: create block -> fetch current -> fetch by id -> advance-week (409) -> complete
- `advance-week` returns 409 until all 4 days of a week are logged
- `/blocks/current` correctly resolves (not shadowed by `/blocks/{id}`)
- Negative TM on POST /blocks returns 422
- `main.py` imports cleanly with `blocks.py`
</verification>

<success_criteria>
- API-02/03/04/06/07/09 implemented and verifiable via TestClient
- Block lifecycle (create -> advance -> complete) works end to end
- No-skip-days guard enforced (ROADMAP criterion 5)
- API remains permissive per CONTEXT.md (no RM validation, flexible day order) with gt=0 TM bounds
</success_criteria>

<output>
Create `.planning/phases/1-prescription-engine/1-03-SUMMARY.md` when done
</output>
