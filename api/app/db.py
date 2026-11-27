"""SQLite access (chunk 3): per-request connection, schema init, TM seeding.

connect(), init_db(), get_conn() FastAPI dependency. DDL lives in schema.sql. See docs/plan-sprint1.md section 6.1.

Connections run in autocommit mode (isolation_level=None); write paths wrap their work in transaction()
(BEGIN IMMEDIATE ... COMMIT, rollback on any exception) so concurrent writers serialise, and consistent
multi-query reads wrap theirs in read_transaction() (a WAL snapshot).
"""
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Iterator

from fastapi import Request

from .program.config_types import ProgramConfig
from .settings import db_path_setting

SCHEMA_FILE = Path(__file__).resolve().parent / "schema.sql"
SCHEMA_VERSION = 2


def get_db_path() -> Path:
    """Database file path (see settings.db_path_setting); the parent directory is created."""
    path = db_path_setting()
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def connect(path: str | os.PathLike | None = None) -> sqlite3.Connection:
    """Open a new connection: autocommit, Row factory, foreign keys on, WAL, 5 s busy timeout.

    One connection serves exactly one request; it is never shared. check_same_thread is off because
    FastAPI may run a request's dependency and its endpoint on different threadpool threads.
    """
    conn = sqlite3.connect(path if path is not None else get_db_path(), check_same_thread=False,
                           isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """BEGIN IMMEDIATE ... COMMIT; ROLLBACK if the body raises (including HTTP-style ApiError)."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


@contextmanager
def read_transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """A deferred transaction, so several SELECTs see one consistent snapshot (WAL)."""
    if conn.in_transaction:          # nested: join the caller's snapshot
        yield conn
        return
    conn.execute("BEGIN")
    try:
        yield conn
    finally:
        conn.execute("COMMIT")


def _statements(script: str) -> Iterator[str]:
    """Split a SQL script into complete statements (executescript would commit our transaction)."""
    buf = ""
    for line in script.splitlines(keepends=True):
        buf += line
        if sqlite3.complete_statement(buf):
            yield buf
            buf = ""
    if buf.strip() and any(not ln.strip().startswith("--") and ln.strip() for ln in buf.splitlines()):
        yield buf


def init_db(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime | None = None) -> None:
    """Create the schema when `PRAGMA user_version` is 0, then build the projection tables from the (empty) log so
    `tm_history` holds the program's starting TMs. Any other schema version fails loudly: there is no migration (the
    v1 schema stored current state, not events, and no real data existed). Idempotent, and safe when several
    processes start at once (one transaction, version re-checked inside it). `now` is accepted for compatibility.
    """
    from .events.store import rebuild_projection
    with transaction(conn):
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            for stmt in _statements(SCHEMA_FILE.read_text()):
                conn.execute(stmt)
            rebuild_projection(conn, program)
        elif version != SCHEMA_VERSION:
            raise RuntimeError(f"database schema version {version} is not supported (expected {SCHEMA_VERSION}): "
                               f"this is an old or foreign database; move it aside and start a fresh one")


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    """FastAPI dependency: one connection per request on `app.state.db_path`, closed in `finally`."""
    conn = connect(getattr(request.app.state, "db_path", None))
    try:
        yield conn
    finally:
        conn.close()
