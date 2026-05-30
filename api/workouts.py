"""
Workout persistence and rep-max data-access layer for JT2.0 Tracker.

All SQL uses '?' parameterized placeholders — never string interpolation
(T-1-06, RESEARCH.md Anti-Patterns). This mitigates SQL injection at the
API → SQLite trust boundary.

Exported functions:
  save_workout(payload: dict) -> dict
  update_rep_maxes(conn, workout_id, block_id, lift, t1_sets) -> list[dict]
  get_alltime_rm(conn, lift, reps) -> float | None
  get_block_rm(conn, block_id, lift, reps) -> float | None
  get_workout_sets(workout_id: int) -> dict
  update_set(set_type: str, set_id: int, weight: float, reps_actual: int) -> dict
  delete_set(set_type: str, set_id: int) -> dict
  delete_workout(workout_id: int) -> dict
  _recalculate_rep_maxes(conn, block_id: int, lift: str, reps: int) -> None
"""

from datetime import datetime, timezone

import db

# Rep ranges eligible for rep-max tracking (requirements.md lines 213-221)
_RM_REPS = {1, 2, 3, 4, 5, 6, 8, 10}

# Allowlist mapping set_type string to the actual table name (T-07-04: SQL injection guard)
# Dynamic table names MUST ONLY come from this dict — never from raw user input.
VALID_SET_TYPES = {'t1': 't1_sets', 't2a': 't2a_sets', 't3': 't3_sets'}


def get_alltime_rm(conn, lift: str, reps: int) -> float | None:
    """Return the heaviest all-time rep-max weight for a given lift and rep count.

    Queries rep_maxes WHERE is_alltime=1 for the given lift/reps.
    Returns None if no all-time record exists yet.

    Used by the prescription endpoint (API-15) to enrich T1 with PR context.

    Args:
        conn: An open sqlite3 connection (caller-owned, not closed here).
        lift: Lift name (squat, bench, deadlift, ohp).
        reps: Rep count to look up.

    Returns:
        The heaviest weight as a float, or None.
    """
    row = conn.execute(
        """
        SELECT weight FROM rep_maxes
        WHERE lift = ? AND reps = ? AND is_alltime = 1
        ORDER BY weight DESC
        LIMIT 1
        """,
        (lift, reps),
    ).fetchone()
    return float(row["weight"]) if row is not None else None


def get_block_rm(conn, block_id: int, lift: str, reps: int) -> float | None:
    """Return the heaviest block-level rep-max weight for a given block/lift/reps.

    Used by the prescription endpoint to surface the Block 1 RM when building
    a Block 2 prescription (so the frontend can show "target to beat").

    Args:
        conn: An open sqlite3 connection (caller-owned, not closed here).
        block_id: The block's primary key.
        lift: Lift name (squat, bench, deadlift, ohp).
        reps: Rep count to look up.

    Returns:
        The heaviest weight as a float, or None.
    """
    row = conn.execute(
        """
        SELECT weight FROM rep_maxes
        WHERE block_id = ? AND lift = ? AND reps = ?
        ORDER BY weight DESC
        LIMIT 1
        """,
        (block_id, lift, reps),
    ).fetchone()
    return float(row["weight"]) if row is not None else None


def update_rep_maxes(
    conn,
    workout_id: int,
    block_id: int,
    lift: str,
    t1_sets: list[dict],
) -> list[dict]:
    """Evaluate T1 sets for new block-level and all-time rep maxes.

    Only processes sets of type 'rm_attempt' with reps in the tracked set
    {1, 2, 3, 4, 5, 6, 8, 10} (requirements.md lines 213-221).

    For each qualifying set:
    - Inserts a rep_maxes row (block PR by definition — any new set beats nothing
      only if an equal weight already exists; we insert regardless and let the
      caller surface it). Actually: only insert if it beats the current block record
      OR no block record exists for that reps count.
    - Sets is_alltime=1 if the weight beats the all-time record across all blocks.
      Clears is_alltime on the previous all-time holder.

    No RM-value validation — trusts user input (CONTEXT.md Decision 2, T-1-09).

    Args:
        conn: An open sqlite3 connection (caller-owned; the caller's transaction
              is in progress — this function uses conn.execute() but does NOT commit).
        workout_id: The newly inserted/updated workout's primary key.
        block_id: The block the workout belongs to.
        lift: Lift name (squat, bench, deadlift, ohp).
        t1_sets: List of T1 set dicts from the workout payload.

    Returns:
        List of new-PR dicts: [{lift, reps, weight, is_alltime, date}, ...]
    """
    new_prs: list[dict] = []
    logged_at = datetime.now(timezone.utc).isoformat()

    for s in t1_sets:
        set_type = s.get("set_type", "")
        reps_actual = s.get("reps_actual")
        weight = s.get("weight")

        if set_type != "rm_attempt":
            continue
        if reps_actual not in _RM_REPS:
            continue
        if weight is None:
            continue

        # Check current block record for this lift/reps
        existing_block_best = conn.execute(
            """
            SELECT weight FROM rep_maxes
            WHERE block_id = ? AND lift = ? AND reps = ?
            ORDER BY weight DESC
            LIMIT 1
            """,
            (block_id, lift, reps_actual),
        ).fetchone()

        # Only record if this is a strict new block PR (skip ties to avoid duplicate rows)
        existing_best_weight = float(existing_block_best["weight"]) if existing_block_best else None
        if existing_best_weight is not None and weight <= existing_best_weight:
            # Not a block PR — skip
            continue

        # Determine if this is an all-time PR
        current_alltime = conn.execute(
            """
            SELECT id, weight FROM rep_maxes
            WHERE lift = ? AND reps = ? AND is_alltime = 1
            ORDER BY weight DESC
            LIMIT 1
            """,
            (lift, reps_actual),
        ).fetchone()

        is_alltime = 0
        if current_alltime is None:
            # First ever record for this lift/reps
            is_alltime = 1
        elif weight > float(current_alltime["weight"]):
            # New all-time record — clear the old one
            conn.execute(
                "UPDATE rep_maxes SET is_alltime = 0 WHERE id = ?",
                (current_alltime["id"],),
            )
            is_alltime = 1

        # Insert the new rep_max row
        conn.execute(
            """
            INSERT INTO rep_maxes (block_id, lift, reps, weight, logged_at, workout_id, is_alltime)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (block_id, lift, reps_actual, weight, logged_at, workout_id, is_alltime),
        )

        new_prs.append({
            "lift": lift,
            "reps": reps_actual,
            "weight": weight,
            "is_alltime": bool(is_alltime),
            "date": logged_at,
        })

    return new_prs


def save_workout(payload: dict) -> dict:
    """Persist a full workout (workout row + all child set rows) in a single transaction.

    Implements the duplicate-day overwrite behavior from CONTEXT.md Decision 1:
    - If payload contains 'workout_id': DELETE existing child sets, UPDATE the workout
      row, reuse the id.
    - If no 'workout_id': INSERT a new workout row with logged_at = now UTC ISO 8601.

    Then calls update_rep_maxes() to insert rep_max rows for any block/all-time PRs
    found in t1_sets. Commits once at the end; rolls back on any error.

    No RM-value validation — trusts user input (CONTEXT.md Decision 2, T-1-09).
    All SQL uses '?' parameterized placeholders (T-1-06).

    Args:
        payload: dict with keys:
            block_id (int): The block this workout belongs to.
            week (int): Program week number.
            day (int): Training day number.
            lift (str): Primary lift name (squat, bench, deadlift, ohp).
            notes (str | None): Optional workout notes.
            workout_id (int | None): If present, overwrite this existing workout.
            t1_sets (list[dict]): T1 set rows (set_type, set_number, weight,
                reps_target, reps_actual, is_amrap, drop_set_basis).
            t2a_sets (list[dict]): T2a set rows (exercise, tm_used, pct_used,
                weight, reps_target, reps_actual, completed).
            t3_sets (list[dict]): T3 set rows (exercise, set_type, set_number,
                weight, reps_actual, quality).

    Returns:
        dict: {"workout_id": int, "new_alltime_prs": list[dict], "new_block_prs": list[dict]}
    """
    block_id = payload["block_id"]
    week = payload["week"]
    day = payload["day"]
    lift = payload["lift"]
    notes = payload.get("notes")
    duration_seconds = payload.get("duration_seconds")
    session_rpe = payload.get("session_rpe")
    workout_id = payload.get("workout_id")
    t1_sets = payload.get("t1_sets", [])
    t2a_sets = payload.get("t2a_sets", [])
    t3_sets = payload.get("t3_sets", [])

    conn = db.get_connection()
    try:
        if workout_id is not None:
            # Overwrite: delete existing child rows, update the workout row
            conn.execute("DELETE FROM t1_sets WHERE workout_id = ?", (workout_id,))
            conn.execute("DELETE FROM t2a_sets WHERE workout_id = ?", (workout_id,))
            conn.execute("DELETE FROM t3_sets WHERE workout_id = ?", (workout_id,))
            # Also clear existing rep_maxes for this workout to avoid duplicates
            conn.execute("DELETE FROM rep_maxes WHERE workout_id = ?", (workout_id,))
            conn.execute(
                """
                UPDATE workouts
                SET block_id = ?, week = ?, day = ?, lift = ?, notes = ?,
                    duration_seconds = ?, session_rpe = ?, logged_at = ?
                WHERE id = ?
                """,
                (
                    block_id, week, day, lift, notes,
                    duration_seconds, session_rpe,
                    datetime.now(timezone.utc).isoformat(),
                    workout_id,
                ),
            )
        else:
            # New workout
            logged_at = datetime.now(timezone.utc).isoformat()
            cursor = conn.execute(
                """
                INSERT INTO workouts (block_id, logged_at, week, day, lift, notes, duration_seconds, session_rpe)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (block_id, logged_at, week, day, lift, notes, duration_seconds, session_rpe),
            )
            workout_id = cursor.lastrowid

        # Insert T1 sets
        for s in t1_sets:
            conn.execute(
                """
                INSERT INTO t1_sets
                    (workout_id, set_type, set_number, weight,
                     reps_target, reps_actual, is_amrap, drop_set_basis)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    workout_id,
                    s.get("set_type"),
                    s.get("set_number"),
                    s.get("weight"),
                    s.get("reps_target"),
                    s.get("reps_actual"),
                    s.get("is_amrap", 0),
                    s.get("drop_set_basis"),
                ),
            )

        # Insert T2a sets
        for s in t2a_sets:
            conn.execute(
                """
                INSERT INTO t2a_sets
                    (workout_id, exercise, tm_used, pct_used, weight,
                     reps_target, reps_actual, completed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    workout_id,
                    s.get("exercise"),
                    s.get("tm_used"),
                    s.get("pct_used"),
                    s.get("weight"),
                    s.get("reps_target"),
                    s.get("reps_actual"),
                    s.get("completed", 0),
                ),
            )

        # Insert T3 sets
        for s in t3_sets:
            conn.execute(
                """
                INSERT INTO t3_sets
                    (workout_id, exercise, set_type, set_number,
                     weight, reps_actual, quality)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    workout_id,
                    s.get("exercise"),
                    s.get("set_type"),
                    s.get("set_number"),
                    s.get("weight"),
                    s.get("reps_actual"),
                    s.get("quality"),
                ),
            )

        # Update rep maxes (within the same transaction)
        new_prs = update_rep_maxes(conn, workout_id, block_id, lift, t1_sets)

        conn.commit()
        new_alltime_prs = [p for p in new_prs if p["is_alltime"]]
        new_block_prs = [p for p in new_prs if not p["is_alltime"]]
        return {
            "workout_id": workout_id,
            "new_alltime_prs": new_alltime_prs,
            "new_block_prs": new_block_prs,
        }

    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Phase 7: Set / workout history management (D-06, D-11, D-12, D-13)
# ---------------------------------------------------------------------------


def get_workout_sets(workout_id: int) -> dict:
    """Return all three set tiers for a single workout, plus workout metadata.

    Used by the Workout Detail view (Plan 03) to display the title and inline
    set list. Includes week, day, lift, logged_at from the workouts row.

    Args:
        workout_id: Primary key of the workout row.

    Returns:
        dict with keys workout_id, week, day, lift, logged_at,
        t1_sets (list[dict]), t2a_sets (list[dict]), t3_sets (list[dict]).

    Raises:
        ValueError: if the workout_id does not exist ("workout not found").
    """
    conn = db.get_connection()
    try:
        workout = conn.execute(
            "SELECT * FROM workouts WHERE id = ?", (workout_id,)
        ).fetchone()
        if workout is None:
            raise ValueError(f"workout {workout_id} not found")

        t1_rows = conn.execute(
            "SELECT * FROM t1_sets WHERE workout_id = ? ORDER BY set_number",
            (workout_id,),
        ).fetchall()
        t2a_rows = conn.execute(
            "SELECT * FROM t2a_sets WHERE workout_id = ? ORDER BY id",
            (workout_id,),
        ).fetchall()
        t3_rows = conn.execute(
            "SELECT * FROM t3_sets WHERE workout_id = ? ORDER BY set_number",
            (workout_id,),
        ).fetchall()

        return {
            "workout_id": workout_id,
            "week": workout["week"],
            "day": workout["day"],
            "lift": workout["lift"],
            "logged_at": workout["logged_at"],
            "notes": workout["notes"],
            "session_rpe": workout["session_rpe"],
            "t1_sets": [dict(r) for r in t1_rows],
            "t2a_sets": [dict(r) for r in t2a_rows],
            "t3_sets": [dict(r) for r in t3_rows],
        }
    finally:
        conn.close()


def _refresh_alltime(conn, lift: str, reps: int) -> None:
    """Re-derive is_alltime across all remaining rep_maxes rows for a lift/reps pair.

    Called when the current all-time record for a lift/reps is removed (because the
    deleted/edited set was the only all-time holder). Scans all remaining rep_maxes
    rows for that lift+reps, finds the global max, and sets its is_alltime=1 while
    clearing all others.

    Accepts caller's open connection — never commits or closes.
    """
    # Clear all is_alltime flags for this lift/reps first
    conn.execute(
        "UPDATE rep_maxes SET is_alltime = 0 WHERE lift = ? AND reps = ?",
        (lift, reps),
    )
    # Find the new global max across all blocks
    best = conn.execute(
        """
        SELECT id, weight FROM rep_maxes
        WHERE lift = ? AND reps = ?
        ORDER BY weight DESC, logged_at DESC
        LIMIT 1
        """,
        (lift, reps),
    ).fetchone()
    if best and best["id"] is not None:
        conn.execute(
            "UPDATE rep_maxes SET is_alltime = 1 WHERE id = ?",
            (best["id"],),
        )


def _recalculate_rep_maxes(conn, block_id: int, lift: str, reps: int) -> None:
    """Full rescan: rebuild rep_maxes for a specific block/lift/reps combination.

    After any mutation to t1_sets (edit weight or delete), this function:
    1. Deletes the rep_maxes row for this block+lift+reps (if any).
    2. Re-queries all surviving t1_sets of type 'rm_attempt' for this block+lift+reps.
    3. If no surviving set exists, calls _refresh_alltime() to re-derive is_alltime
       across remaining blocks and returns.
    4. Otherwise re-inserts one rep_maxes row with the new max weight, computing
       is_alltime correctly against the current global best.

    Accepts caller's open connection — never commits or closes (T-07-06: atomicity).

    Args:
        conn: An open sqlite3 connection (caller-owned).
        block_id: The block's primary key.
        lift: Lift name (squat, bench, deadlift, ohp).
        reps: The rep target to recalculate (the reps_actual dimension).
    """
    # Step 1: Delete this block's rep_maxes row for this lift/reps
    conn.execute(
        "DELETE FROM rep_maxes WHERE block_id = ? AND lift = ? AND reps = ?",
        (block_id, lift, reps),
    )

    # Step 2: Find max weight across all surviving t1_sets for this block+lift+reps
    row = conn.execute(
        """
        SELECT ts.weight, ts.workout_id
        FROM t1_sets ts
        JOIN workouts w ON w.id = ts.workout_id
        WHERE w.block_id = ? AND w.lift = ? AND ts.reps_actual = ?
          AND ts.set_type = 'rm_attempt'
        ORDER BY ts.weight DESC
        LIMIT 1
        """,
        (block_id, lift, reps),
    ).fetchone()

    if row is None:
        # No remaining records for this block+lift+reps — refresh alltime across other blocks
        _refresh_alltime(conn, lift, reps)
        return

    new_best = float(row["weight"])
    workout_id = row["workout_id"]
    logged_at = datetime.now(timezone.utc).isoformat()

    # Step 3: Determine is_alltime against the current global best
    current_alltime = conn.execute(
        """
        SELECT id, weight FROM rep_maxes
        WHERE lift = ? AND reps = ? AND is_alltime = 1
        ORDER BY weight DESC
        LIMIT 1
        """,
        (lift, reps),
    ).fetchone()

    is_alltime = 0
    if current_alltime is None:
        # No other block has a record for this lift/reps — this is the new all-time
        is_alltime = 1
    elif new_best >= float(current_alltime["weight"]):
        # New best ties or beats the current all-time — demote the old holder
        conn.execute(
            "UPDATE rep_maxes SET is_alltime = 0 WHERE id = ?",
            (current_alltime["id"],),
        )
        is_alltime = 1

    # Step 4: Re-insert one rep_maxes row for this block+lift+reps
    conn.execute(
        """
        INSERT INTO rep_maxes (block_id, lift, reps, weight, logged_at, workout_id, is_alltime)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (block_id, lift, reps, new_best, logged_at, workout_id, is_alltime),
    )


def update_set(set_type: str, set_id: int, weight: float, reps_actual: int) -> dict:
    """Update the weight and reps_actual for an individual set row.

    If set_type is 't1', triggers a full PR recalculation (_recalculate_rep_maxes)
    for the affected lift and rep target within the same transaction.

    Args:
        set_type: One of 't1', 't2a', 't3' — validated against VALID_SET_TYPES.
        set_id: Primary key of the set row.
        weight: New weight value (must be > 0).
        reps_actual: New reps_actual value (must be > 0).

    Returns:
        dict: The updated set row.

    Raises:
        ValueError: "invalid set type" if set_type not in VALID_SET_TYPES.
        ValueError: "set not found" if the set row does not exist.
    """
    if set_type not in VALID_SET_TYPES:
        raise ValueError("invalid set type")
    table = VALID_SET_TYPES[set_type]

    conn = db.get_connection()
    try:
        # Load the existing set row
        set_row = conn.execute(
            f"SELECT * FROM {table} WHERE id = ?",  # noqa: S608 — table from allowlist
            (set_id,),
        ).fetchone()
        if set_row is None:
            raise ValueError(f"set {set_id} not found")

        # Load parent workout row for lift and block_id (needed for PR recalculation)
        workout = conn.execute(
            "SELECT * FROM workouts WHERE id = ?", (set_row["workout_id"],)
        ).fetchone()

        # Capture old reps_actual BEFORE the UPDATE so the old bucket can be
        # recalculated if the value changes (WR-01: stale rep_maxes row fix).
        old_reps_actual = set_row["reps_actual"] if set_type == 't1' else None

        # Update weight and reps_actual
        conn.execute(
            f"UPDATE {table} SET weight = ?, reps_actual = ? WHERE id = ?",  # noqa: S608
            (weight, reps_actual, set_id),
        )

        # PR recalculation only applies to T1 sets (D-11, D-12).
        # Recalculate both the new and old rep buckets when reps_actual changes
        # to prevent stale rep_maxes rows from persisting after the edit (WR-01).
        if set_type == 't1':
            _recalculate_rep_maxes(conn, workout["block_id"], workout["lift"], reps_actual)
            if old_reps_actual is not None and old_reps_actual != reps_actual:
                _recalculate_rep_maxes(conn, workout["block_id"], workout["lift"], old_reps_actual)

        conn.commit()

        # Fetch and return the updated row
        updated = conn.execute(
            f"SELECT * FROM {table} WHERE id = ?",  # noqa: S608
            (set_id,),
        ).fetchone()
        return dict(updated)

    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def delete_set(set_type: str, set_id: int) -> dict:
    """Delete an individual set row.

    CRITICAL: reads reps_actual from the set row BEFORE deleting, since the value
    is needed to know which rep-target's rep_maxes to recalculate after deletion
    (RESEARCH.md Pitfall 6 — cannot read after delete).

    If set_type is 't1', triggers a full PR recalculation (_recalculate_rep_maxes)
    for the affected lift and rep target within the same transaction.

    Args:
        set_type: One of 't1', 't2a', 't3' — validated against VALID_SET_TYPES.
        set_id: Primary key of the set row.

    Returns:
        dict: {"deleted": True, "id": set_id}

    Raises:
        ValueError: "invalid set type" if set_type not in VALID_SET_TYPES.
        ValueError: "set not found" if the set row does not exist.
    """
    if set_type not in VALID_SET_TYPES:
        raise ValueError("invalid set type")
    table = VALID_SET_TYPES[set_type]

    conn = db.get_connection()
    try:
        # MUST read the set row BEFORE deleting — reps_actual is gone after DELETE
        set_row = conn.execute(
            f"SELECT * FROM {table} WHERE id = ?",  # noqa: S608 — table from allowlist
            (set_id,),
        ).fetchone()
        if set_row is None:
            raise ValueError(f"set {set_id} not found")

        reps_actual = set_row["reps_actual"]
        workout_id = set_row["workout_id"]

        # Load parent workout row for lift and block_id (needed for PR recalculation)
        workout = conn.execute(
            "SELECT * FROM workouts WHERE id = ?", (workout_id,)
        ).fetchone()

        # Delete the set row
        conn.execute(
            f"DELETE FROM {table} WHERE id = ?",  # noqa: S608
            (set_id,),
        )

        # PR recalculation only applies to T1 sets (D-11, D-12, D-13)
        if set_type == 't1':
            _recalculate_rep_maxes(conn, workout["block_id"], workout["lift"], reps_actual)

        conn.commit()
        return {"deleted": True, "id": set_id}

    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def delete_workout(workout_id: int) -> dict:
    """Delete a workout and all its child set rows, recalculating rep_maxes.

    Collects the distinct reps_actual values from t1_sets BEFORE deletion (since
    those values are needed to determine which rep-target PRs to recalculate).
    Then deletes all child set rows and the workout row in a single transaction,
    recalculating rep_maxes for each affected reps value.

    Args:
        workout_id: Primary key of the workout row.

    Returns:
        dict: {"deleted": True, "id": workout_id}

    Raises:
        ValueError: "workout not found" if the workout row does not exist.
    """
    conn = db.get_connection()
    try:
        # Load the workout row for lift and block_id
        workout = conn.execute(
            "SELECT * FROM workouts WHERE id = ?", (workout_id,)
        ).fetchone()
        if workout is None:
            raise ValueError(f"workout {workout_id} not found")

        block_id = workout["block_id"]
        lift = workout["lift"]

        # Collect distinct reps_actual from t1_sets BEFORE deletion
        reps_rows = conn.execute(
            "SELECT DISTINCT reps_actual FROM t1_sets WHERE workout_id = ?",
            (workout_id,),
        ).fetchall()
        reps_targets = [row["reps_actual"] for row in reps_rows]

        # Delete all child set rows first (so _recalculate_rep_maxes finds no surviving
        # t1_sets from this workout and correctly re-derives from other workouts)
        conn.execute("DELETE FROM t1_sets WHERE workout_id = ?", (workout_id,))
        conn.execute("DELETE FROM t2a_sets WHERE workout_id = ?", (workout_id,))
        conn.execute("DELETE FROM t3_sets WHERE workout_id = ?", (workout_id,))

        # Recalculate rep_maxes for each affected reps target BEFORE deleting the workout
        # row. _recalculate_rep_maxes deletes the rep_maxes rows that reference this
        # workout_id (via block_id+lift+reps) and re-inserts them with the new max
        # workout_id. This clears the FK constraint before we delete the workouts row.
        for reps in reps_targets:
            _recalculate_rep_maxes(conn, block_id, lift, reps)

        # Also delete any rep_maxes rows that still reference this workout_id
        # (e.g., from t2a or t3 sets if any were logged — safety guard for FK integrity)
        conn.execute("DELETE FROM rep_maxes WHERE workout_id = ?", (workout_id,))

        # Delete the workout row itself (all FK references now cleared)
        conn.execute("DELETE FROM workouts WHERE id = ?", (workout_id,))

        conn.commit()
        return {"deleted": True, "id": workout_id}

    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
