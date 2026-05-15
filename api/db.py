"""
Database connection layer for JT2.0 Tracker.

Responsibilities:
- DATABASE_PATH: resolved from env var, defaulting to ./jt20.db
- init_db(): creates schema, enables WAL mode (ONCE — persists in DB file)
- get_connection(): per-request connection with check_same_thread=False,
  Row factory, PRAGMA foreign_keys=ON, PRAGMA synchronous=NORMAL (per-connection)
"""

import os
import sqlite3
from pathlib import Path

# Read DB path from env; default to ./jt20.db relative to CWD
DATABASE_PATH: str = os.environ.get("DATABASE_PATH", "./jt20.db")

# Resolve schema.sql relative to this file so it works regardless of CWD
_SCHEMA_PATH = Path(__file__).parent / "schema.sql"


def init_db() -> None:
    """Create schema and enable WAL mode.

    Called ONCE at application startup via the lifespan handler.
    WAL mode is a DB-file property that persists after first set — do NOT call
    PRAGMA journal_mode=WAL on every connection (Anti-Pattern, RESEARCH.md).
    """
    conn = sqlite3.connect(DATABASE_PATH)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        schema_sql = _SCHEMA_PATH.read_text()
        conn.executescript(schema_sql)
        conn.commit()
    finally:
        conn.close()


def get_connection() -> sqlite3.Connection:
    """Open a new per-request SQLite connection.

    Connection settings:
    - check_same_thread=False: required because FastAPI may cross OS threads
      between startup and request handling (RESEARCH.md Pitfall 1).
    - row_factory=sqlite3.Row: enables dict-like column access (row["name"]).
    - PRAGMA foreign_keys=ON: enforce FK constraints per connection.
    - PRAGMA synchronous=NORMAL: faster writes; connection-scoped (NOT persisted
      in the DB file), so MUST be set here on every connection (RESEARCH.md Pitfall 2).
    """
    conn = sqlite3.connect(DATABASE_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn
