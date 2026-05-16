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
- API_PREFIX constant: "/api/v1" — all Phase 1 routes use this prefix.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from blocks import (
    advance_week,
    complete_block,
    create_block,
    get_block,
    get_completed_days,
    get_current_block,
    update_t2a_tms,
)
from db import get_connection, init_db

API_PREFIX = "/api/v1"


# ---------------------------------------------------------------------------
# Pydantic request models
# ---------------------------------------------------------------------------


class BlockCreate(BaseModel):
    """Request body for POST /api/v1/blocks (API-02).

    All TM fields must be positive (gt=0) to reject invalid/zero values
    (T-1-12, RESEARCH.md Known Threat Patterns). This is a structural
    bounds check distinct from RM weight validation, which is permissive
    per CONTEXT.md Decision 2.
    """

    tm_squat: int = Field(gt=0)
    tm_bench: int = Field(gt=0)
    tm_deadlift: int = Field(gt=0)
    tm_ohp: int = Field(gt=0)
    t2a_tm_rdl: float = Field(gt=0)
    t2a_tm_bss: float = Field(gt=0)
    t2a_tm_db_bench: float = Field(gt=0)
    t2a_tm_db_ohp: float = Field(gt=0)


class T2aTmUpdate(BaseModel):
    """Request body for PUT /api/v1/blocks/{id}/t2a-tms (API-09).

    All four T2a TM fields must be positive (T-1-12).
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
# Block endpoints (API-02 / 03 / 04 / 06 / 07 / 09)
# IMPORTANT: /blocks/current must be registered BEFORE /blocks/{id} so the
# literal path segment "current" is not captured as an integer id param.
# ---------------------------------------------------------------------------


@app.post(f"{API_PREFIX}/blocks", status_code=201)
def post_blocks(body: BlockCreate) -> dict:
    """API-02: Start a new 12-week training block.

    Creates the block at week 1, block_number 1, status active, with T1 and
    T2a TMs stored. Returns the created block with HTTP 201.
    """
    return create_block(body.model_dump())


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
