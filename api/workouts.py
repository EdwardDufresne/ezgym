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
"""

from datetime import datetime, timezone

import db

# Rep ranges eligible for rep-max tracking (requirements.md lines 213-221)
_RM_REPS = {1, 2, 3, 4, 5, 6, 8, 10}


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

        # Only record if this is a block PR (beats or ties the block record)
        existing_best_weight = float(existing_block_best["weight"]) if existing_block_best else None
        if existing_best_weight is not None and weight < existing_best_weight:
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
                    logged_at = ?
                WHERE id = ?
                """,
                (
                    block_id, week, day, lift, notes,
                    datetime.now(timezone.utc).isoformat(),
                    workout_id,
                ),
            )
        else:
            # New workout
            logged_at = datetime.now(timezone.utc).isoformat()
            cursor = conn.execute(
                """
                INSERT INTO workouts (block_id, logged_at, week, day, lift, notes)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (block_id, logged_at, week, day, lift, notes),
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
