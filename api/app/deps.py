"""FastAPI dependencies that read shared, read-only application state (program config, clock)."""
import sqlite3
from datetime import datetime

from fastapi import Depends, Request

from .db import get_conn
from .program.config_types import ProgramConfig


def active_program(conn: sqlite3.Connection, base: ProgramConfig) -> ProgramConfig:
    """`base` resolved to the program the `program` setting names (re-read, so a switch in the same request counts)."""
    import json
    row = conn.execute("SELECT value_json FROM settings WHERE key = 'program'").fetchone()
    return base if row is None else base.resolve(json.loads(row["value_json"]))


def get_program(request: Request, conn: sqlite3.Connection = Depends(get_conn)) -> ProgramConfig:
    """The program in force: the startup program, or the one the `program` setting names (Settings > Program).
    Every program file the server knows hangs off it as `.siblings`."""
    base: ProgramConfig = request.app.state.program
    row = conn.execute("SELECT value_json FROM settings WHERE key = 'program'").fetchone()
    if row is None:
        return base
    import json
    return base.resolve(json.loads(row["value_json"]))


def get_base_program(request: Request) -> ProgramConfig:
    """The program the server started with (the root of `.siblings`): what the event log is projected against."""
    return request.app.state.program


def get_now(request: Request) -> datetime:
    """The current time as an aware datetime, from the injectable `app.state.clock`."""
    return request.app.state.clock()
