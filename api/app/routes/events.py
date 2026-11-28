"""The single write path (POST /events) and the event-derived reads."""
import json
import sqlite3
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from ..db import get_conn
from ..deps import active_program, get_base_program, get_now, get_program
from ..events.store import MAX_BATCH, ingest
from ..program.config_types import ProgramConfig
from ..services import state as st
from ..services.ha_dispatch import dispatch as ha_dispatch
from ..services.errors import ApiError
from ..services.suggestions import all_suggestions

router = APIRouter()


class EventBatch(BaseModel):
    """Events are validated one by one by ingest(), so one malformed event cannot sink the batch."""
    events: list[Any] = Field(max_length=MAX_BATCH)


@router.post("/events")
def post_events(batch: EventBatch, request: Request, conn: sqlite3.Connection = Depends(get_conn),
                program: ProgramConfig = Depends(get_base_program), now: datetime = Depends(get_now)):
    """Append a batch of events. 200 with one result per event (accepted | duplicate | rejected | retry)."""
    try:
        res = ingest(conn, program, batch.events, now=now)
    except sqlite3.OperationalError as exc:
        # another writer held the database past busy_timeout: nothing was written, the client keeps the batch queued and retries
        if "locked" not in str(exc) and "busy" not in str(exc):
            raise
        return JSONResponse({"detail": {"code": "database_busy", "message": "the database is busy, try again"}},
                            status_code=503, headers={"Retry-After": "2"})
    hooks = getattr(request.app.state, "ha_hooks", None)
    if hooks is not None:
        ha_dispatch(hooks, conn, active_program(conn, program), batch.events, res.results, now)      # best effort, never raises
    pending = conn.execute("SELECT COUNT(*) FROM tm_proposals WHERE status = 'pending'").fetchone()[0]
    return {"results": res.results, "counts": res.counts, "cursor": res.cursor, "pending_proposal_count": pending}


@router.get("/events")
def list_events(after: int = Query(0, ge=0), limit: int = Query(200, ge=1, le=1000),
                conn: sqlite3.Connection = Depends(get_conn)):
    """The raw log in arrival order, `after` a cursor (the `ord` of the last event the caller has)."""
    rows = conn.execute("SELECT * FROM events WHERE ord > ? ORDER BY ord LIMIT ?", (after, limit)).fetchall()
    return {"events": [{"ord": e["ord"], "id": e["id"], "type": e["type"], "at": e["device_time"],
                        "received_at": e["received_at"], "program_id": e["program_id"], "session_id": e["session_id"],
                        "payload": json.loads(e["payload_json"])} for e in rows],
            "cursor": rows[-1]["ord"] if rows else after}


@router.get("/state")
def get_state(conn: sqlite3.Connection = Depends(get_conn), program: ProgramConfig = Depends(get_program),
              now: datetime = Depends(get_now)):
    return st.app_state(conn, program, now=now)


@router.get("/history")
def get_history(include_deleted: bool = False, limit: int = Query(200, ge=1, le=1000),
                before_seq: int | None = Query(None, ge=0), conn: sqlite3.Connection = Depends(get_conn),
                program: ProgramConfig = Depends(get_program)):
    return {"sessions": st.history(conn, program, include_deleted=include_deleted, limit=limit, before_seq=before_seq)}


@router.get("/history/{session_id}")
def get_history_session(session_id: str, conn: sqlite3.Connection = Depends(get_conn),
                        program: ProgramConfig = Depends(get_program)):
    return st.session_detail(conn, program, session_id)


@router.get("/export")
def get_export(conn: sqlite3.Connection = Depends(get_conn), program: ProgramConfig = Depends(get_program),
               now: datetime = Depends(get_now)):
    return JSONResponse(st.export_json(conn, program, now=now),
                        headers={"Content-Disposition": 'attachment; filename="ezgym-export.json"'})


@router.get("/export.csv")
def get_export_csv(conn: sqlite3.Connection = Depends(get_conn)):
    return Response(st.export_csv(conn), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="ezgym-export.csv"'})


@router.get("/tm-proposals")
def get_proposals(status: str = "pending", conn: sqlite3.Connection = Depends(get_conn)):
    """Read-only; decisions go through POST /events (tm_proposal_decided)."""
    return {"proposals": st.list_proposals(conn, status)}


@router.get("/tm-history")
def get_tm_history(lift: str | None = None, conn: sqlite3.Connection = Depends(get_conn),
                   program: ProgramConfig = Depends(get_program)):
    if lift is not None and lift not in program.lifts:
        raise ApiError(422, "unknown_lift", f"unknown lift {lift!r}")
    return {"history": st.tm_history(conn, lift)}


@router.get("/suggestions")
def get_suggestions(status: str = "pending", conn: sqlite3.Connection = Depends(get_conn),
                    program: ProgramConfig = Depends(get_program)):
    """Read-only; decisions go through POST /events (suggestion_decided)."""
    if status not in ("pending", "accepted", "kept", "all"):
        raise ApiError(422, "bad_status", f"status must be pending, accepted, kept or all, not {status!r}")
    rows = all_suggestions(conn, program)
    return {"suggestions": [r for r in rows if status == "all" or r["status"] == status]}
