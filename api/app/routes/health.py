"""GET /health: liveness plus a database check."""
import sqlite3

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ..db import SCHEMA_VERSION, connect

router = APIRouter()


@router.get("/health")
def health(request: Request):
    """200 with service identity; 503 {"status": "error"} when the database cannot answer SELECT 1."""
    try:
        conn = connect(request.app.state.db_path)
        try:
            conn.execute("SELECT 1").fetchone()
        finally:
            conn.close()
    except (sqlite3.Error, OSError):
        return JSONResponse({"status": "error"}, status_code=503)
    return {"status": "ok", "service": "ezgym", "api": 2, "schema": SCHEMA_VERSION,
            "program": request.app.state.program.id}
