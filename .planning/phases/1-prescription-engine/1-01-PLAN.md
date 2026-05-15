---
phase: 1-prescription-engine
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - api/main.py
  - api/db.py
  - api/schema.sql
  - api/requirements.txt
  - api/Dockerfile
  - api/.dockerignore
autonomous: true
requirements: [API-01]
must_haves:
  truths:
    - "FastAPI app starts and GET /api/v1/health returns {\"status\":\"ok\"}"
    - "SQLite database file is created on first startup with all six tables"
    - "Database connection layer opens connections in WAL mode with foreign keys enforced"
  artifacts:
    - path: api/main.py
      provides: "FastAPI application instance with health endpoint and DB init on startup"
      min_lines: 25
    - path: api/db.py
      provides: "SQLite connection helper and schema initialization"
      min_lines: 30
    - path: api/schema.sql
      provides: "DDL for blocks, workouts, t1_sets, t2a_sets, t3_sets, rep_maxes tables"
      contains: "CREATE TABLE"
    - path: api/requirements.txt
      provides: "fastapi and uvicorn pinned dependencies"
      contains: "fastapi"
  key_links:
    - from: api/main.py
      to: api/db.py
      via: "import init_db / get_connection on app startup"
      pattern: "from db import|import db"
---

<objective>
Establish the Phase 1 backend skeleton: FastAPI app scaffold, SQLite schema, a connection
layer, and the health endpoint. This is the foundation every other Phase 1 plan builds on —
the schema and connection helper define the contracts the prescription logic and endpoints
consume.

Purpose: Lock the database schema in Phase 1 (per ROADMAP "Infrastructure Prep") so later
phases never need migrations, and establish the SQLite/FastAPI patterns Phases 2-4 reuse.
Output: Runnable FastAPI service with `/api/v1/health`, an auto-created SQLite DB with six tables.
</objective>

<execution_context>
@$HOME/.claude/get-shit-done/workflows/execute-plan.md
@$HOME/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@.planning/PROJECT.md
@.planning/ROADMAP.md
@.planning/STATE.md
@.planning/REQUIREMENTS.md
@requirements.md
@.planning/phases/1-prescription-engine/1-CONTEXT.md
</context>

<tasks>

<task type="auto">
  <name>Task 1: Create API scaffold and dependency files</name>
  <files>api/requirements.txt, api/Dockerfile, api/.dockerignore</files>
  <read_first>
    - requirements.md (lines 600-625: api/Dockerfile and api/requirements.txt canonical contents)
    - .planning/PROJECT.md (stack table: Python FastAPI, SQLite via stdlib, no ORM)
  </read_first>
  <action>
    Create the `api/` directory. Write `api/requirements.txt` with exactly two pinned
    dependencies: `fastapi>=0.111.0` and `uvicorn>=0.29.0`. Do NOT add an ORM, sqlite
    driver, or test runner here — sqlite3 is Python stdlib and pytest is invoked by the
    test plan via `pip install pytest httpx` at test time, not baked into the image.

    Write `api/Dockerfile` per requirements.md: base image `python:3.12-slim`, `WORKDIR /app`,
    copy `requirements.txt`, `RUN pip install --no-cache-dir -r requirements.txt`, then copy
    the application files (`main.py`, `db.py`, `schema.sql`), and
    `CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]`.

    Write `api/.dockerignore` excluding `__pycache__`, `*.pyc`, `tests/`, `*.db`.
  </action>
  <verify>
    <automated>test -f api/requirements.txt && grep -q "fastapi" api/requirements.txt && grep -q "uvicorn" api/requirements.txt && test -f api/Dockerfile && grep -q "python:3.12-slim" api/Dockerfile</automated>
  </verify>
  <acceptance_criteria>
    - `api/requirements.txt` exists and contains `fastapi` and `uvicorn` lines, no other packages
    - `api/Dockerfile` exists, uses `python:3.12-slim`, ends with the uvicorn CMD
    - `api/.dockerignore` exists and lists `__pycache__` and `*.db`
  </acceptance_criteria>
  <done>Three files exist with correct pinned content; image build instructions match requirements.md.</done>
</task>

<task type="auto">
  <name>Task 2: Define SQLite schema and connection layer</name>
  <files>api/schema.sql, api/db.py</files>
  <read_first>
    - requirements.md (lines 256-343: full data model — all six table definitions with exact column names and types)
    - .planning/phases/1-prescription-engine/1-CONTEXT.md (Open Questions: SQLite WAL mode with FastAPI)
  </read_first>
  <action>
    Write `api/schema.sql` containing `CREATE TABLE IF NOT EXISTS` statements for ALL SIX
    tables exactly as specified in requirements.md lines 256-343. Copy column names and types
    verbatim:
    - `blocks`: id (INTEGER PK AUTOINCREMENT), started_at TEXT, completed_at TEXT,
      current_week INTEGER, block_number INTEGER, parent_run_id INTEGER,
      tm_squat/tm_bench/tm_deadlift/tm_ohp INTEGER,
      t2a_tm_rdl/t2a_tm_bss/t2a_tm_db_bench/t2a_tm_db_ohp REAL.
      Add a `status` column TEXT (values: 'active' / 'completed') — referenced by CONTEXT.md
      schema notes and used by the complete-block endpoint.
    - `workouts`: id, block_id (FK blocks.id), logged_at TEXT, week INTEGER, day INTEGER,
      lift TEXT, notes TEXT.
    - `t1_sets`: id, workout_id (FK workouts.id), set_type TEXT, set_number INTEGER,
      weight REAL, reps_target INTEGER, reps_actual INTEGER, is_amrap INTEGER,
      drop_set_basis TEXT.
    - `t2a_sets`: id, workout_id (FK), exercise TEXT, tm_used REAL, pct_used REAL,
      weight REAL, reps_target INTEGER, reps_actual INTEGER, completed INTEGER.
    - `t3_sets`: id, workout_id (FK), exercise TEXT, set_type TEXT, set_number INTEGER,
      weight REAL, reps_actual INTEGER, quality TEXT.
    - `rep_maxes`: id, block_id (FK), lift TEXT, reps INTEGER, weight REAL, logged_at TEXT,
      workout_id (FK workouts.id), is_alltime INTEGER.
    Declare foreign keys with `REFERENCES`. Add an index `idx_workouts_block_week` on
    `workouts(block_id, week)` and `idx_rep_maxes_lift` on `rep_maxes(lift, reps)` —
    CONTEXT.md Open Question 3 flags prescription/rep-max lookups for indexing.

    Write `api/db.py` exposing:
    - `DATABASE_PATH` read from env var `DATABASE_PATH`, defaulting to `./jt20.db`.
    - `get_connection() -> sqlite3.Connection` — opens a connection, sets
      `PRAGMA journal_mode=WAL` and `PRAGMA foreign_keys=ON`, sets
      `connection.row_factory = sqlite3.Row` so endpoints return dict-like rows.
    - `init_db()` — opens a connection and `executescript()`s the contents of `schema.sql`
      (resolve the path relative to `__file__` so it works regardless of CWD).
    Connection-per-request is the chosen pattern (single-user app, no pooling needed —
    resolves CONTEXT.md Open Question 1). Each endpoint opens and closes its own connection.
  </action>
  <verify>
    <automated>python3 -c "import sqlite3,os; os.environ['DATABASE_PATH']=':memory:'; import sys; sys.path.insert(0,'api'); import db; c=db.get_connection(); c.executescript(open('api/schema.sql').read()); n=[r[0] for r in c.execute(\"SELECT name FROM sqlite_master WHERE type='table'\")]; assert set(['blocks','workouts','t1_sets','t2a_sets','t3_sets','rep_maxes']).issubset(set(n)), n; print('OK', n)"</automated>
  </verify>
  <acceptance_criteria>
    - `api/schema.sql` contains six `CREATE TABLE` statements with all columns from requirements.md
    - `schema.sql` declares foreign keys and the two named indexes
    - `api/db.py` exposes `get_connection()`, `init_db()`, `DATABASE_PATH`
    - `get_connection()` sets WAL mode, foreign_keys ON, and Row row_factory
    - Running the verify command creates all six tables with no error
  </acceptance_criteria>
  <done>Schema script creates six tables; db.py connection helper opens WAL-mode connections with FK enforcement.</done>
</task>

<task type="auto">
  <name>Task 3: Create FastAPI app with health endpoint and startup DB init</name>
  <files>api/main.py</files>
  <read_first>
    - api/db.py (the connection layer created in Task 2 — main.py imports from it)
    - requirements.md (lines 350-366: API endpoint table; line 75 health endpoint contract)
    - .planning/REQUIREMENTS.md (API-01 requirement)
  </read_first>
  <action>
    Write `api/main.py` creating the FastAPI app instance named `app`. Implement API-01:
    `GET /api/v1/health` returning the exact JSON `{"status": "ok"}` with HTTP 200.

    On application startup, call `db.init_db()` so the SQLite file and schema exist before
    any request is served — use a FastAPI lifespan handler (the modern pattern;
    `@app.on_event("startup")` is deprecated). Import the connection layer with
    `from db import init_db, get_connection`.

    Define an `API_PREFIX = "/api/v1"` constant and mount all routes under it — this prefix
    is the contract every later Phase 1 plan reuses, so establish it here. Do not implement
    any other endpoint in this plan; they belong to plans 02-04.

    Keep all logic in this single `main.py` file (no router split) — PROJECT.md mandates a
    single `main.py` for the API.
  </action>
  <verify>
    <automated>cd api && python3 -c "import os; os.environ['DATABASE_PATH']=':memory:'" && pip install -q fastapi 'httpx<1' 2>/dev/null; cd api && DATABASE_PATH=/tmp/jt20_test.db python3 -c "from fastapi.testclient import TestClient; import main; c=TestClient(main.app); r=c.get('/api/v1/health'); assert r.status_code==200, r.status_code; assert r.json()=={'status':'ok'}, r.json(); print('OK', r.json())"</automated>
  </verify>
  <acceptance_criteria>
    - `api/main.py` defines `app` (FastAPI instance)
    - `GET /api/v1/health` returns status 200 with body exactly `{"status":"ok"}`
    - App startup triggers `init_db()` (DB file created without manual step)
    - `main.py` imports from `db.py`
  </acceptance_criteria>
  <done>FastAPI service runs, health endpoint returns ok JSON, DB schema auto-initializes on startup.</done>
</task>

</tasks>

<verification>
- `python3 -c "import sys; sys.path.insert(0,'api'); import db, main"` imports cleanly
- Health endpoint returns `{"status":"ok"}` via TestClient
- All six tables present after `init_db()` runs
- WAL journal mode and foreign_keys pragma active on connections
</verification>

<success_criteria>
- API scaffold (`requirements.txt`, `Dockerfile`, `.dockerignore`) created and correct
- SQLite schema covers all six tables with FKs and indexes, locked for Phases 2-4
- `db.py` provides reusable connection layer; `main.py` provides app + health endpoint
- API-01 satisfied and verifiable
</success_criteria>

<output>
Create `.planning/phases/1-prescription-engine/1-01-SUMMARY.md` when done
</output>
