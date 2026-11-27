"""GET /sessions/next (the write path is POST /events)."""
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from ..db import get_conn
from ..deps import get_now, get_program
from ..program.config_types import ProgramConfig
from ..services.payload import build_next_session

router = APIRouter()


def etag_matches(header: str | None, etag: str) -> bool:
    """RFC 9110 13.1.2: If-None-Match is a comma-separated list or `*`, compared weakly (W/ prefix ignored).
    A compressing proxy such as Traefik turns the strong ETag into W/"..." so the client revalidates with that."""
    if not header:
        return False
    if header.strip() == "*":
        return True
    bare = etag.removeprefix("W/")
    return any(tag.strip().removeprefix("W/") == bare for tag in header.split(","))


@router.get("/sessions/next")
def next_session(request: Request, conn: sqlite3.Connection = Depends(get_conn),
                 program: ProgramConfig = Depends(get_program), now: datetime = Depends(get_now)):
    """The whole next session as one JSON payload. The ETag is the payload hash; a matching
    If-None-Match gets 304 so an offline client can cheaply check its cache."""
    payload = build_next_session(conn, program, now=now)
    etag = f'"{payload["payload_hash"]}"'
    if etag_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers={"ETag": etag})
    return JSONResponse(payload, headers={"ETag": etag})
