"""GET /program: derived program state."""
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends

from ..db import get_conn
from ..deps import get_now, get_program
from ..program.config_types import ProgramConfig
from ..services.state import program_state

router = APIRouter()


@router.get("/program")
def get_program_state(conn: sqlite3.Connection = Depends(get_conn), program: ProgramConfig = Depends(get_program),
                      now: datetime = Depends(get_now)):
    """Position of the next session, TMs in force, pending proposals, block layout, recent sessions."""
    return program_state(conn, program, now=now)
