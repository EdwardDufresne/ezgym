"""
Block lifecycle data-access layer for JT2.0 Tracker.

All functions open their own connection via db.get_connection() and close it
in a try/finally block. All SQL uses '?' parameterized placeholders — never
string interpolation (T-1-11, RESEARCH.md Anti-Patterns).

Exported functions:
  create_block(tms: dict) -> dict
  get_block(block_id: int) -> dict | None
  get_current_block() -> dict | None
  get_completed_days(block_id: int, week: int) -> list[int]
  advance_week(block_id: int) -> dict
  complete_block(block_id: int) -> dict
  rewind_week(block_id: int) -> dict
  restart_block(block_id: int) -> dict
  update_t2a_tms(block_id: int, t2a_tms: dict) -> dict
  row_to_dict(row) -> dict
"""

from datetime import datetime, timezone

import db


def row_to_dict(row) -> dict:
    """Convert a sqlite3.Row to a plain dict for JSON serialization."""
    return dict(row)


def create_block(tms: dict) -> dict:
    """Insert a new block row and return the created block as a dict.

    Args:
        tms: dict with keys:
            tm_squat, tm_bench, tm_deadlift, tm_ohp  (int — T1 training maxes)
            t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp  (float — T2a TMs)
            exercise_t1_squat ... exercise_t3b_ohp  (str — selected exercise names, optional)

    Returns:
        The created block as a dict (all columns).

    Satisfies PROG-01: starts a 12-week block with T1 and T2a TMs persisted.
    """
    started_at = datetime.now(timezone.utc).isoformat()
    conn = db.get_connection()
    try:
        cursor = conn.execute(
            """
            INSERT INTO blocks (
                started_at, completed_at, current_week, block_number,
                parent_run_id, status,
                tm_squat, tm_bench, tm_deadlift, tm_ohp,
                t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp,
                exercise_t1_squat, exercise_t1_bench, exercise_t1_deadlift, exercise_t1_ohp,
                exercise_t2a_rdl, exercise_t2a_bss, exercise_t2a_db_bench, exercise_t2a_db_ohp,
                exercise_t3a_squat, exercise_t3b_squat,
                exercise_t3a_bench, exercise_t3b_bench,
                exercise_t3a_deadlift, exercise_t3b_deadlift,
                exercise_t3a_ohp, exercise_t3b_ohp,
                exercise_t2b_squat, exercise_t2b_bench, exercise_t2b_deadlift, exercise_t2b_ohp,
                exercise_t3c_squat, exercise_t3c_bench, exercise_t3c_deadlift, exercise_t3c_ohp
            ) VALUES (?, NULL, 1, 1, NULL, 'active', ?, ?, ?, ?, ?, ?, ?, ?,
                      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                      ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                started_at,
                tms["tm_squat"],
                tms["tm_bench"],
                tms["tm_deadlift"],
                tms["tm_ohp"],
                tms["t2a_tm_rdl"],
                tms["t2a_tm_bss"],
                tms["t2a_tm_db_bench"],
                tms["t2a_tm_db_ohp"],
                tms.get("exercise_t1_squat",     "Back squat"),
                tms.get("exercise_t1_bench",     "Barbell bench press"),
                tms.get("exercise_t1_deadlift",  "Conventional deadlift"),
                tms.get("exercise_t1_ohp",       "Standing OHP"),
                tms.get("exercise_t2a_rdl",      "Romanian deadlift"),
                tms.get("exercise_t2a_bss",      "Bulgarian split squat"),
                tms.get("exercise_t2a_db_bench", "DB bench press"),
                tms.get("exercise_t2a_db_ohp",   "DB OHP seated"),
                tms.get("exercise_t3a_squat",    "Nordic curl negatives"),
                tms.get("exercise_t3b_squat",    "Sissy squat"),
                tms.get("exercise_t3a_bench",    "Cable tricep pushdown"),
                tms.get("exercise_t3b_bench",    "DB curl"),
                tms.get("exercise_t3a_deadlift", "Cable lat raise"),
                tms.get("exercise_t3b_deadlift", "DB curl"),
                tms.get("exercise_t3a_ohp",      "Face pull"),
                tms.get("exercise_t3b_ohp",      "Sissy squat"),
                tms.get("exercise_t2b_squat",    ""),
                tms.get("exercise_t2b_bench",    ""),
                tms.get("exercise_t2b_deadlift", ""),
                tms.get("exercise_t2b_ohp",      ""),
                tms.get("exercise_t3c_squat",    None),
                tms.get("exercise_t3c_bench",    None),
                tms.get("exercise_t3c_deadlift", None),
                tms.get("exercise_t3c_ohp",      None),
            ),
        )
        conn.commit()
        block_id = cursor.lastrowid
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    finally:
        conn.close()


def get_block(block_id: int) -> dict | None:
    """Fetch a single block by its primary key.

    Returns the block as a dict, or None if not found.
    """
    conn = db.get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row) if row is not None else None
    finally:
        conn.close()


def get_current_block() -> dict | None:
    """Fetch the current active block.

    Uses WHERE status='active' ORDER BY id DESC LIMIT 1 to prevent returning
    a stale completed block (RESEARCH.md Pitfall 4, T-1-14).

    Returns the active block as a dict, or None if no active block exists.
    """
    conn = db.get_connection()
    try:
        row = conn.execute(
            """
            SELECT * FROM blocks
            WHERE status = 'active'
            ORDER BY id DESC
            LIMIT 1
            """
        ).fetchone()
        return row_to_dict(row) if row is not None else None
    finally:
        conn.close()


def get_completed_days(block_id: int, week: int) -> list[int]:
    """Return the list of day numbers already logged for this block+week.

    Completed days are DERIVED from the workouts table via SELECT DISTINCT —
    never stored as a counter (RESEARCH.md Days-Logged Tracking, lines 655-664).

    Args:
        block_id: The block's primary key.
        week: The week number (1-12).

    Returns:
        Sorted list of day numbers (1-4) that have at least one workout logged.
    """
    conn = db.get_connection()
    try:
        rows = conn.execute(
            """
            SELECT DISTINCT day FROM workouts
            WHERE block_id = ? AND week = ?
            ORDER BY day
            """,
            (block_id, week),
        ).fetchall()
        return [row["day"] for row in rows]
    finally:
        conn.close()


def advance_week(block_id: int, force: bool = False) -> dict:
    """Increment the block's current_week by 1, guarded by the 4-day completeness check.

    No-skip-days guard (T-1-13, ROADMAP criterion 5, PROG-02):
    - Counts DISTINCT logged days for current_week via get_completed_days.
    - If fewer than 4 distinct days, raises ValueError("week not complete").
    - The endpoint maps this ValueError to HTTP 409.
    - Pass force=True to bypass the guard (skip-day use case).

    Week is capped at 12 (block maximum).

    All reads and the write are consolidated into a single connection and a single
    BEGIN/COMMIT to eliminate the TOCTOU window where two concurrent requests could
    both pass the completeness guard before either commits (CR-02).

    Args:
        block_id: The block's primary key.
        force: If True, skip the 4-day completeness check.

    Returns:
        The updated block as a dict.

    Raises:
        ValueError: if the block is not found.
        ValueError: if the block is not active (status guard).
        ValueError: if the current week has fewer than 4 distinct logged days (unless force).
    """
    conn = db.get_connection()
    try:
        conn.execute("BEGIN")
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row is None:
            raise ValueError(f"block {block_id} not found")
        block = row_to_dict(row)
        if block["status"] != "active":
            raise ValueError(f"block {block_id} is not active")
        current_week = block["current_week"]
        if not force:
            days = conn.execute(
                "SELECT COUNT(DISTINCT day) FROM workouts WHERE block_id = ? AND week = ?",
                (block_id, current_week),
            ).fetchone()[0]
            if days < 4:
                raise ValueError("week not complete")
        new_week = min(current_week + 1, 12)
        conn.execute(
            "UPDATE blocks SET current_week = ? WHERE id = ?",
            (new_week, block_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def complete_block(block_id: int) -> dict:
    """Mark a block as completed by setting status='completed' and completed_at to now.

    Args:
        block_id: The block's primary key.

    Returns:
        The updated block as a dict.

    Raises:
        ValueError: if the block is not found.
        ValueError: if the block is not active (WR-02: status guard).
    """
    completed_at = datetime.now(timezone.utc).isoformat()
    conn = db.get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row is None:
            raise ValueError(f"block {block_id} not found")
        if row["status"] != "active":
            raise ValueError(f"block {block_id} is not active")
        conn.execute(
            """
            UPDATE blocks
            SET status = 'completed', completed_at = ?
            WHERE id = ?
            """,
            (completed_at, block_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def rewind_week(block_id: int) -> dict:
    """Decrement the block's current_week by 1, guarded against going below week 1.

    No data deletion — workouts already logged for the rewound week remain in
    the database as historical records. The 4-day completeness guard used by
    advance_week does NOT apply here; rewind is unconditional.

    All reads and the write run inside a single connection and BEGIN/COMMIT to
    eliminate the TOCTOU window present in the original split-connection design (CR-02).

    Args:
        block_id: The block's primary key.

    Returns:
        The updated block as a dict.

    Raises:
        ValueError: if the block is not found.
        ValueError: if current_week is already 1 (cannot rewind further).
    """
    conn = db.get_connection()
    try:
        conn.execute("BEGIN")
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row is None:
            raise ValueError(f"block {block_id} not found")
        current_week = row["current_week"]
        if current_week <= 1:
            raise ValueError("already at week 1 — cannot rewind further")
        new_week = current_week - 1
        conn.execute(
            "UPDATE blocks SET current_week = ? WHERE id = ?",
            (new_week, block_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def restart_block(block_id: int, tms: dict) -> dict:
    """Close the current block as 'abandoned' and open a new active block at week 1.

    Both the abandon UPDATE and the new-block INSERT run on a SINGLE connection
    inside ONE transaction — if the INSERT fails, the abandon UPDATE is rolled
    back so the old block stays 'active'. Do NOT call create_block() here (it
    opens its own connection, breaking atomicity).

    The new block uses the TMs from `tms` (all 8 fields required). Exercise
    columns are inherited from the abandoned block. parent_run_id is set to
    the abandoned block's id.

    Args:
        block_id: The block's primary key.
        tms: dict with keys tm_squat, tm_bench, tm_deadlift, tm_ohp,
             t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp.

    Returns:
        The newly created block as a dict.

    Raises:
        ValueError: if the block is not found.
    """
    abandoned_at = datetime.now(timezone.utc).isoformat()
    started_at = abandoned_at  # same timestamp for simplicity
    conn = db.get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row is None:
            raise ValueError(f"block {block_id} not found")

        old = row_to_dict(row)

        # Step 1: abandon the existing block
        conn.execute(
            """
            UPDATE blocks
            SET status='abandoned', completed_at=?
            WHERE id=?
            """,
            (abandoned_at, block_id),
        )

        # Step 2: insert the new block — caller-supplied TMs, exercises from old block
        cursor = conn.execute(
            """
            INSERT INTO blocks (
                started_at, completed_at, current_week, block_number,
                parent_run_id, status,
                tm_squat, tm_bench, tm_deadlift, tm_ohp,
                t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp,
                exercise_t1_squat, exercise_t1_bench, exercise_t1_deadlift, exercise_t1_ohp,
                exercise_t2a_rdl, exercise_t2a_bss, exercise_t2a_db_bench, exercise_t2a_db_ohp,
                exercise_t3a_squat, exercise_t3b_squat,
                exercise_t3a_bench, exercise_t3b_bench,
                exercise_t3a_deadlift, exercise_t3b_deadlift,
                exercise_t3a_ohp, exercise_t3b_ohp,
                exercise_t2b_squat, exercise_t2b_bench, exercise_t2b_deadlift, exercise_t2b_ohp,
                exercise_t3c_squat, exercise_t3c_bench, exercise_t3c_deadlift, exercise_t3c_ohp
            ) VALUES (?, NULL, 1, 1, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?,
                      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                      ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                started_at,
                old["id"],
                tms["tm_squat"],
                tms["tm_bench"],
                tms["tm_deadlift"],
                tms["tm_ohp"],
                tms["t2a_tm_rdl"],
                tms["t2a_tm_bss"],
                tms["t2a_tm_db_bench"],
                tms["t2a_tm_db_ohp"],
                old["exercise_t1_squat"],
                old["exercise_t1_bench"],
                old["exercise_t1_deadlift"],
                old["exercise_t1_ohp"],
                old["exercise_t2a_rdl"],
                old["exercise_t2a_bss"],
                old["exercise_t2a_db_bench"],
                old["exercise_t2a_db_ohp"],
                old["exercise_t3a_squat"],
                old["exercise_t3b_squat"],
                old["exercise_t3a_bench"],
                old["exercise_t3b_bench"],
                old["exercise_t3a_deadlift"],
                old["exercise_t3b_deadlift"],
                old["exercise_t3a_ohp"],
                old["exercise_t3b_ohp"],
                old.get("exercise_t2b_squat",    ""),
                old.get("exercise_t2b_bench",    ""),
                old.get("exercise_t2b_deadlift", ""),
                old.get("exercise_t2b_ohp",      ""),
                old.get("exercise_t3c_squat"),
                old.get("exercise_t3c_bench"),
                old.get("exercise_t3c_deadlift"),
                old.get("exercise_t3c_ohp"),
            ),
        )
        new_id = cursor.lastrowid

        # Step 3: single commit for both operations
        conn.commit()

        new_row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (new_id,)
        ).fetchone()
        return row_to_dict(new_row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def transition_to_block_2(block_id: int, t2a_tms: dict) -> dict:
    """Atomically transition a Block 1 run to Block 2.

    In a SINGLE database transaction:
    - Sets block_number = 2
    - Sets current_week = 7
    - Updates all four T2a TM fields

    Guards:
    - Returns None if the block does not exist (caller raises HTTP 404).
    - Raises ValueError("already block 2") if block_number != 1 (caller raises HTTP 409).

    This is the CONTEXT.md locked workflow for the Block 1→2 transition — single atomic
    call, response carries the updated block so the frontend can immediately build week 7
    prescription without a second round-trip (PROG-08/09).

    Args:
        block_id: The block's primary key.
        t2a_tms: dict with keys: t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp

    Returns:
        The updated block as a dict, or None if not found.

    Raises:
        ValueError: if block_number is already 2.
    """
    conn = db.get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row is None:
            return None

        if row["block_number"] != 1:
            raise ValueError("already block 2")

        conn.execute(
            """
            UPDATE blocks
            SET block_number = 2,
                current_week = 7,
                t2a_tm_rdl = ?,
                t2a_tm_bss = ?,
                t2a_tm_db_bench = ?,
                t2a_tm_db_ohp = ?
            WHERE id = ?
            """,
            (
                t2a_tms["t2a_tm_rdl"],
                t2a_tms["t2a_tm_bss"],
                t2a_tms["t2a_tm_db_bench"],
                t2a_tms["t2a_tm_db_ohp"],
                block_id,
            ),
        )
        conn.commit()
        updated = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(updated)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def update_t2a_tms(block_id: int, t2a_tms: dict) -> dict:
    """Update the four T2a TM fields on a block.

    This is the simple API-09 path for TM corrections/updates. The atomic
    Block 1->2 transition (which also updates block_number and current_week)
    is a separate endpoint handled in plan 04.

    Args:
        block_id: The block's primary key.
        t2a_tms: dict with keys: t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp

    Returns:
        The updated block as a dict.
    """
    conn = db.get_connection()
    try:
        conn.execute(
            """
            UPDATE blocks
            SET t2a_tm_rdl = ?,
                t2a_tm_bss = ?,
                t2a_tm_db_bench = ?,
                t2a_tm_db_ohp = ?
            WHERE id = ?
            """,
            (
                t2a_tms["t2a_tm_rdl"],
                t2a_tms["t2a_tm_bss"],
                t2a_tms["t2a_tm_db_bench"],
                t2a_tms["t2a_tm_db_ohp"],
                block_id,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def update_t1_tms(block_id: int, t1_tms: dict) -> dict:
    """Update the four T1 TM fields on a block.

    Args:
        block_id: The block's primary key.
        t1_tms: dict with keys: tm_squat, tm_bench, tm_deadlift, tm_ohp

    Returns:
        The updated block as a dict.
    """
    conn = db.get_connection()
    try:
        conn.execute(
            """
            UPDATE blocks
            SET tm_squat = ?,
                tm_bench = ?,
                tm_deadlift = ?,
                tm_ohp = ?
            WHERE id = ?
            """,
            (
                t1_tms["tm_squat"],
                t1_tms["tm_bench"],
                t1_tms["tm_deadlift"],
                t1_tms["tm_ohp"],
                block_id,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def update_exercises(block_id: int, exercises: dict) -> dict:
    """Update exercise selection columns on a block row (D-21).

    Partial update — only columns present in exercises dict are updated.
    Column names validated against db._EXERCISE_COLUMNS allowlist before
    building the SET clause — never interpolated from raw user input (A5, T-13-03).

    Args:
        block_id: The block's primary key.
        exercises: dict of {column_name: value} for exercise columns to update.
                   Keys not in the allowlist are silently ignored.

    Returns:
        The updated block as a dict.
    """
    if not exercises:
        return get_block(block_id)
    allowed_cols = {col for col, _ in db._EXERCISE_COLUMNS}
    updates = {k: v for k, v in exercises.items() if k in allowed_cols}
    if not updates:
        return get_block(block_id)
    set_clause = ", ".join(f"{col} = ?" for col in updates)
    params = list(updates.values()) + [block_id]
    conn = db.get_connection()
    try:
        conn.execute(
            f"UPDATE blocks SET {set_clause} WHERE id = ?",  # noqa: S608 — col names from allowlist, never from user input
            params,
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        return row_to_dict(row)
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
