"""GET /program: derived program state."""
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends

from ..db import get_conn
from ..deps import get_now, get_program
from ..program.config_types import ProgramConfig
from ..services import program_view as pv
from ..services.state import program_state

router = APIRouter()


@router.get("/program")
def get_program_state(conn: sqlite3.Connection = Depends(get_conn), program: ProgramConfig = Depends(get_program),
                      now: datetime = Depends(get_now)):
    """Position of the next session, TMs in force, pending proposals, block layout, recent sessions."""
    return program_state(conn, program, now=now)


@router.get("/program/sessions/{seq}")
def get_program_session(seq: int, conn: sqlite3.Connection = Depends(get_conn),
                        program: ProgramConfig = Depends(get_program)):
    """Any session position: done (results, TMs it used) or prescribed by the server with the current TMs and plate plans."""
    return pv.get_session(conn, program, seq)


@router.get("/program/blocks/{block_key}")
def get_program_block(block_key: str, macro_cycle: int | None = None, conn: sqlite3.Connection = Depends(get_conn),
                      program: ProgramConfig = Depends(get_program)):
    """One block's sessions in order (macro_cycle defaults to the current pass through the blocks)."""
    return pv.get_block(conn, program, block_key, macro_cycle)


@router.get("/program/lifts/{lift}")
def get_program_lift(lift: str, conn: sqlite3.Connection = Depends(get_conn),
                     program: ProgramConfig = Depends(get_program)):
    """TM history with why, and e1RM per finished session beside the TM in force."""
    return pv.get_lift(conn, program, lift)
