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
- PUT /api/v1/blocks/{id}/rewind-week: D-03 — decrement current_week by 1 (no data deletion).
- POST /api/v1/blocks/{id}/restart: D-01/D-04 — abandon current block, open new block at week 1 with copied TMs.
- PUT /api/v1/blocks/{id}/t2a-tms: API-09 — update T2a training maxes.
- GET /api/v1/prescription/{week}/{day}: API-15 — full T1/T2a/T3 prescription.
- GET /api/v1/blocks/{id}/t2a-weights: API-08 — T2a calculated weights for current week.
- POST /api/v1/workouts: API-10 — persist a workout with set data and return split new_alltime_prs/new_block_prs arrays.
- PUT /api/v1/blocks/{id}/transition-to-block-2: PROG-08/09 — atomic Block 1→2 transition.
- GET /api/v1/blocks: block history list — all blocks newest-first with starting_tms and final_1rms.
- GET /api/v1/blocks/{id}/summary: block summary — T1 and T2a progression for in-progress or completed block.
- GET /api/v1/rep-maxes/{lift}: API-13 — all-time rep-max records for a lift.
- GET /api/v1/rep-maxes/{lift}/block/{block_id}: API-14 — block-scoped rep-maxes per rep target.
- ALLOWED_LIFTS constant: {"squat", "bench", "deadlift", "ohp"} — lift validation set.
- API_PREFIX constant: "/api/v1" — all routes use this prefix.
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator

import prescription
from blocks import (
    advance_week,
    complete_block,
    create_block,
    get_block,
    get_completed_days,
    get_current_block,
    restart_block,
    rewind_week,
    transition_to_block_2,
    update_exercises,
    update_t1_tms,
    update_t2a_tms,
)
from db import get_connection, init_db
from workouts import (
    delete_set,
    delete_workout,
    get_alltime_rm,
    get_workout_sets,
    save_workout,
    update_set,
)

API_PREFIX = "/api/v1"

# Allowed lift names for rep-maxes validation (T-03-01)
ALLOWED_LIFTS = {"squat", "bench", "deadlift", "ohp"}

# Route-side allowlist for set type path parameter (T-07-04 mitigated)
# Mirrors workouts.VALID_SET_TYPES — validates before calling the data layer.
VALID_SET_TYPES = {'t1', 't2a', 't3'}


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
    # T2b exercise slots — empty string default (user sets at block creation, D-06)
    exercise_t2b_squat:     str = ""
    exercise_t2b_bench:     str = ""
    exercise_t2b_deadlift:  str = ""
    exercise_t2b_ohp:       str = ""
    # T3C is NOT included here — T3C is workout-time add-only per D-13


class T1TmUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/tms.

    All four T1 TM fields must be positive.
    """

    tm_squat: int = Field(gt=0)
    tm_bench: int = Field(gt=0)
    tm_deadlift: int = Field(gt=0)
    tm_ohp: int = Field(gt=0)


class T2aTmUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/t2a-tms (API-09).

    All four T2a TM fields must be positive (T-1-12).
    """

    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)


class ExerciseUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/exercises (D-21).

    All fields optional — only non-None fields are updated (partial update).
    Covers all 24 exercise slots: T1 x4, T2a x4, T2b x4, T3A x4, T3B x4, T3C x4.
    T3C slots are included so "Save for future" path can persist them (D-16).
    """

    exercise_t1_squat:      Optional[str] = None
    exercise_t1_bench:      Optional[str] = None
    exercise_t1_deadlift:   Optional[str] = None
    exercise_t1_ohp:        Optional[str] = None
    exercise_t2a_rdl:       Optional[str] = None
    exercise_t2a_bss:       Optional[str] = None
    exercise_t2a_db_bench:  Optional[str] = None
    exercise_t2a_db_ohp:    Optional[str] = None
    exercise_t2b_squat:     Optional[str] = None
    exercise_t2b_bench:     Optional[str] = None
    exercise_t2b_deadlift:  Optional[str] = None
    exercise_t2b_ohp:       Optional[str] = None
    exercise_t3a_squat:     Optional[str] = None
    exercise_t3a_bench:     Optional[str] = None
    exercise_t3a_deadlift:  Optional[str] = None
    exercise_t3a_ohp:       Optional[str] = None
    exercise_t3b_squat:     Optional[str] = None
    exercise_t3b_bench:     Optional[str] = None
    exercise_t3b_deadlift:  Optional[str] = None
    exercise_t3b_ohp:       Optional[str] = None
    exercise_t3c_squat:     Optional[str] = None
    exercise_t3c_bench:     Optional[str] = None
    exercise_t3c_deadlift:  Optional[str] = None
    exercise_t3c_ohp:       Optional[str] = None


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
    duration_seconds: Optional[int] = None
    session_rpe: Optional[int] = None   # Session-level RPE 1-10; None if not rated
    workout_id: Optional[int] = None   # Present -> overwrite existing workout
    t1_sets: list[dict] = []
    t2a_sets: list[dict] = []
    t3_sets: list[dict] = []

    @field_validator('session_rpe')
    @classmethod
    def validate_session_rpe(cls, v):
        """Validate session_rpe is an integer 1-10 inclusive, or None."""
        if v is not None and (v < 1 or v > 10):
            raise ValueError('session_rpe must be an integer between 1 and 10')
        return v


class WorkoutDurationUpdate(BaseModel):
    """Request body for PATCH /api/v1/workouts/{id}/duration (D-10)."""

    duration_seconds: int


class BlockRestart(BaseModel):
    """Request body for POST /api/v1/blocks/{id}/restart (D-01/D-04).

    All eight TM fields required — the frontend pre-populates them from the
    current block, so the user always sends explicit values rather than
    inheriting silently from the abandoned block.
    All values must be positive (structural guard — same rationale as T-1-12).
    """

    tm_squat: int = Field(gt=0)
    tm_bench: int = Field(gt=0)
    tm_deadlift: int = Field(gt=0)
    tm_ohp: int = Field(gt=0)
    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)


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


class SetUpdate(BaseModel):
    """Request body for PUT /api/v1/sets/{type}/{id} (D-06, D-11, D-12).

    Both fields must be positive (T-07-05: Pydantic Field(gt=0) guard).
    """

    weight: float = Field(gt=0)
    reps_actual: int = Field(gt=0)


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
        # T2b slots — persist custom exercises entered at block creation (Pitfall 5)
        "t2b_squat":    body.exercise_t2b_squat,
        "t2b_bench":    body.exercise_t2b_bench,
        "t2b_deadlift": body.exercise_t2b_deadlift,
        "t2b_ohp":      body.exercise_t2b_ohp,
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
    try:
        _save_custom_exercises(body)
    except Exception:
        # Non-fatal: block was created successfully; custom exercise name
        # persistence is best-effort and should not 500 the response (WR-04).
        pass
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
def put_advance_week(id: int, force: bool = False) -> dict:
    """API-06: Advance the block to the next week.

    Guard: all 4 days of the current week must be logged. Returns HTTP 409
    if the week is incomplete (T-1-13, RESEARCH.md Pitfall 5).
    Pass ?force=true to bypass the guard when a day was intentionally skipped.
    Returns the updated block on success.
    """
    try:
        return advance_week(id, force=force)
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


@app.put(f"{API_PREFIX}/blocks/{{id}}/rewind-week")
def put_rewind_week(id: int) -> dict:
    """D-03: Decrement the block's current_week by 1, with no data deletion.

    Workouts already logged for the rewound week remain as historical records.
    Returns HTTP 409 if the block is already at week 1 (cannot rewind further).
    Returns HTTP 404 if the block does not exist.
    Returns the updated block on success.
    """
    try:
        return rewind_week(id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="block not found") from exc
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.post(f"{API_PREFIX}/blocks/{{id}}/restart")
def post_restart_block(id: int, body: BlockRestart) -> dict:
    """D-01/D-04: Close the current block as 'abandoned' and open a new active block.

    Handles both 'Restart block' and 'Restart full program' (D-04 — same backend).
    The new block starts at week 1 with the TMs from the request body. Exercise
    selections carry forward from the abandoned block. Returns HTTP 404 if the
    block does not exist. Returns the newly created block on success.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return restart_block(id, body.model_dump())


@app.put(f"{API_PREFIX}/blocks/{{id}}/tms")
def put_t1_tms(id: int, body: T1TmUpdate) -> dict:
    """Update the four T1 training max fields on a block.

    Returns the updated block.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    return update_t1_tms(id, body.model_dump())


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


@app.put(f"{API_PREFIX}/blocks/{{id}}/exercises")
def put_exercises(id: int, body: ExerciseUpdate) -> dict:
    """D-21: Update exercise selections on an active block (mid-block swap).

    Partial update — only non-None fields in the request body are written to the
    block row. Forward-only semantics per D-22: sets already logged under old
    exercise names are not touched.

    Also persists non-empty T3C exercise names to the custom_exercises table so
    they appear in future datalist suggestions (Research Pitfall 5, D-16).

    Returns the updated block dict.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    # Filter None values — only update provided fields
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    # Persist T3C exercise names to custom_exercises for future datalist suggestions (D-16)
    t3c_keys = [k for k in updates if k.startswith("exercise_t3c_")]
    if t3c_keys:
        now = datetime.now(timezone.utc).isoformat()
        conn = get_connection()
        try:
            for key in t3c_keys:
                name = updates[key]
                if name:
                    # Derive tier_key: "exercise_t3c_squat" → "t3c_squat"
                    tier_key = key.removeprefix("exercise_")
                    conn.execute(
                        "INSERT OR IGNORE INTO custom_exercises (slot, name, created_at) VALUES (?, ?, ?)",
                        (tier_key, name, now),
                    )
            conn.commit()
        finally:
            conn.close()
    return update_exercises(id, updates)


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
# Block history list and block summary endpoints
# IMPORTANT: GET /api/v1/blocks must be registered AFTER POST /api/v1/blocks
# (same path, different HTTP methods — FastAPI handles this automatically).
# GET /api/v1/blocks/{id}/summary has a /summary suffix and does NOT conflict
# with GET /api/v1/blocks/{id}.
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/blocks")
def get_blocks_list() -> list:
    """Return all blocks ordered by id descending (newest first).

    Each block entry includes:
    - id, block_number, started_at, completed_at, status
    - starting_tms: {squat, bench, deadlift, ohp} from tm_* columns
    - final_1rms: {lift: weight} for the best 1RM per lift in that block
      (empty dict if no 1RM attempts have been logged)
    """
    conn = get_connection()
    try:
        block_rows = conn.execute(
            "SELECT * FROM blocks ORDER BY id DESC"
        ).fetchall()

        result = []
        for block in block_rows:
            starting_tms = {
                "squat": block["tm_squat"],
                "bench": block["tm_bench"],
                "deadlift": block["tm_deadlift"],
                "ohp": block["tm_ohp"],
            }
            # N+1 query accepted per T-03-04 (bounded block count, single user)
            rm_rows = conn.execute(
                """
                SELECT lift, MAX(weight) AS weight FROM rep_maxes
                WHERE block_id = ? AND reps = 1
                GROUP BY lift
                """,
                (block["id"],),
            ).fetchall()
            final_1rms = {row["lift"]: float(row["weight"]) for row in rm_rows}

            result.append({
                "id": block["id"],
                "block_number": block["block_number"],
                "started_at": block["started_at"],
                "completed_at": block["completed_at"],
                "status": block["status"],
                "starting_tms": starting_tms,
                "final_1rms": final_1rms,
            })
    finally:
        conn.close()

    return result


@app.get(f"{API_PREFIX}/blocks/{{id}}/summary")
def get_block_summary(id: int) -> dict:
    """Return a full progression summary for a block (in-progress or completed).

    Response includes:
    - Block metadata (id, block_number, started_at, completed_at, current_week, status)
    - t1_progression: list of {lift, starting_tm, week6_1rm, week12_1rm} for each T1 lift
      - week6_1rm: best 1RM logged in weeks 1-6 (null if none)
      - week12_1rm: best 1RM logged in weeks 7-12 (null if none)
    - t2a_progression: list of {exercise, starting_weight, current_or_final_weight} for
      each T2a movement

    Returns HTTP 404 if block not found.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")

    conn = get_connection()
    try:
        # T1 progression — one entry per lift
        t1_lifts = ["squat", "bench", "deadlift", "ohp"]
        t1_progression = []
        for lift in t1_lifts:
            starting_tm = block[f"tm_{lift}"]
            rows = conn.execute(
                """
                SELECT rm.weight, w.week FROM rep_maxes rm
                JOIN workouts w ON w.id = rm.workout_id
                WHERE rm.block_id = ? AND rm.lift = ? AND rm.reps = 1
                ORDER BY w.week, rm.weight DESC
                """,
                (id, lift),
            ).fetchall()

            week6_candidates = [float(r["weight"]) for r in rows if r["week"] <= 6]
            week12_candidates = [float(r["weight"]) for r in rows if r["week"] >= 7]
            week6_1rm = max(week6_candidates) if week6_candidates else None
            week12_1rm = max(week12_candidates) if week12_candidates else None

            t1_progression.append({
                "lift": lift,
                "starting_tm": starting_tm,
                "week6_1rm": week6_1rm,
                "week12_1rm": week12_1rm,
            })

        # T2a progression — one entry per T2a exercise
        t2a_exercises = ["rdl", "bss", "db_bench", "db_ohp"]
        t2a_progression = []
        for exercise in t2a_exercises:
            t2a_tm = block[f"t2a_tm_{exercise}"]
            # Starting weight = TM × week-1 T2a percentage (0.50), rounded per rounding table
            week1_rx = prescription.get_t2a_prescription(1, t2a_tm, exercise)
            starting_weight = week1_rx["weight"]

            row = conn.execute(
                """
                SELECT MAX(weight) AS weight FROM t2a_sets
                WHERE exercise = ? AND workout_id IN
                    (SELECT id FROM workouts WHERE block_id = ?)
                """,
                (exercise, id),
            ).fetchone()
            current_or_final_weight = float(row["weight"]) if row and row["weight"] is not None else None

            t2a_progression.append({
                "exercise": exercise,
                "starting_weight": starting_weight,
                "current_or_final_weight": current_or_final_weight,
            })
    finally:
        conn.close()

    return {
        "id": block["id"],
        "block_number": block["block_number"],
        "started_at": block["started_at"],
        "completed_at": block["completed_at"],
        "current_week": block["current_week"],
        "status": block["status"],
        "t1_progression": t1_progression,
        "t2a_progression": t2a_progression,
    }


@app.get(f"{API_PREFIX}/blocks/{{id}}/workouts")
def get_block_workouts(id: int) -> list:
    """Return all workouts for a block, ordered by id descending (newest first).

    Used by the Block History view to list individual workout day entries.
    Each entry includes: id, week, day, lift, logged_at.
    Returns HTTP 404 if block not found.
    """
    block = get_block(id)
    if block is None:
        raise HTTPException(status_code=404, detail="block not found")
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT
                workouts.id,
                workouts.week,
                workouts.day,
                workouts.lift,
                workouts.logged_at,
                workouts.duration_seconds,
                workouts.notes,
                workouts.session_rpe,
                COALESCE(t1s.t1_tonnage, 0) + COALESCE(t2s.t2a_tonnage, 0) + COALESCE(t3s.t3_tonnage, 0) AS tonnage
            FROM workouts
            LEFT JOIN (
                SELECT workout_id, SUM(weight * reps_actual) AS t1_tonnage
                FROM t1_sets
                GROUP BY workout_id
            ) t1s ON t1s.workout_id = workouts.id
            LEFT JOIN (
                SELECT workout_id, SUM(weight * reps_actual) AS t2a_tonnage
                FROM t2a_sets
                GROUP BY workout_id
            ) t2s ON t2s.workout_id = workouts.id
            LEFT JOIN (
                -- t3_sets.weight is nullable (bodyweight movements store NULL);
                -- NULL rows are excluded from SUM, so bodyweight-only T3 sets contribute 0 tonnage.
                SELECT workout_id, SUM(weight * reps_actual) AS t3_tonnage
                FROM t3_sets
                GROUP BY workout_id
            ) t3s ON t3s.workout_id = workouts.id
            WHERE workouts.block_id = ?
            ORDER BY workouts.id DESC
            """,
            (id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Rep-maxes endpoints (API-13 / API-14)
# IMPORTANT: /rep-maxes/{lift}/block/{block_id} has a more-specific path than
# /rep-maxes/{lift} — FastAPI matches both without conflict because the literal
# segment "block" distinguishes the two routes.
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/rep-maxes/{{lift}}")
def get_rep_maxes_by_lift(lift: str) -> dict:
    """API-13: Return all-time and per-block rep-max records for a given lift.

    `records`: is_alltime=1 rows only — one per rep count, used by the PR Board table.
    `block_history`: best weight per (block_number, reps) across all blocks — used by
    the strength progression chart to plot per-block improvement over time.

    Args:
        lift: One of squat, bench, deadlift, ohp. Returns HTTP 422 otherwise.

    Returns:
        {"lift": str,
         "records": [{reps, weight, date, block_number}, ...],
         "block_history": [{reps, weight, block_number}, ...]}
    """
    if lift not in ALLOWED_LIFTS:
        raise HTTPException(status_code=422, detail="invalid lift")

    conn = get_connection()
    try:
        alltime_rows = conn.execute(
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
            for row in alltime_rows
        ]

        history_rows = conn.execute(
            """
            SELECT b.block_number, rm.reps, MAX(rm.weight) AS weight
            FROM rep_maxes rm JOIN blocks b ON b.id = rm.block_id
            WHERE rm.lift = ?
            GROUP BY b.block_number, rm.reps
            ORDER BY b.block_number ASC, rm.reps ASC
            """,
            (lift,),
        ).fetchall()
        block_history = [
            {
                "reps": int(row["reps"]),
                "weight": float(row["weight"]),
                "block_number": int(row["block_number"]),
            }
            for row in history_rows
        ]
    finally:
        conn.close()

    return {"lift": lift, "records": records, "block_history": block_history}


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


# ---------------------------------------------------------------------------
# Phase 7: Set and workout history management endpoints (D-06, D-11, D-12, D-13)
# ---------------------------------------------------------------------------


@app.get(f"{API_PREFIX}/workouts/{{id}}/sets")
def get_workout_sets_endpoint(id: int) -> dict:
    """D-06/D-07: Return all set tiers and workout metadata for a single workout.

    Used by the Workout Detail view to display the title (week, day, lift) and
    the inline set list (t1_sets, t2a_sets, t3_sets).

    Returns HTTP 404 if the workout does not exist.
    """
    try:
        return get_workout_sets(id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="workout not found") from exc
        raise


@app.put(f"{API_PREFIX}/sets/{{type}}/{{id}}")
def put_set(type: str, id: int, body: SetUpdate) -> dict:
    """D-06/D-11/D-12: Update a single set's weight and reps_actual.

    For t1 sets, triggers a full PR recalculation (_recalculate_rep_maxes) for
    the affected lift/reps combination. Does NOT touch rep_maxes for t2a/t3 sets.

    Path param validation (T-07-04): returns HTTP 422 for unknown set types.
    Returns HTTP 404 if the set does not exist.
    """
    if type not in VALID_SET_TYPES:
        raise HTTPException(status_code=422, detail="invalid set type")
    try:
        return update_set(type, id, body.weight, body.reps_actual)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="set not found") from exc
        raise


@app.patch(f"{API_PREFIX}/workouts/{{id}}/duration")
def patch_workout_duration(id: int, body: WorkoutDurationUpdate) -> Response:
    """D-10: Update duration_seconds for an existing workout (post-save inline edit).

    Returns HTTP 204 on success, HTTP 404 if the workout does not exist.
    Uses parameterized queries throughout (T-20-02).
    """
    conn = get_connection()
    try:
        row = conn.execute("SELECT id FROM workouts WHERE id = ?", (id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="workout not found")
        conn.execute(
            "UPDATE workouts SET duration_seconds = ? WHERE id = ?",
            (body.duration_seconds, id),
        )
        conn.commit()
    finally:
        conn.close()
    return Response(status_code=204)


@app.delete(f"{API_PREFIX}/sets/{{type}}/{{id}}")
def delete_set_endpoint(type: str, id: int) -> dict:
    """D-06/D-11/D-13: Delete a single set row.

    For t1 sets, triggers a full PR recalculation (_recalculate_rep_maxes) for
    the affected lift/reps combination. Does NOT touch rep_maxes for t2a/t3 sets.

    Path param validation (T-07-04): returns HTTP 422 for unknown set types.
    Returns HTTP 404 if the set does not exist.
    """
    if type not in VALID_SET_TYPES:
        raise HTTPException(status_code=422, detail="invalid set type")
    try:
        return delete_set(type, id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="set not found") from exc
        raise


@app.delete(f"{API_PREFIX}/workouts/{{id}}")
def delete_workout_endpoint(id: int) -> dict:
    """D-06: Delete a workout and all its child set rows.

    Recalculates rep_maxes for all affected lift/reps combinations after deletion.
    Returns HTTP 404 if the workout does not exist.
    """
    try:
        return delete_workout(id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise HTTPException(status_code=404, detail="workout not found") from exc
        raise
