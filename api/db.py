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


# Additive migration: exercise selection columns added to blocks.
# NOT NULL omitted from ALTER TABLE — SQLite constraint on ADD COLUMN; schema.sql
# retains NOT NULL for fresh DB creation via CREATE TABLE IF NOT EXISTS.
_EXERCISE_COLUMNS: list[tuple[str, str]] = [
    ("exercise_t1_squat",      "TEXT DEFAULT 'Back squat'"),
    ("exercise_t1_bench",      "TEXT DEFAULT 'Barbell bench press'"),
    ("exercise_t1_deadlift",   "TEXT DEFAULT 'Conventional deadlift'"),
    ("exercise_t1_ohp",        "TEXT DEFAULT 'Standing OHP'"),
    ("exercise_t2a_rdl",       "TEXT DEFAULT 'Romanian deadlift'"),
    ("exercise_t2a_bss",       "TEXT DEFAULT 'Bulgarian split squat'"),
    ("exercise_t2a_db_bench",  "TEXT DEFAULT 'DB bench press'"),
    ("exercise_t2a_db_ohp",    "TEXT DEFAULT 'DB OHP seated'"),
    ("exercise_t3a_squat",     "TEXT DEFAULT 'Nordic curl negatives'"),
    ("exercise_t3b_squat",     "TEXT DEFAULT 'Sissy squat'"),
    ("exercise_t3a_bench",     "TEXT DEFAULT 'Cable tricep pushdown'"),
    ("exercise_t3b_bench",     "TEXT DEFAULT 'DB curl'"),
    ("exercise_t3a_deadlift",  "TEXT DEFAULT 'Cable lat raise'"),
    ("exercise_t3b_deadlift",  "TEXT DEFAULT 'DB curl'"),
    ("exercise_t3a_ohp",       "TEXT DEFAULT 'Face pull'"),
    ("exercise_t3b_ohp",       "TEXT DEFAULT 'Sissy squat'"),
    # T2b: empty string default — no predefined exercise, user sets at block creation (D-06)
    ("exercise_t2b_squat",    "TEXT DEFAULT ''"),
    ("exercise_t2b_bench",    "TEXT DEFAULT ''"),
    ("exercise_t2b_deadlift", "TEXT DEFAULT ''"),
    ("exercise_t2b_ohp",      "TEXT DEFAULT ''"),
    # T3C: NULL default — absent until user adds in-workout (D-13, D-17)
    ("exercise_t3c_squat",    "TEXT DEFAULT NULL"),
    ("exercise_t3c_bench",    "TEXT DEFAULT NULL"),
    ("exercise_t3c_deadlift", "TEXT DEFAULT NULL"),
    ("exercise_t3c_ohp",      "TEXT DEFAULT NULL"),
]


def _migrate_exercise_columns(conn: sqlite3.Connection) -> None:
    """Add exercise selection columns to blocks table if they don't exist yet."""
    for col_name, col_def in _EXERCISE_COLUMNS:
        try:
            conn.execute(f"ALTER TABLE blocks ADD COLUMN {col_name} {col_def}")
            conn.commit()
        except sqlite3.OperationalError:
            pass  # Column already exists


def _migrate_workouts_columns(conn: sqlite3.Connection) -> None:
    """Add duration_seconds to workouts table for existing DBs (Phase 20).

    Idempotent: passes silently if the column already exists.
    """
    try:
        conn.execute("ALTER TABLE workouts ADD COLUMN duration_seconds INTEGER")
        conn.commit()
    except sqlite3.OperationalError:
        pass  # Column already exists


def init_db() -> None:
    """Create schema, enable WAL mode, and run additive migrations.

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
        _migrate_exercise_columns(conn)
        _migrate_workouts_columns(conn)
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
