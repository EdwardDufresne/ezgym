"""
JT2.0 Tracker — FastAPI application entry point.

Implements:
- Lifespan handler: calls init_db() once at startup so schema + WAL are ready
  before any request is served. Uses @asynccontextmanager (recommended pattern
  since FastAPI ~0.93; @app.on_event is deprecated).
- GET /api/v1/health: API-01 — returns {"status": "ok"} with HTTP 200.
- POST /api/v1/blocks: API-02 — start a new block with T1 and T2a TMs.
- GET /api/v1/blocks/current: API-03 — current active block + completed days.
- GET /api/v1/blocks/{id}: API-04 — block detail by primary key.
- PUT /api/v1/blocks/{id}/advance-week: API-06 — advance week (4-day guard).
- PUT /api/v1/blocks/{id}/complete: API-07 — mark block completed.
- PUT /api/v1/blocks/{id}/t2a-tms: API-09 — update T2a training maxes.
- GET /api/v1/prescription/{week}/{day}: API-15 — full T1/T2a/T3 prescription.
- GET /api/v1/blocks/{id}/t2a-weights: API-08 — T2a calculated weights for current week.
- POST /api/v1/workouts: API-10 — persist a workout with set data and return split new_alltime_prs/new_block_prs arrays.
- PUT /api/v1/blocks/{id}/transition-to-block-2: PROG-08/09 — atomic Block 1→2 transition.
- GET /api/v1/rep-maxes/{lift}: API-13 — all-time rep-max records for a lift.
- GET /api/v1/rep-maxes/{lift}/block/{block_id}: API-14 — block-scoped rep-maxes per rep target.
- ALLOWED_LIFTS constant: {"squat", "bench", "deadlift", "ohp"} — lift validation set.
- API_PREFIX constant: "/api/v1" — all routes use this prefix.
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

import prescription
from blocks import (
    advance_week,
    complete_block,
    create_block,
    get_block,
    get_completed_days,
    get_current_block,
    transition_to_block_2,
    update_t2a_tms,
)
from db import get_connection, init_db
from workouts import get_alltime_rm, save_workout

API_PREFIX = "/api/v1"

# Allowed lift names for rep-maxes validation (T-03-01)
ALLOWED_LIFTS = {"squat", "bench", "deadlift", "ohp"}


# ---------------------------------------------------------------------------
# Pydantic request models
# ---------------------------------------------------------------------------


class BlockCreate(BaseModel):
    """Request body for POST /api/v1/blocks (API-02).

    All TM fields must be positive (gt=0) to reject invalid/zero values
    (T-1-12, RESEARCH.md Known Threat Patterns). This is a structural
    bounds check distinct from RM weight validation, which is permissive
    per CONTEXT.md Decision 2.

    Exercise selection fields are optional — omitting any falls back to the
    canonical garage-adapted exercise for that slot.
    """

    tm_squat: int = Field(gt=0)
    tm_bench: int = Field(gt=0)
    tm_deadlift: int = Field(gt=0)
    tm_ohp: int = Field(gt=0)
    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)
    # Exercise selections
    exercise_t1_squat:      str = "Back squat"
    exercise_t1_bench:      str = "Barbell bench press"
    exercise_t1_deadlift:   str = "Conventional deadlift"
    exercise_t1_ohp:        str = "Standing OHP"
    exercise_t2a_rdl:       str = "Romanian deadlift"
    exercise_t2a_bss:       str = "Bulgarian split squat"
    exercise_t2a_db_bench:  str = "DB bench press"
    exercise_t2a_db_ohp:    str = "DB OHP seated"
    exercise_t3a_squat:     str = "Nordic curl negatives"
    exercise_t3b_squat:     str = "Sissy squat"
    exercise_t3a_bench:     str = "Cable tricep pushdown"
    exercise_t3b_bench:     str = "DB curl"
    exercise_t3a_deadlift:  str = "Cable lat raise"
    exercise_t3b_deadlift:  str = "DB curl"
    exercise_t3a_ohp:       str = "Face pull"
    exercise_t3b_ohp:       str = "Sissy squat"


class T2aTmUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/t2a-tms (API-09).

    All four T2a TM fields must be positive (T-1-12).
    """

    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)


class WorkoutCreate(BaseModel):
    """Request body for POST /api/v1/workouts (API-10).

    Loose dicts for t1_sets/t2a_sets/t3_sets — set shapes vary by tier. No
    RM-value validation per CONTEXT.md Decision 2 (T-1-09).
    """

    block_id: int
    week: int
    day: int
    lift: str
    notes: Optional[str] = None
    workout_id: Optional[int] = None   # Present -> overwrite existing workout
    t1_sets: list[dict] = []
    t2a_sets: list[dict] = []
    t3_sets: list[dict] = []


class Block2Transition(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/transition-to-block-2 (PROG-08/09).

    Exact CONTEXT.md locked workflow: four T2a TMs provided by the frontend
    after the user enters the Block 2 starting weights on the transition screen.
    All four must be positive (structural guard — same rationale as T-1-12).
    """

    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)


# ---------------------------------------------------------------------------
# App setup
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler.

    Startup: initialise the SQLite database (create schema, enable WAL mode).
    Shutdown: nothing to clean up for a single-file SQLite setup.
    """
    init_db()
    yield


app = FastAPI(
    title="JT2.0 Tracker API",
    description="Self-hosted workout logging for Jacked & Tan 2.0 (GZCL)",
    version="1.0.0",
    lifespan=lifespan,
)


# ---------------------------------------------------------------------------
# Health endpoint (API-01)
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/health")
def health() -> dict:
    """API-01: Health check endpoint.

    Returns {"status": "ok"} with HTTP 200. Required for Phase 4 connectivity
    polling and Traefik health checks.
    """
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Exercise options endpoint
# ---------------------------------------------------------------------------


def _save_custom_exercises(body: BlockCreate) -> None:
    """Persist exercise names not in the predefined options list to custom_exercises."""
    exercise_fields = {
        "t1_squat":     body.exercise_t1_squat,
        "t1_bench":     body.exercise_t1_bench,
        "t1_deadlift":  body.exercise_t1_deadlift,
        "t1_ohp":       body.exercise_t1_ohp,
        "t2a_rdl":      body.exercise_t2a_rdl,
        "t2a_bss":      body.exercise_t2a_bss,
        "t2a_db_bench": body.exercise_t2a_db_bench,
        "t2a_db_ohp":   body.exercise_t2a_db_ohp,
        "t3a_squat":    body.exercise_t3a_squat,
        "t3b_squat":    body.exercise_t3b_squat,
        "t3a_bench":    body.exercise_t3a_bench,
        "t3b_bench":    body.exercise_t3b_bench,
        "t3a_deadlift": body.exercise_t3a_deadlift,
        "t3b_deadlift": body.exercise_t3b_deadlift,
        "t3a_ohp":      body.exercise_t3a_ohp,
        "t3b_ohp":      body.exercise_t3b_ohp,
    }
    now = datetime.now(timezone.utc).isoformat()
    conn = get_connection()
    try:
        for slot, name in exercise_fields.items():
            if name and name not in prescription.EXERCISE_OPTIONS.get(slot, []):
                conn.execute(
                    "INSERT OR IGNORE INTO custom_exercises (slot, name, created_at) VALUES (?, ?, ?)",
                    (slot, name, now),
                )
        conn.commit()
    finally:
        conn.close()


@app.get(f"{API_PREFIX}/exercise-options")
def get_exercise_options() -> dict:
    """Return exercise options for each slot: predefined options + user-saved custom exercises."""
    options: dict[str, list[str]] = {
        slot: list(exercises)
        for slot, exercises in prescription.EXERCISE_OPTIONS.items()
    }
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT slot, name FROM custom_exercises ORDER BY created_at"
        ).fetchall()
        for row in rows:
            slot, name = row["slot"], row["name"]
            if slot in options and name not in options[slot]:
                options[slot].append(name)
    finally:
        conn.close()
    return options


# ---------------------------------------------------------------------------
# Block endpoints (API-02 / 03 / 04 / 06 / 07 / 09)
# IMPORTANT: /blocks/current must be registered BEFORE /blocks/{id} so the
# literal path segment "current" is not captured as an integer id param.
# ---------------------------------------------------------------------------


@app.post(f"{API_PREFIX}/blocks", status_code=201)
def post_blocks(body: BlockCreate) -> dict:
    """API-02: Start a new 12-week training block.

    Creates the block at week 1, block_number 1, status active, with T1/T2a TMs
    and exercise selections stored. Any exercise names not in the predefined list
    are persisted to custom_exercises for future suggestions. Returns the created
    block with HTTP 201.
    """
    block = create_block(body.model_dump())
    _save_custom_exercises(body)
    return block


@app.get(f"{API_PREFIX}/blocks/current")
def get_blocks_current() -> dict:
    """API-03: Return the current active block with its completed-day list.

    Returns the active block plus a `completed_days` field (list of day
    numbers logged for the current week, derived from the workouts table).
    Returns HTTP 404 if no active block exists.
    """
    block = get_current_block()
    if block is None:
        raise HTTPException(status_code=404, detail="no active block")
    block["completed_days"] = get_completed_days(block["id"], block["current_week"])
    return block


@app.get(f"{API_PREFIX}/blocks/{{id}}")
def get_blocks_by_id(id: int) -> dict:
    """API-04: Return a block by its primary key.

    Returns HTTP 404 if the block does not exist.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return block


@app.put(f"{API_PREFIX}/blocks/{{id}}/advance-week")
def put_advance_week(id: int) -> dict:
    """API-06: Advance the block to the next week.

    Guard: all 4 days of the current week must be logged. Returns HTTP 409
    if the week is incomplete (T-1-13, RESEARCH.md Pitfall 5).
    Returns the updated block on success.
    """
    try:
        return advance_week(id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="block not found") from exc
        raise HTTPException(
            status_code=409,
            detail="week not complete - all 4 days must be logged",
        ) from exc


@app.put(f"{API_PREFIX}/blocks/{{id}}/complete")
def put_complete_block(id: int) -> dict:
    """API-07: Mark a block as completed.

    Sets status='completed' and completed_at to the current UTC timestamp.
    Returns the updated block.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return complete_block(id)


@app.put(f"{API_PREFIX}/blocks/{{id}}/t2a-tms")
def put_t2a_tms(id: int, body: T2aTmUpdate) -> dict:
    """API-09: Update the four T2a training max fields on a block.

    Simple update path for TM corrections/settings. The atomic Block 1->2
    transition (which also updates block_number and current_week) is handled
    by a separate endpoint in plan 04.
    Returns the updated block.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return update_t2a_tms(id, body.model_dump())


# ---------------------------------------------------------------------------
# Prescription endpoint (API-15)
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/prescription/{{week}}/{{day}}")
def get_prescription(
    week: int,
    day: int,
    block_id: Optional[int] = Query(default=None),
) -> dict:
    """API-15: Return the full T1/T2a/T3 prescription for a given week and day.

    Block context resolution (RESEARCH.md Open Question #2, Assumption A3):
    - Defaults to the current active block.
    - Accepts an optional ?block_id=N query parameter for historical lookups.

    Input validation (T-1-07):
    - week must be in [1, 12]; day must be in [1, 4].
    - Returns HTTP 422 for out-of-range values.

    T1 enrichment:
    - all_time_rm: the user's all-time best for the RM target reps (or null).
    - block1_target (week >= 7 only): Block 1 rep-max for the equivalent target
      reps, sourced from the parent run's block_id (if any). Null if no parent
      run or no Block 1 record exists for that reps count.
    """
    # Validate path params (T-1-07)
    if not (1 <= week <= 12):
        raise HTTPException(status_code=422, detail="week must be between 1 and 12")
    if not (1 <= day <= 4):
        raise HTTPException(status_code=422, detail="day must be between 1 and 4")

    # Resolve block
    if block_id is not None:
        block = get_block(block_id)
    else:
        block = get_current_block()

    if block is None:
        raise HTTPException(status_code=404, detail="no block found")

    # Build pure prescription (no DB access in prescription.py)
    rx = prescription.build_prescription(week, day, block)

    # Enrich T1 with PR data
    lift = rx["t1"]["lift"]
    find_rm = rx["t1"]["find_rm"]

    conn = get_connection()
    try:
        rx["t1"]["all_time_rm"] = get_alltime_rm(conn, lift, find_rm)

        # Block 2: add block1_target from parent run (if any)
        if week >= 7:
            parent_block_id = block.get("parent_run_id")
            if parent_block_id is not None:
                from workouts import get_block_rm
                rx["t1"]["block1_target"] = get_block_rm(conn, parent_block_id, lift, find_rm)
            else:
                rx["t1"]["block1_target"] = None
    finally:
        conn.close()

    return rx


# ---------------------------------------------------------------------------
# T2a weights endpoint (API-08)
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/blocks/{{id}}/t2a-weights")
def get_t2a_weights(id: int) -> dict:
    """API-08: Return calculated T2a weights for all four exercises for the block's current week.

    Loads the block, then calls prescription.get_t2a_prescription() for each
    of the four T2a exercises using the block's matching t2a_tm_* field.

    Returns:
        {"week": int, "weights": {"rdl": {...}, "bss": {...}, "db_bench": {...}, "db_ohp": {...}}}

    Rest weeks (6/12) return {"rest": True} per exercise, matching the shape
    from get_t2a_prescription().
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")

    current_week = block["current_week"]
    exercises = ["rdl", "bss", "db_bench", "db_ohp"]

    weights = {}
    for exercise in exercises:
        tm_key = f"t2a_tm_{exercise}"
        t2a_tm = block[tm_key]
        weights[exercise] = prescription.get_t2a_prescription(current_week, t2a_tm, exercise)

    return {"week": current_week, "weights": weights}


# ---------------------------------------------------------------------------
# Rep-maxes endpoints (API-13 / API-14)
# IMPORTANT: /rep-maxes/{lift}/block/{block_id} has a more-specific path than
# /rep-maxes/{lift} — FastAPI matches both without conflict because the literal
# segment "block" distinguishes the two routes.
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/rep-maxes/{{lift}}")
def get_rep_maxes_by_lift(lift: str) -> dict:
    """API-13: Return all-time rep-max records for a given lift, sorted ascending by reps.

    Only is_alltime=1 rows are returned. Rep targets with no record are absent.
    Each record includes: reps, weight, date (logged_at), block_number.

    Args:
        lift: One of squat, bench, deadlift, ohp. Returns HTTP 422 otherwise.

    Returns:
        {"lift": str, "records": [{reps, weight, date, block_number}, ...]}
    """
    if lift not in ALLOWED_LIFTS:
        raise HTTPException(status_code=422, detail="invalid lift")

    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT rm.reps, rm.weight, rm.logged_at, b.block_number
            FROM rep_maxes rm JOIN blocks b ON b.id = rm.block_id
            WHERE rm.lift = ? AND rm.is_alltime = 1
            ORDER BY rm.reps ASC
            """,
            (lift,),
        ).fetchall()
        records = [
            {
                "reps": int(row["reps"]),
                "weight": float(row["weight"]),
                "date": row["logged_at"],
                "block_number": int(row["block_number"]),
            }
            for row in rows
        ]
    finally:
        conn.close()

    return {"lift": lift, "records": records}


@app.get(f"{API_PREFIX}/rep-maxes/{{lift}}/block/{{block_id}}")
def get_rep_maxes_by_lift_and_block(lift: str, block_id: int) -> dict:
    """API-14: Return block-scoped rep-max records for a given lift and block.

    Returns the best weight per rep target within the specified block.
    Each record includes: reps, weight, date.

    Args:
        lift: One of squat, bench, deadlift, ohp. Returns HTTP 422 otherwise.
        block_id: Block primary key.

    Returns:
        {"lift": str, "block_id": int, "records": [{reps, weight, date}, ...]}
    """
    if lift not in ALLOWED_LIFTS:
        raise HTTPException(status_code=422, detail="invalid lift")

    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT reps, MAX(weight) AS weight, MAX(logged_at) AS logged_at
            FROM rep_maxes
            WHERE lift = ? AND block_id = ?
            GROUP BY reps
            ORDER BY reps ASC
            """,
            (lift, block_id),
        ).fetchall()
        records = [
            {
                "reps": int(row["reps"]),
                "weight": float(row["weight"]),
                "date": row["logged_at"],
            }
            for row in rows
        ]
    finally:
        conn.close()

    return {"lift": lift, "block_id": block_id, "records": records}


# ---------------------------------------------------------------------------
# Workout logging endpoint (API-10)
# ---------------------------------------------------------------------------


@app.post(f"{API_PREFIX}/workouts", status_code=201)
def post_workouts(body: WorkoutCreate) -> dict:
    """API-10: Persist a workout with all T1/T2a/T3 set data and return any new PRs.

    Implements CONTEXT.md duplicate-day overwrite: if workout_id is present in
    the request, the existing workout is overwritten. No RM validation per
    CONTEXT.md Decision 2 (T-1-09).

    Returns:
        {"workout_id": int, "new_alltime_prs": list[dict], "new_block_prs": list[dict]} with HTTP 201.
    """
    return save_workout(body.model_dump())


# ---------------------------------------------------------------------------
# Block 1→2 atomic transition endpoint (PROG-08/09)
# ---------------------------------------------------------------------------


@app.put(f"{API_PREFIX}/blocks/{{id}}/transition-to-block-2")
def put_transition_to_block_2(id: int, body: Block2Transition) -> dict:
    """PROG-08/09: Atomically transition a Block 1 run to Block 2.

    CONTEXT.md locked workflow — single atomic call:
    1. Guard: block must exist (404) and block_number must be 1 (409 if already 2).
    2. Atomic DB update: block_number=2, current_week=7, T2a TMs updated.
    3. Response includes the updated block AND the week 7 / day 1 prescription
       so the frontend can render the next workout immediately (no second round-trip).

    The drop_set_basis switch from "tm" to "rm" is automatic — it falls out of
    T1_TABLE[7] reading drop_set_basis="rm" inside build_prescription() (PROG-09).

    T-1-08 mitigated: The block_number == 1 guard prevents re-running the transition
    and double-mutating TMs.
    """
    try:
        updated_block = transition_to_block_2(id, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    if updated_block is None:
        raise HTTPException(status_code=404, detail="block not found")

    # Build the week 7 / day 1 prescription so the frontend has it immediately
    week7_prescription = prescription.build_prescription(7, 1, updated_block)

    # Enrich with all-time RM for the T1 find_rm
    lift = week7_prescription["t1"]["lift"]
    find_rm = week7_prescription["t1"]["find_rm"]
    conn = get_connection()
    try:
        week7_prescription["t1"]["all_time_rm"] = get_alltime_rm(conn, lift, find_rm)
        # Block 2 — also include block1_target (the parent run is the block_id we just transitioned)
        # After transition, the block_number is 2 but parent_run_id wasn't set automatically.
        # For the transition response, block1 target = best RM from this same block's Block 1 data.
        # We search rep_maxes for block_id=id (same block, which was block1 up to this point).
        from workouts import get_block_rm
        week7_prescription["t1"]["block1_target"] = get_block_rm(conn, id, lift, find_rm)
    finally:
        conn.close()

    return {
        "block": updated_block,
        "week7_prescription": week7_prescription,
    }
