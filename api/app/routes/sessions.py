"""GET /sessions/next and POST /sessions."""
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from ..db import get_conn
from ..deps import get_now, get_program
from ..program.config_types import ProgramConfig
from ..schemas import SessionLogIn
from ..services.payload import build_next_session
from ..services.sessions import log_session

router = APIRouter()


@router.get("/sessions/next")
def next_session(request: Request, conn: sqlite3.Connection = Depends(get_conn),
                 program: ProgramConfig = Depends(get_program), now: datetime = Depends(get_now)):
    """The whole next session as one JSON payload. The ETag is the payload hash; a matching
    If-None-Match gets 304 so an offline client can cheaply check its cache."""
    payload = build_next_session(conn, program, now=now)
    etag = f'"{payload["payload_hash"]}"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    return JSONResponse(payload, headers={"ETag": etag})


@router.post("/sessions")
def post_session(data: SessionLogIn, conn: sqlite3.Connection = Depends(get_conn),
                 program: ProgramConfig = Depends(get_program), now: datetime = Depends(get_now)):
    """Log a completed session: 201 the first time, 200 with duplicate true on a replay."""
    outcome = log_session(conn, program, data, now=now)
    return JSONResponse(outcome.body, status_code=outcome.status_code)
