"""GET /program and GET /tm-history: derived program state and TM history."""
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends

from ..db import get_conn
from ..deps import get_now, get_program
from ..program.config_types import ProgramConfig
from ..services.errors import ApiError
from ..services.state import program_state, tm_history

router = APIRouter()


@router.get("/program")
def get_program_state(conn: sqlite3.Connection = Depends(get_conn), program: ProgramConfig = Depends(get_program),
                      now: datetime = Depends(get_now)):
    """Position of the next session, TMs in force, pending proposals, block layout, recent sessions."""
    return program_state(conn, program, now=now)


@router.get("/tm-history")
def get_tm_history(lift: str | None = None, conn: sqlite3.Connection = Depends(get_conn),
                   program: ProgramConfig = Depends(get_program)):
    """TM history with dates, oldest first; `?lift=` narrows it to one lift."""
    if lift is not None and lift not in program.lifts:
        raise ApiError(422, "unknown_lift", f"unknown lift {lift!r}")
    return {"history": tm_history(conn, lift)}
