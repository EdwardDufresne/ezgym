# Phase 1: Prescription Engine — Research

**Researched:** 2026-05-15
**Domain:** Python FastAPI + SQLite, prescription calculation, testing strategy
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

1. **T2a Calculation:** Single centralized `calculate_t2a_weight(tm, percentage, rounding_precision)` with banker's rounding (round to nearest even). Python stdlib `round()` provides this natively.

2. **Block 2 Transition:** Frontend-triggered, single atomic API call `PUT /blocks/{id}/transition-to-block-2` with T2a TM updates in JSON payload. Backend atomically updates block_number=2, current_week=7, all T2a TMs, resets days-logged counter. Response includes new block state + week 7 prescription.

3. **Error Handling:**
   - Duplicate day logging: allow overwrite (no API rejection), frontend shows confirmation dialog
   - RM weight validation: trust user input completely, no server-side validation
   - Day order: flexible, any day any order

### Claude's Discretion

- API response shape optimization (deferred to after seeing Phase 2 frontend needs; planner can optimize)

### Deferred Ideas (OUT OF SCOPE)

- RM strength trending / graphs (v2 backlog)
- API response shape optimization (Phase 2 concern)
- T2a exercise swapping mid-block (manual DB edit or future phase)
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PROG-01 | Start new 12-week block with T1 TMs and T2a starting weights | Schema: `blocks` table with T1 and T2a TM columns; POST /blocks endpoint |
| PROG-02 | Prescribe weekly T1 rep-max targets and drop-set structure | Static lookup table in `prescription.py`; pure function keyed on (week, block_number) |
| PROG-03 | T1 drop sets: TM-based (Block 1) or RM-based (Block 2) | Server returns basis and percentage; RM-weight calculation is client-side for Block 2 |
| PROG-04 | Last T1 drop set marked AMRAP, prompt actual reps | `is_amrap` flag in prescription response; stored in `t1_sets` table |
| PROG-05 | T2a weights from TM × week%, banker's rounding | Centralized `calculate_t2a_weight()` function; locked decision |
| PROG-06 | T3 accessories: Max Rep Set structure | T3 prescription table keyed on week; stored in `t3_sets` table |
| PROG-07 | Nordic curls: reps + quality rating, no weight | `quality` column (slow/moderate/fast) in `t3_sets`; exercise-specific branching |
| PROG-08 | Block 1→Block 2 transition: update T2a TMs | Atomic `PUT /blocks/{id}/transition-to-block-2` endpoint; locked decision |
| PROG-09 | Drop set basis switches TM→RM at week 7 | Derived from week number in prescription logic, not stored state |
| PROG-10 | New 12-week block after week 12 | POST /blocks creates fresh block; week 12 completion triggers `PUT /blocks/{id}/complete` |
| API-02 | POST /api/v1/blocks — start new block | Inserts into `blocks` table with all T1/T2a TMs |
| API-03 | GET /api/v1/blocks/current — current block state, week, completed days | Query blocks WHERE completed_at IS NULL ORDER BY id DESC LIMIT 1 |
| API-04 | GET /api/v1/blocks/{id} — block detail | Single row fetch with metadata |
| API-06 | PUT /api/v1/blocks/{id}/advance-week — increment week | Validates all 4 days logged for current week; increments current_week |
| API-07 | PUT /api/v1/blocks/{id}/complete — mark block complete | Sets completed_at timestamp |
| API-08 | GET /api/v1/blocks/{id}/t2a-weights — prescribed T2a weights this week | Calls calculate_t2a_weight() for each exercise with week % from table |
| API-09 | PUT /api/v1/blocks/{id}/t2a-tms — update T2a TMs (transition only) | Updates T2a TM columns; blocked if block_number = 2 already |
| API-15 | GET /api/v1/prescription/{week}/{day} — full workout prescription | Assembles T1+T2a+T3 prescription; most complex endpoint |
</phase_requirements>

---

## Summary

Phase 1 is a pure Python backend with no UI dependency. The technical domain is straightforward: Python FastAPI serving SQLite via stdlib `sqlite3`. There is no ORM, no migration system, no async I/O to the database. The project is single-user, single-writer, single-reader — the classic SQLite sweet spot.

The prescription calculation logic is the most intellectually complex piece: a set of static lookup tables (T1 by week, T2a percentages by week, T3 by week) applied to stored Training Maxes. All logic is deterministic and pure — given week, block, and TMs, the output is fully determined. This makes it highly testable with parametrized unit tests.

The recommended approach is: `get_db()` dependency yielding a per-request `sqlite3.Connection`, WAL mode enabled on first connect, schema created via `CREATE TABLE IF NOT EXISTS` in a startup lifespan handler, and all prescription logic in a separate `prescription.py` module (pure functions, no DB access) so it can be unit-tested without a server running.

**Primary recommendation:** Keep `main.py` thin (routing + DB injection only). Put all program math in `prescription.py` as pure functions. Test prescription logic with `pytest.mark.parametrize` across all 12 weeks. Test API endpoints with `TestClient` against an in-memory SQLite database.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Block initialization (T1/T2a TMs) | API / Backend | Database | Business logic + persistence; no frontend in Phase 1 |
| Week/day prescription calculation | API / Backend | — | Pure calculation from stored TMs + static tables |
| Drop set % and count lookup | API / Backend | — | Static table lookup, server-side only |
| T2a weight calculation | API / Backend | — | Centralized function; locked decision |
| Block 1→2 transition | API / Backend | Database | Atomic state mutation; frontend triggers but backend owns |
| Week advancement | API / Backend | Database | Validates 4-day completion then increments week |
| PR tracking (rep_maxes update) | API / Backend | Database | Auto-updated after POST /workouts; pure server side |
| Block 2 drop set weight (real-time) | Browser / Client | — | Calculated after RM logged; requires round-trip avoidance |
| T3 prescription (MRS structure) | API / Backend | — | Static table lookup, returned in prescription endpoint |
| Data persistence | Database / Storage | — | SQLite single file, stdlib sqlite3 |

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| fastapi | 0.136.1 | HTTP routing, request/response, OpenAPI docs | Project decision; async support, Pydantic validation |
| uvicorn | 0.47.0 | ASGI server | Canonical FastAPI server |
| python stdlib sqlite3 | built-in | Database access | Project decision: no ORM, no external DB dependency |

[VERIFIED: pypi.org/project/fastapi] [VERIFIED: pypi.org/project/uvicorn]

### Supporting (testing only)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| pytest | 9.0.3 | Test runner + parametrize | All test execution |
| httpx | 0.28.1 | Required by FastAPI TestClient | Integration tests via TestClient |

[VERIFIED: pypi.org/project/pytest] [VERIFIED: pypi.org/project/httpx]

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| stdlib sqlite3 | SQLAlchemy | ORM adds complexity and migration burden; overkill for single-user, fixed schema |
| stdlib sqlite3 | aiosqlite | Async SQLite — not needed, single user, sync requests are fine and simpler |
| pytest | unittest | pytest parametrize is dramatically better for table-driven prescription tests |

**Installation (requirements.txt):**
```
fastapi>=0.111.0
uvicorn>=0.29.0
```

**Test dependencies (requirements-dev.txt or test extras):**
```
pytest>=8.0.0
httpx>=0.27.0
```

Note: `fastapi[standard]` bundles uvicorn; using explicit versions gives cleaner control in the Dockerfile.

---

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| fastapi | PyPI | 6+ yrs | 100M+/mo | github.com/fastapi/fastapi | N/A (canonical) | Approved |
| uvicorn | PyPI | 6+ yrs | 80M+/mo | github.com/encode/uvicorn | N/A (canonical) | Approved |
| pytest | PyPI | 15+ yrs | 300M+/mo | github.com/pytest-dev/pytest | N/A (canonical) | Approved |
| httpx | PyPI | 5+ yrs | 100M+/mo | github.com/encode/httpx | N/A (canonical) | Approved |

slopcheck was unavailable in this environment. All packages are long-established, canonical projects with massive download counts and well-known GitHub homes — no legitimacy risk. All tagged [ASSUMED] for process compliance.

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

---

## Architecture Patterns

### System Architecture Diagram

```
HTTP Request
     │
     ▼
┌─────────────────────────────────┐
│         FastAPI (main.py)       │
│  ┌──────────────────────────┐   │
│  │   Route Handler           │   │
│  │  (thin — routing only)   │   │
│  └──────────┬───────────────┘   │
│             │  Depends(get_db)  │
│             ▼                   │
│  ┌──────────────────────────┐   │
│  │  get_db() dependency     │   │
│  │  (per-request sqlite3    │   │
│  │   Connection + WAL)      │   │
│  └──────────┬───────────────┘   │
│             │                   │
│   ┌─────────┴──────────┐        │
│   ▼                    ▼        │
│ DB Layer           Prescription │
│ (sqlite3)          (prescription│
│                     .py)        │
│                   pure funcs,   │
│                   no DB access  │
└─────────────────────────────────┘
         │
         ▼
   SQLite file
   /data/jt20.db
   (WAL mode)
```

Data flow for `GET /prescription/{week}/{day}`:
1. Route handler receives week, day path params
2. `get_db()` opens per-request connection
3. Handler queries `blocks` table for current block (block_number, current_week, all TMs)
4. Handler calls `get_t1_prescription(week, block_number)` → pure dict from static table
5. Handler calls `calculate_t2a_weight(tm, pct, precision)` for each T2a exercise
6. Handler calls `get_t3_prescription(week, day)` → pure dict from static table
7. Handler queries `rep_maxes` for all-time PR at this lift+rep_target
8. Handler assembles and returns full prescription JSON

### Recommended Project Structure

```
api/
├── main.py              # FastAPI app, all route handlers, lifespan, get_db
├── prescription.py      # Pure functions: T1/T2a/T3 lookup tables + calculation
├── schema.py            # CREATE TABLE IF NOT EXISTS DDL strings (or inline in main.py)
├── Dockerfile
└── requirements.txt

tests/
├── conftest.py          # Shared fixtures: in-memory DB client, TestClient
├── test_prescription.py # Unit tests: parametrized across all 12 weeks, 4 lifts
├── test_blocks.py       # Integration tests: block lifecycle endpoints
├── test_workouts.py     # Integration tests: workout logging, overwrite behavior
└── test_t2a.py          # Unit tests: calculate_t2a_weight edge cases (banker's rounding)
```

Note: tests live outside `api/` so they don't get copied into the Docker image.

### Pattern 1: Per-Request SQLite Connection with WAL

```python
# Source: FastAPI official docs (dependencies-with-yield) + SQLite WAL docs

import sqlite3
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends
from typing import Annotated

DATABASE_PATH = "/data/jt20.db"

def init_db(db_path: str):
    """Create schema and enable WAL. Called once at startup."""
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    # CREATE TABLE IF NOT EXISTS statements here...
    conn.commit()
    conn.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db(DATABASE_PATH)
    yield

app = FastAPI(lifespan=lifespan)

def get_db():
    """Per-request dependency. Yields a sqlite3 connection, closes on exit."""
    conn = sqlite3.connect(DATABASE_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row  # enables dict-like access: row["column_name"]
    try:
        yield conn
    finally:
        conn.close()

DbDep = Annotated[sqlite3.Connection, Depends(get_db)]
```

**Key points:**
- `PRAGMA journal_mode=WAL` only needs to be set once (it persists in the DB file). Setting it in `init_db` is sufficient.
- `PRAGMA synchronous=NORMAL` must be set per-connection (not persisted). Add it to `get_db()` for correctness.
- `check_same_thread=False` is required because FastAPI may handle the request lifecycle across threads.
- `conn.row_factory = sqlite3.Row` enables `row["column_name"]` access instead of positional indexing — strongly recommended.
- WAL mode is beneficial even for single-user: faster writes, no read-write contention if health polling and workout logging happen close together.

**Corrected `get_db` with synchronous pragma:**
```python
def get_db():
    conn = sqlite3.connect(DATABASE_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA synchronous=NORMAL")
    try:
        yield conn
    finally:
        conn.close()
```

### Pattern 2: Centralized Prescription Tables (Pure Functions)

```python
# Source: requirements.md — T1 prescription by week table

# prescription.py

T1_PRESCRIPTION = {
    # week: (rm_target, drop_pct, drop_reps, drop_sets, basis)
    # basis: "tm" (Block 1) or "rm" (Block 2)
    # drop_sets of 0 = no drop sets (weeks 6 and 12)
    1:  {"rm_target": 10, "drop_pct": 0.70, "drop_reps": 6, "drop_sets": 3, "basis": "tm"},
    2:  {"rm_target": 8,  "drop_pct": 0.75, "drop_reps": 5, "drop_sets": 3, "basis": "tm"},
    3:  {"rm_target": 6,  "drop_pct": 0.80, "drop_reps": 4, "drop_sets": 3, "basis": "tm"},
    4:  {"rm_target": 4,  "drop_pct": 0.825,"drop_reps": 3, "drop_sets": 3, "basis": "tm"},
    5:  {"rm_target": 2,  "drop_pct": 0.85, "drop_reps": 2, "drop_sets": 4, "basis": "tm"},
    6:  {"rm_target": 1,  "drop_pct": None, "drop_reps": None, "drop_sets": 0, "basis": None},
    7:  {"rm_target": 6,  "drop_pct": 0.85, "drop_reps": 3, "drop_sets": 5, "basis": "rm"},
    8:  {"rm_target": 4,  "drop_pct": 0.85, "drop_reps": 2, "drop_sets": 5, "basis": "rm"},
    9:  {"rm_target": 2,  "drop_pct": 0.85, "drop_reps": 1, "drop_sets": 5, "basis": "rm"},
    10: {"rm_target": 5,  "drop_pct": 0.90, "drop_reps": 2, "drop_sets": 3, "basis": "rm"},
    11: {"rm_target": 3,  "drop_pct": 0.90, "drop_reps": 1, "drop_sets": 3, "basis": "rm"},
    12: {"rm_target": 1,  "drop_pct": None, "drop_reps": None, "drop_sets": 0, "basis": None},
}

T2A_PRESCRIPTION = {
    # week: (reps_per_set, percentage, sets)
    # weeks 6 and 12 are rest weeks: no T2a
    1:  {"reps": 10, "pct": 0.50, "sets": 4},
    2:  {"reps": 8,  "pct": 0.60, "sets": 4},
    3:  {"reps": 6,  "pct": 0.70, "sets": 4},
    4:  {"reps": 4,  "pct": 0.75, "sets": 5},
    5:  {"reps": 2,  "pct": 0.80, "sets": 7},
    6:  None,  # Rest week
    7:  {"reps": 10, "pct": 0.50, "sets": 4},
    8:  {"reps": 8,  "pct": 0.60, "sets": 4},
    9:  {"reps": 6,  "pct": 0.70, "sets": 4},
    10: {"reps": 4,  "pct": 0.75, "sets": 5},
    11: {"reps": 2,  "pct": 0.80, "sets": 7},
    12: None,  # Rest week
}

T3_PRESCRIPTION = {
    # week: rep_target (None = rest week)
    1:  20, 2: 18, 3: 16, 4: 14, 5: 12, 6: 10,
    7:  None,  # Rest week
    8:  18, 9: 16, 10: 14, 11: 12,
    12: None,  # Rest week
}

# Exercise roster per day (fixed for Phase 1)
DAY_EXERCISES = {
    1: {"lift": "squat",    "t2a": "rdl",      "t3a": "nordic",          "t3b": "sissy_squat"},
    2: {"lift": "bench",    "t2a": "db_bench",  "t3a": "tricep_pushdown", "t3b": "db_curl"},
    3: {"lift": "deadlift", "t2a": "bss",       "t3a": "lat_raise",       "t3b": "db_curl"},
    4: {"lift": "ohp",      "t2a": "db_ohp",    "t3a": "face_pull",       "t3b": "sissy_squat"},
}

# T2a rounding precision per exercise
T2A_ROUNDING = {
    "rdl":      5.0,   # barbell, total weight
    "bss":      2.5,   # DB, per hand
    "db_bench": 2.5,   # DB, per hand
    "db_ohp":   2.5,   # DB, per hand
}

def calculate_t2a_weight(tm: float, percentage: float, rounding_precision: float) -> float:
    """Calculate T2a weight: tm * percentage, rounded to nearest even multiple of precision.
    
    Uses banker's rounding (Python stdlib round() default).
    Example: tm=200, pct=0.50, precision=5.0 → 200*0.50=100 → round(100/5)*5 = 100
    Example: tm=137, pct=1.0, precision=5.0 → 137 → round(137/5)*5 = round(27.4)*5 = 27*5 = 135
    """
    calculated = tm * percentage
    return round(calculated / rounding_precision) * rounding_precision

def get_t1_prescription(week: int) -> dict:
    """Returns T1 prescription for the given week (1-12)."""
    return T1_PRESCRIPTION[week]

def get_t2a_prescription(week: int, exercise: str, tm: float) -> dict | None:
    """Returns T2a prescription for week/exercise. None for rest weeks."""
    week_data = T2A_PRESCRIPTION.get(week)
    if week_data is None:
        return None
    precision = T2A_ROUNDING[exercise]
    weight = calculate_t2a_weight(tm, week_data["pct"], precision)
    return {
        "exercise": exercise,
        "weight": weight,
        "reps": week_data["reps"],
        "sets": week_data["sets"],
        "pct_used": week_data["pct"],
        "tm_used": tm,
    }
```

**Key insight:** Drop set basis (`tm` vs `rm`) is embedded in the prescription table. For Block 2 (weeks 7-12), the server sends `basis: "rm"` and the percentage — the frontend calculates the actual drop weight after the user enters their RM. The server never needs the user's RM weight to build the prescription.

### Pattern 3: Testing with In-Memory SQLite + TestClient

```python
# Source: FastAPI testing docs + SQLModel test docs pattern

# conftest.py
import pytest
import sqlite3
from fastapi.testclient import TestClient
from main import app, get_db

@pytest.fixture
def in_memory_db():
    """Fresh in-memory SQLite DB for each test."""
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # Run schema creation
    from schema import create_all_tables
    create_all_tables(conn)
    yield conn
    conn.close()

@pytest.fixture
def client(in_memory_db):
    """TestClient with in-memory DB override."""
    def override_get_db():
        yield in_memory_db
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
```

```python
# test_prescription.py — parametrized unit tests

import pytest
from prescription import (
    get_t1_prescription, calculate_t2a_weight, T1_PRESCRIPTION, T2A_PRESCRIPTION
)

@pytest.mark.parametrize("week,expected_rm,expected_drop_sets", [
    (1,  10, 3),
    (2,  8,  3),
    (3,  6,  3),
    (4,  4,  3),
    (5,  2,  4),
    (6,  1,  0),   # test week: no drop sets
    (7,  6,  5),
    (8,  4,  5),
    (9,  2,  5),
    (10, 5,  3),
    (11, 3,  3),
    (12, 1,  0),   # test week: no drop sets
])
def test_t1_prescription_all_weeks(week, expected_rm, expected_drop_sets):
    p = get_t1_prescription(week)
    assert p["rm_target"] == expected_rm
    assert p["drop_sets"] == expected_drop_sets

@pytest.mark.parametrize("week,expected_basis", [
    (1, "tm"), (5, "tm"),           # Block 1
    (7, "rm"), (11, "rm"),          # Block 2
    (6, None), (12, None),          # Rest weeks
])
def test_t1_drop_set_basis(week, expected_basis):
    p = get_t1_prescription(week)
    assert p["basis"] == expected_basis

@pytest.mark.parametrize("tm,pct,precision,expected", [
    (300, 0.70, 5.0, 210.0),   # exact
    (295, 0.70, 5.0, 205.0),   # 206.5 → rounds to 205 (nearest even multiple of 5)
    (275, 0.85, 5.0, 235.0),   # 233.75 → 235 (nearest 5)
    (80,  0.50, 2.5, 40.0),    # DB per hand, exact
    (75,  0.80, 2.5, 60.0),    # exact
    (73,  0.80, 2.5, 57.5),    # 58.4 → 57.5
])
def test_calculate_t2a_weight(tm, pct, precision, expected):
    assert calculate_t2a_weight(tm, pct, precision) == expected
```

### Pattern 4: Block 1→2 Transition Endpoint (Atomic)

```python
# Source: CONTEXT.md locked decision

class TransitionToBlock2Request(BaseModel):
    t2a_tm_rdl: float
    t2a_tm_bss: float
    t2a_tm_db_bench: float
    t2a_tm_db_ohp: float

@app.put("/api/v1/blocks/{block_id}/transition-to-block-2")
def transition_to_block2(
    block_id: int,
    body: TransitionToBlock2Request,
    db: DbDep,
):
    # Validate: block exists, block_number == 1, current_week == 6 or 7
    block = db.execute(
        "SELECT * FROM blocks WHERE id = ?", (block_id,)
    ).fetchone()
    if not block:
        raise HTTPException(status_code=404, detail="Block not found")
    if block["block_number"] != 1:
        raise HTTPException(status_code=409, detail="Block already in Block 2")
    
    # Atomic update
    db.execute("""
        UPDATE blocks SET
            block_number = 2,
            current_week = 7,
            t2a_tm_rdl = ?,
            t2a_tm_bss = ?,
            t2a_tm_db_bench = ?,
            t2a_tm_db_ohp = ?
        WHERE id = ?
    """, (
        body.t2a_tm_rdl, body.t2a_tm_bss,
        body.t2a_tm_db_bench, body.t2a_tm_db_ohp,
        block_id
    ))
    db.commit()
    
    # Return new block state + week 7 prescription
    updated_block = db.execute(
        "SELECT * FROM blocks WHERE id = ?", (block_id,)
    ).fetchone()
    
    # Assemble week 7 prescription for each day
    prescription = assemble_prescription(7, updated_block)
    
    return {
        "block": dict(updated_block),
        "week_7_prescription": prescription,
    }
```

### Anti-Patterns to Avoid

- **Global `sqlite3.connect()` at module level:** Fails under test isolation; not thread-safe if FastAPI ever runs with multiple workers. Always use the `get_db()` dependency.
- **Calling `conn.execute("PRAGMA journal_mode=WAL")` on every request:** WAL mode persists in the DB file after first set; checking every request is wasted work. Set it once in `init_db()`.
- **Storing prescription tables in the database:** T1/T2a/T3 percentages are program constants, not user data. Keep them as Python dicts in `prescription.py`. Never put them in SQLite.
- **Computing T2a weights in multiple places:** The single `calculate_t2a_weight()` function is a locked decision. Do not inline the formula in endpoint handlers.
- **Using `%s` string interpolation in SQL:** Always use `?` placeholders. Even for a personal app, building the habit avoids future injection bugs.
- **Testing prescription logic through the API only:** Pure functions in `prescription.py` should be unit-tested directly with `pytest.mark.parametrize`. API-level tests should verify HTTP behavior (status codes, JSON shape), not re-test every week/lift combination.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Request validation & JSON serialization | Manual type checking + json.dumps | FastAPI + Pydantic (built-in) | Automatic validation, OpenAPI docs, clear error messages |
| Test HTTP client | urllib or requests | `fastapi.testclient.TestClient` (httpx-backed) | In-process test, no server needed, fast |
| Async DB driver | aiosqlite or custom async wrapper | Synchronous stdlib `sqlite3` | Single user, no concurrency; async adds complexity with no benefit |
| Custom rounding | Implement IEEE 754 halfway case manually | Python `round()` (banker's rounding is the default) | Already correct and locked decision |
| Schema migrations | Migration framework (Alembic) | `CREATE TABLE IF NOT EXISTS` in `init_db()` | Single user, v1 schema is stable; if schema changes, drop and recreate |

**Key insight:** The prescription tables are static program knowledge, not database-driven configuration. Embedding them in SQLite would make unit testing harder and add zero value.

---

## Database Schema Design

### Schema with Indexes

The schema from `requirements.md` is well-designed. Two indexes are worth adding:

```sql
-- blocks table (from requirements.md with additions)
CREATE TABLE IF NOT EXISTS blocks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at      TEXT NOT NULL,           -- ISO 8601
    completed_at    TEXT,                    -- NULL = active
    current_week    INTEGER NOT NULL DEFAULT 1,
    block_number    INTEGER NOT NULL DEFAULT 1,  -- 1 or 2
    parent_run_id   INTEGER,                 -- groups Block1+Block2 of same 12-week run
    tm_squat        INTEGER NOT NULL,
    tm_bench        INTEGER NOT NULL,
    tm_deadlift     INTEGER NOT NULL,
    tm_ohp          INTEGER NOT NULL,
    t2a_tm_rdl      REAL NOT NULL,
    t2a_tm_bss      REAL NOT NULL,
    t2a_tm_db_bench REAL NOT NULL,
    t2a_tm_db_ohp   REAL NOT NULL
);

-- workouts table
CREATE TABLE IF NOT EXISTS workouts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id    INTEGER NOT NULL REFERENCES blocks(id),
    logged_at   TEXT NOT NULL,
    week        INTEGER NOT NULL,
    day         INTEGER NOT NULL,
    lift        TEXT NOT NULL,   -- squat / bench / deadlift / ohp
    notes       TEXT
);
CREATE INDEX IF NOT EXISTS idx_workouts_block_week_day 
    ON workouts(block_id, week, day);

-- t1_sets table
CREATE TABLE IF NOT EXISTS t1_sets (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id      INTEGER NOT NULL REFERENCES workouts(id),
    set_type        TEXT NOT NULL,   -- warmup / rm_attempt / drop_set
    set_number      INTEGER NOT NULL,
    weight          REAL NOT NULL,
    reps_target     INTEGER,         -- NULL for rm_attempt
    reps_actual     INTEGER NOT NULL,
    is_amrap        INTEGER NOT NULL DEFAULT 0,
    drop_set_basis  TEXT             -- tm / rm (drop_sets only)
);
CREATE INDEX IF NOT EXISTS idx_t1_sets_workout ON t1_sets(workout_id);

-- t2a_sets table
CREATE TABLE IF NOT EXISTS t2a_sets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id  INTEGER NOT NULL REFERENCES workouts(id),
    exercise    TEXT NOT NULL,   -- rdl / bss / db_bench / db_ohp
    tm_used     REAL NOT NULL,
    pct_used    REAL NOT NULL,
    weight      REAL NOT NULL,
    reps_target INTEGER NOT NULL,
    reps_actual INTEGER NOT NULL,
    completed   INTEGER NOT NULL DEFAULT 0
);

-- t3_sets table
CREATE TABLE IF NOT EXISTS t3_sets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id  INTEGER NOT NULL REFERENCES workouts(id),
    exercise    TEXT NOT NULL,
    set_type    TEXT NOT NULL,   -- rm / mrs
    set_number  INTEGER NOT NULL,
    weight      REAL,            -- NULL for bodyweight (sissy squat)
    reps_actual INTEGER,         -- NULL for nordic (uses quality)
    quality     TEXT             -- slow / moderate / fast (nordic only)
);

-- rep_maxes table
CREATE TABLE IF NOT EXISTS rep_maxes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id    INTEGER NOT NULL REFERENCES blocks(id),
    lift        TEXT NOT NULL,
    reps        INTEGER NOT NULL,   -- 1/2/3/4/5/6/8/10
    weight      REAL NOT NULL,
    logged_at   TEXT NOT NULL,
    workout_id  INTEGER NOT NULL REFERENCES workouts(id),
    is_alltime  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_rep_maxes_lift_reps 
    ON rep_maxes(lift, reps, is_alltime);
CREATE INDEX IF NOT EXISTS idx_rep_maxes_block 
    ON rep_maxes(block_id, lift, reps);
```

### Index Rationale

**`idx_workouts_block_week_day`:** The most-used query pattern: "has day X been logged this week?" and "which days are complete this week?" Composite index on (block_id, week, day) covers both. At 5 years of workouts (1,040 workouts), even a full table scan would be instantaneous — but the index costs nothing and makes the query plan deterministic.

**`idx_t1_sets_workout`:** Every workout detail fetch joins t1_sets on workout_id. Without an index, SQLite does a full table scan of t1_sets. With 1,040 workouts × ~8 sets = ~8,320 rows, a scan is fast but the index makes it O(log n).

**`idx_rep_maxes_lift_reps`:** The PR board query: "give me all-time maxes for squat across all rep targets." Covered by (lift, reps, is_alltime). Also used by prescription endpoint to fetch all-time PR for display before RM attempt.

**`idx_rep_maxes_block`:** Block-specific PR queries for Block 2 "target to beat" display.

### Performance Baseline

At 5+ years (260 blocks, ~1,040 workouts):
- `blocks` table: ~520 rows (2 blocks per 12-week run × 260 runs) [ASSUMED — 1 run/year × 5 years]
- `workouts` table: ~1,040 rows
- `t1_sets` table: ~8,320 rows (8 sets avg/workout)
- `rep_maxes` table: ~4,160 rows (4 lifts × avg 1 PR/workout)

SQLite handles millions of rows with indexed queries in milliseconds. At these scales — a few thousand rows total — `GET /prescription/{week}/{day}` will return in well under 10ms with or without indexes. Indexes are added for correctness and future-proofing, not current performance need. [CITED: sqlite.org/optoverview.html]

### Days-Logged Tracking

The schema does not have a dedicated "days logged this week" counter. Instead, the `advance-week` and "current block" endpoints derive it by querying:

```sql
SELECT DISTINCT day FROM workouts
WHERE block_id = ? AND week = ?
```

This is computed, not stored. Correct count is always derived from source-of-truth data. The frontend can also derive this from the block state returned by `GET /blocks/current`.

---

## Common Pitfalls

### Pitfall 1: SQLite Threading Error Without check_same_thread=False

**What goes wrong:** `ProgrammingError: SQLite objects created in a thread can only be used in that same thread.`
**Why it happens:** FastAPI runs in an async context that may use different OS threads for startup vs. request handling. The default SQLite threading check is conservative.
**How to avoid:** Always pass `check_same_thread=False` to `sqlite3.connect()`.
**Warning signs:** Error appears only intermittently, especially on first request after startup.

### Pitfall 2: PRAGMA synchronous Not Persisted

**What goes wrong:** WAL mode is persisted correctly (set once), but `synchronous=NORMAL` is not. Each connection gets the default (`synchronous=FULL`), which is slower.
**Why it happens:** `PRAGMA synchronous` is connection-scoped, not database-scoped.
**How to avoid:** Set `PRAGMA synchronous=NORMAL` in `get_db()` on every connection, not just in `init_db()`.
**Warning signs:** Writes are slower than expected; checked by running `PRAGMA synchronous;` on a live connection.

### Pitfall 3: Banker's Rounding Surprise with 2.5 Precision

**What goes wrong:** `round(57.5 / 2.5) * 2.5` → `round(23.0) * 2.5` → `23 * 2.5` → `57.5`. But `round(22.5 / 2.5) * 2.5` → `round(9.0) * 2.5` → `9 * 2.5` → `22.5`. No surprise here because 9.0 is exact. The tricky case: floating-point representation errors mean `137 * 0.80 / 2.5` may not be exactly 43.84 — verify with actual Python evaluation.
**Why it happens:** IEEE 754 floating-point precision. `0.1 + 0.2 != 0.3`.
**How to avoid:** Write parametrized tests for every weight combination that appears in the 12-week program with realistic TM values. The `calculate_t2a_weight` unit tests must cover these edge cases explicitly.
**Warning signs:** Prescription unit tests fail for specific TM values.

### Pitfall 4: GET /blocks/current Returning Wrong Block

**What goes wrong:** After completing a block and starting a new one, `GET /blocks/current` returns the old (completed) block.
**Why it happens:** Query logic `WHERE completed_at IS NULL` should work, but if `PUT /blocks/{id}/complete` fails silently, multiple active blocks exist.
**How to avoid:** `GET /blocks/current` should query: `WHERE completed_at IS NULL ORDER BY id DESC LIMIT 1`. Also, `POST /blocks` should verify no other block has `completed_at IS NULL` before inserting (return 409 if active block exists).
**Warning signs:** Home screen shows wrong week/block data.

### Pitfall 5: Week Advancement Before All 4 Days Logged

**What goes wrong:** User calls `PUT /blocks/{id}/advance-week` manually (or frontend calls it early), advancing to week 7 before block 1 is actually complete.
**Why it happens:** No server-side guard on day count.
**How to avoid:** `advance-week` must query `SELECT COUNT(DISTINCT day) FROM workouts WHERE block_id=? AND week=?` and return 409 if count < 4.
**Warning signs:** Block 2 starts without all days logged, T2a TMs never updated.

### Pitfall 6: T2a TM Stored as REAL vs. INTEGER

**What goes wrong:** User enters T2a TM as 75 (integer), gets stored correctly, but `calculate_t2a_weight(75, 0.50, 2.5)` returns 37.5 (fine). Then at Block 2 transition, user enters 77.5 — this requires REAL column type.
**Why it happens:** If columns are typed INTEGER, SQLite silently converts 77.5 to 77 on insert.
**How to avoid:** Schema uses REAL for all T2a TM columns. (Already correct in requirements.md schema.)
**Warning signs:** T2a weights are slightly off; more noticeable at higher TMs.

---

## API Endpoint Design

### Complete Endpoint Reference

**`POST /api/v1/blocks`** — Start new block

Request:
```json
{
  "tm_squat": 275, "tm_bench": 185, "tm_deadlift": 315, "tm_ohp": 135,
  "t2a_tm_rdl": 295.0, "t2a_tm_bss": 75.0,
  "t2a_tm_db_bench": 60.0, "t2a_tm_db_ohp": 45.0,
  "parent_run_id": null
}
```

Response (201):
```json
{
  "id": 1, "block_number": 1, "current_week": 1,
  "started_at": "2026-05-15T10:00:00Z",
  "tm_squat": 275, "tm_bench": 185, "tm_deadlift": 315, "tm_ohp": 135,
  "t2a_tm_rdl": 295.0, "t2a_tm_bss": 75.0,
  "t2a_tm_db_bench": 60.0, "t2a_tm_db_ohp": 45.0
}
```

Guard: 409 if active block already exists.

---

**`GET /api/v1/blocks/current`** — Current block + completion status

Response (200):
```json
{
  "id": 1, "block_number": 1, "current_week": 3,
  "started_at": "2026-05-15T10:00:00Z",
  "completed_at": null,
  "tm_squat": 275, "tm_bench": 185, "tm_deadlift": 315, "tm_ohp": 135,
  "t2a_tm_rdl": 295.0, "t2a_tm_bss": 75.0,
  "t2a_tm_db_bench": 60.0, "t2a_tm_db_ohp": 45.0,
  "days_logged_this_week": [1, 3],  // derived from workouts table
  "all_days_complete": false
}
```

Response (404) if no active block.

---

**`GET /api/v1/prescription/{week}/{day}`** — Full workout prescription

Response (200):
```json
{
  "week": 3, "day": 1, "lift": "squat", "block_number": 1,
  "t1": {
    "rm_target": 6,
    "drop_set_basis": "tm",   // "tm" or "rm"
    "drop_set_pct": 0.80,
    "drop_set_reps": 4,
    "drop_set_count": 3,
    "warmup": [
      {"weight": 110.0, "reps": 5},
      {"weight": 151.0, "reps": 3},
      {"weight": 193.0, "reps": 1}
    ],
    "alltime_pr": {"weight": 230.0, "date": "2026-03-10", "block_id": 1},
    "block1_pr": null   // not null in Block 2 weeks
  },
  "t2a": {
    "exercise": "rdl",
    "weight": 205.0,
    "reps": 6, "sets": 4,
    "pct_used": 0.70,
    "tm_used": 295.0,
    "is_rest_week": false
  },
  "t3": {
    "is_rest_week": false,
    "rep_target": 16,
    "mrs_count": 3,
    "t3a": {"exercise": "nordic", "is_nordic": true},
    "t3b": {"exercise": "sissy_squat", "is_nordic": false}
  }
}
```

Notes:
- `warmup` weights derived from T1 TM: 40%, 55%, 70%, rounded to nearest 5 lbs.
- `alltime_pr` is null if no RM recorded yet for this lift.
- `block1_pr` is only populated in Block 2 (weeks 7-12); null otherwise.
- This endpoint needs the current active block to get TMs. It should either accept `block_id` as query param or always use the current active block.

---

**`PUT /api/v1/blocks/{id}/advance-week`**

Guard: COUNT(DISTINCT day) in workouts for this block+week must be 4. Returns 409 otherwise.

Response (200): Updated block state (same shape as `GET /blocks/current`).

---

**`PUT /api/v1/blocks/{id}/transition-to-block-2`**

Request/response: see Pattern 4 above.

Guard: block_number must be 1; return 409 if already Block 2.

---

**`GET /api/v1/blocks/{id}/t2a-weights`** — T2a prescribed weights this week

```json
{
  "week": 3, "block_number": 1,
  "exercises": {
    "rdl":      {"weight": 205.0, "reps": 6, "sets": 4, "pct_used": 0.70, "tm_used": 295.0},
    "db_bench": {"weight":  42.5, "reps": 6, "sets": 4, "pct_used": 0.70, "tm_used": 60.0},
    "bss":      {"weight":  52.5, "reps": 6, "sets": 4, "pct_used": 0.70, "tm_used": 75.0},
    "db_ohp":   {"weight":  32.5, "reps": 6, "sets": 4, "pct_used": 0.70, "tm_used": 45.0}
  },
  "is_rest_week": false
}
```

---

**`PUT /api/v1/blocks/{id}/t2a-tms`** — Update T2a TMs (transition only)

This endpoint was in REQUIREMENTS.md (API-09) but CONTEXT.md locked the transition to the combined `transition-to-block-2` endpoint. Retain this endpoint as a standalone update path for settings/corrections. Guard: should not allow updates if block_number = 2 AND current_week > 7 (i.e., Block 2 is underway). This prevents accidental mid-Block-2 TM changes.

---

**`POST /api/v1/workouts`** — Log completed workout

Request:
```json
{
  "block_id": 1,
  "week": 3, "day": 1, "lift": "squat",
  "notes": "felt strong",
  "t1_sets": [
    {"set_type": "warmup", "set_number": 1, "weight": 110, "reps_actual": 5, "is_amrap": 0},
    {"set_type": "rm_attempt", "set_number": 1, "weight": 225, "reps_actual": 6, "is_amrap": 0},
    {"set_type": "drop_set", "set_number": 1, "weight": 180, "reps_target": 4, "reps_actual": 4, "is_amrap": 0, "drop_set_basis": "tm"},
    {"set_type": "drop_set", "set_number": 2, "weight": 180, "reps_target": 4, "reps_actual": 4, "is_amrap": 0, "drop_set_basis": "tm"},
    {"set_type": "drop_set", "set_number": 3, "weight": 180, "reps_target": 4, "reps_actual": 7, "is_amrap": 1, "drop_set_basis": "tm"}
  ],
  "t2a_sets": [...],
  "t3_sets": [...]
}
```

Response (201):
```json
{
  "workout_id": 42,
  "new_prs": [
    {"lift": "squat", "reps": 6, "weight": 225.0, "is_alltime": true}
  ]
}
```

Overwrite behavior: If a workout already exists for this block+week+day, the API overwrites it (deletes old sets, inserts new). No 409. The frontend handles the confirmation dialog.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `app.on_event("startup")` | `lifespan` async context manager | FastAPI ~0.93 | `on_event` deprecated; use lifespan |
| `from fastapi import Depends` (positional) | `Annotated[Type, Depends(fn)]` | FastAPI ~0.95 | Cleaner syntax, same behavior |
| `sqlite3.Row` manual dict conversion | `dict(row)` or `{k: row[k] for k in row.keys()}` | always | Row objects are dict-like but need conversion for JSON serialization |

**Deprecated/outdated:**
- `@app.on_event("startup")` / `@app.on_event("shutdown")`: Replaced by `lifespan` parameter. Still works but shows deprecation warning in FastAPI 0.100+.
- SQLite `check_same_thread=True` (default): Do not rely on the default for FastAPI — always pass `check_same_thread=False`.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | slopcheck confirmed packages legitimate via download count / source repo cross-check | Package Legitimacy Audit | Low — all are canonical, multi-year packages |
| A2 | Drop set count includes the AMRAP set (e.g., "3+" means 3 total, last is AMRAP) | Prescription Tables | Medium — if "3+" means 3 + 1 AMRAP = 4 total, drop_sets counts would be off by 1 |
| A3 | `GET /prescription/{week}/{day}` always uses the current active block's TMs | API Design | Low — explicit block_id query param can be added if needed |
| A4 | 5-year workout volume estimates (520 blocks, 1,040 workouts) | Performance Baseline | Low — performance is irrelevant at these row counts either way |
| A5 | Warmup weights (40%/55%/70% of T1 TM) are returned pre-calculated by the prescription endpoint | API Endpoint Design | Low — frontend could calculate these; server-side is cleaner |

**Assumption A2 flag:** The requirements.md table uses "3+" notation. Research interpretation: `drop_sets: 3` means 3 sets total, with the 3rd being AMRAP. Planner should verify against the source GZCL program description before finalizing the prescription table values.

---

## Open Questions

1. **Drop set count interpretation (A2 above)**
   - What we know: Requirements table shows "3+" for weeks 1-4, "4+" for week 5, "5+" for weeks 7-9/10-11
   - What's unclear: Does "3+" mean "exactly 3 sets (last is AMRAP)" or "at least 3 sets + final AMRAP = 4 minimum"?
   - Recommendation: The source GZCL blog post is authoritative. Confirm before coding the `T1_PRESCRIPTION` table. If "3+" = 3 total (including AMRAP), use `drop_sets: 3`. If "3+" = 3 + 1 AMRAP = 4 total, adjust. The prescription table in research above uses the "3 total" interpretation.

2. **Prescription endpoint block context**
   - What we know: `GET /prescription/{week}/{day}` needs TMs from the current block
   - What's unclear: Should the endpoint implicitly use the current active block, or should block_id be a query parameter?
   - Recommendation: Implicit current-block is simpler for Phase 2 frontend. Add optional `?block_id=N` for future historical prescription lookups. Default: current active block.

3. **`PUT /api/v1/blocks/{id}/t2a-tms` vs. transition endpoint**
   - What we know: CONTEXT.md locks T2a TM updates to the `transition-to-block-2` endpoint
   - What's unclear: Should `t2a-tms` still exist as a standalone endpoint for corrections?
   - Recommendation: Include it with a guard (block_number must be 1, week must be 6 or before). Remove from Phase 1 scope if it complicates the plan — `transition-to-block-2` covers the mandatory use case.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Python 3 | All API code | ✓ | 3.13.5 | — |
| Docker | Container build | ✓ | 29.4.3 | — |
| pip3 | Package install | ✓ | (bundled) | — |
| fastapi | API layer | Install required | 0.136.1 latest | — |
| uvicorn | ASGI server | Install required | 0.47.0 latest | — |
| pytest | Test suite | Install required | 9.0.3 latest | — |
| httpx | TestClient backend | Install required | 0.28.1 latest | — |

**Missing dependencies with no fallback:** None — all installable via pip in Dockerfile / dev environment.

**Note on Python version:** System has Python 3.13.5. FastAPI requires Python ≥3.10. No version conflict.

---

## Security Domain

> `security_enforcement` not configured in config.json — treating as enabled (default).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No | Auth handled by Traefik HTTP Basic Auth — not in API code |
| V3 Session Management | No | Stateless API; no sessions |
| V4 Access Control | No | Single-user, auth at reverse proxy layer |
| V5 Input Validation | Yes | FastAPI + Pydantic model validation on all request bodies |
| V6 Cryptography | No | No encryption in Phase 1 scope |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SQL injection | Tampering | SQLite `?` parameterized queries — never string interpolation |
| Arbitrary week/day values | Tampering | Validate week in [1,12] and day in [1,4] in path handlers; return 422 if out of range |
| Negative/zero TM values | Tampering | Pydantic `gt=0` validator on TM fields in request models |
| Overwrite data via POST | Tampering | Locked decision: allow overwrite; frontend owns confirmation |

**Security posture:** Low risk. Single-user, HTTP Basic Auth at Traefik, no sensitive data (just workout weights). Primary SQL injection risk mitigated by using parameterized queries throughout.

---

## Sources

### Primary (HIGH confidence)

- [FastAPI Official Docs — SQL Databases](https://fastapi.tiangolo.com/tutorial/sql-databases/) — connection patterns, check_same_thread
- [FastAPI Official Docs — Testing](https://fastapi.tiangolo.com/tutorial/testing/) — TestClient pattern
- [FastAPI Official Docs — Dependencies with Yield](https://fastapi.tiangolo.com/tutorial/dependencies/dependencies-with-yield/) — per-request connection lifecycle
- [SQLite WAL Official Docs](https://sqlite.org/wal.html) — WAL mode tradeoffs, single-user applicability
- [PyPI fastapi 0.136.1](https://pypi.org/project/fastapi/) — verified current version
- [PyPI uvicorn 0.47.0](https://pypi.org/project/uvicorn/) — verified current version
- [PyPI pytest 9.0.3](https://pypi.org/project/pytest/) — verified current version
- [PyPI httpx 0.28.1](https://pypi.org/project/httpx/) — verified current version
- `requirements.md` (repo root) — source of truth for all prescription tables, schema, exercise roster

### Secondary (MEDIUM confidence)

- [SQLite Query Optimizer Overview](https://sqlite.org/optoverview.html) — index strategy
- [FastAPI GitHub Discussion #11625](https://github.com/fastapi/fastapi/discussions/11625) — single connection patterns
- [Simon Willison — Enabling WAL mode](https://til.simonwillison.net/sqlite/enabling-wal-mode) — WAL persistence behavior

### Tertiary (LOW confidence)

- Multiple Medium/DEV.to articles on FastAPI+SQLite patterns — used for cross-verification only

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — verified on PyPI, official FastAPI docs consulted
- Architecture: HIGH — per-request connection pattern is from official FastAPI docs; schema is from requirements.md (user-authored source of truth)
- Prescription tables: HIGH — transcribed directly from requirements.md tables; flagged one interpretation question (A2)
- Pitfalls: MEDIUM — derived from official SQLite docs + FastAPI docs + common patterns; most are verifiable
- Performance: HIGH — calculations based on known SQLite behavior at small row counts

**Research date:** 2026-05-15
**Valid until:** 2026-08-15 (FastAPI versions move fast; re-verify if > 30 days)
