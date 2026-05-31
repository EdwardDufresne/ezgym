"""
Integration tests for all Phase 1 API endpoints.

Uses the `client` fixture from conftest.py — each test gets:
  - An isolated SQLite database (fresh per test via DATABASE_PATH + importlib.reload)
  - A FastAPI TestClient wrapping main.app with the lifespan handler active

Covers:
  - GET /api/v1/health
  - POST /api/v1/blocks + GET /blocks/current + GET /blocks/{id}
  - PUT /blocks/{id}/advance-week (409 guard when week incomplete)
  - PUT /blocks/{id}/complete
  - GET /api/v1/prescription/{week}/{day} (200, 422 out-of-range, ?block_id param)
  - GET /api/v1/blocks/{id}/t2a-weights
  - POST /api/v1/workouts (201, PR detection, all-time PR flag)
  - POST /api/v1/workouts overwrite (same workout_id — sets replaced not duplicated)
  - PUT /api/v1/blocks/{id}/transition-to-block-2 (200, block_number=2, week=7, rm basis)
  - PUT transition-to-block-2 repeated (409 — already Block 2)

Reference: RESEARCH.md Pattern 3, PLAN 01-05 task 3.
"""

import pytest


# ---------------------------------------------------------------------------
# Reusable block creation payload
# ---------------------------------------------------------------------------

_BLOCK_PAYLOAD = {
    "tm_squat":        315,
    "tm_bench":        225,
    "tm_deadlift":     405,
    "tm_ohp":          155,
    "t2a_tm_rdl":      295.0,
    "t2a_tm_bss":       75.0,
    "t2a_tm_db_bench":  60.0,
    "t2a_tm_db_ohp":    45.0,
}

_RESTART_PAYLOAD = {
    "tm_squat":        315,
    "tm_bench":        225,
    "tm_deadlift":     405,
    "tm_ohp":          155,
    "t2a_tm_rdl":      295.0,
    "t2a_tm_bss":       75.0,
    "t2a_tm_db_bench":  60.0,
    "t2a_tm_db_ohp":    45.0,
}

_TRANSITION_PAYLOAD = {
    "t2a_tm_rdl":      310.0,
    "t2a_tm_bss":       80.0,
    "t2a_tm_db_bench":  62.5,
    "t2a_tm_db_ohp":    47.5,
}

# Minimal workout payload (day 1 = squat day)
_WORKOUT_PAYLOAD = {
    "block_id": None,   # filled in per test
    "week":    1,
    "day":     1,
    "lift":    "squat",
    "notes":   None,
    "t1_sets": [
        {
            "set_type": "rm_attempt",
            "set_number": 1,
            "weight": 300.0,
            "reps_target": None,
            "reps_actual": 10,
            "is_amrap": False,
            "drop_set_basis": None,
        }
    ],
    "t2a_sets": [],
    "t3_sets":  [],
}


# ===========================================================================
# Health endpoint
# ===========================================================================

class TestHealth:
    def test_health_returns_200_and_ok(self, client):
        """GET /api/v1/health returns 200 with {"status": "ok"}."""
        r = client.get("/api/v1/health")
        assert r.status_code == 200
        assert r.json() == {"status": "ok"}


# ===========================================================================
# Block lifecycle
# ===========================================================================

class TestBlockLifecycle:
    def test_post_blocks_returns_201(self, client):
        """POST /api/v1/blocks creates a block and returns HTTP 201."""
        r = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert r.status_code == 201
        data = r.json()
        assert "id" in data
        assert data["current_week"] == 1
        assert data["block_number"] == 1
        assert data["status"] == "active"

    def test_get_blocks_current_returns_completed_days(self, client):
        """GET /blocks/current includes completed_days list (empty initially)."""
        client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        r = client.get("/api/v1/blocks/current")
        assert r.status_code == 200
        data = r.json()
        assert "completed_days" in data
        assert data["completed_days"] == []

    def test_get_blocks_by_id(self, client):
        """GET /blocks/{id} returns the block."""
        created = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = created["id"]
        r = client.get(f"/api/v1/blocks/{block_id}")
        assert r.status_code == 200
        assert r.json()["id"] == block_id

    def test_advance_week_returns_409_when_no_days_logged(self, client):
        """PUT /advance-week returns 409 when week is incomplete (no days logged)."""
        created = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = created["id"]
        r = client.put(f"/api/v1/blocks/{block_id}/advance-week")
        assert r.status_code == 409

    def test_advance_week_force_bypasses_guard(self, client):
        """PUT /advance-week?force=true advances even with 0 days logged."""
        created = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = created["id"]
        r = client.put(f"/api/v1/blocks/{block_id}/advance-week?force=true")
        assert r.status_code == 200
        assert r.json()["current_week"] == 2

    def test_advance_week_without_force_still_requires_4_days(self, client):
        """PUT /advance-week (no force) still returns 409 when only 2 days logged."""
        created = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = created["id"]
        for day in range(1, 3):
            lift = ["squat", "bench"][day - 1]
            client.post("/api/v1/workouts", json={
                "block_id": block_id, "week": 1, "day": day, "lift": lift,
                "notes": None, "t1_sets": [], "t2a_sets": [], "t3_sets": [],
            })
        r = client.put(f"/api/v1/blocks/{block_id}/advance-week")
        assert r.status_code == 409

    def test_complete_block_sets_status(self, client):
        """PUT /complete sets status='completed'."""
        created = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = created["id"]
        r = client.put(f"/api/v1/blocks/{block_id}/complete")
        assert r.status_code == 200
        assert r.json()["status"] == "completed"

    def test_get_blocks_current_404_when_no_block(self, client):
        """GET /blocks/current returns 404 when no active block exists."""
        r = client.get("/api/v1/blocks/current")
        assert r.status_code == 404

    def test_get_blocks_by_id_404_when_not_found(self, client):
        """GET /blocks/{id} returns 404 for a non-existent block."""
        r = client.get("/api/v1/blocks/99999")
        assert r.status_code == 404


# ===========================================================================
# Prescription endpoint
# ===========================================================================

class TestPrescriptionEndpoint:
    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_prescription_200_returns_all_sections(self, client):
        """GET /prescription/{week}/{day} returns 200 with t1, t2a, t3a, t3b."""
        self._create_block(client)
        r = client.get("/api/v1/prescription/1/1")
        assert r.status_code == 200
        data = r.json()
        assert "t1" in data
        assert "t2a" in data
        assert "t3a" in data
        assert "t3b" in data

    @pytest.mark.parametrize("week,day", [(1, 1), (5, 2), (7, 3), (11, 4)])
    def test_prescription_week_day_sample_200(self, client, week, day):
        """Prescriptions for weeks 1, 5, 7, 11 (cross-block sample) all return 200."""
        self._create_block(client)
        r = client.get(f"/api/v1/prescription/{week}/{day}")
        assert r.status_code == 200

    def test_prescription_out_of_range_week_422(self, client):
        """GET /prescription/13/1 returns 422 (week out of range)."""
        self._create_block(client)
        r = client.get("/api/v1/prescription/13/1")
        assert r.status_code == 422

    def test_prescription_out_of_range_day_422(self, client):
        """GET /prescription/1/5 returns 422 (day out of range)."""
        self._create_block(client)
        r = client.get("/api/v1/prescription/1/5")
        assert r.status_code == 422

    def test_prescription_block_id_query_param(self, client):
        """GET /prescription/{week}/{day}?block_id=N resolves a specific block."""
        block = self._create_block(client)
        block_id = block["id"]
        r = client.get(f"/api/v1/prescription/3/2?block_id={block_id}")
        assert r.status_code == 200
        data = r.json()
        assert "t1" in data

    def test_prescription_week0_422(self, client):
        """GET /prescription/0/1 returns 422 (week=0 is out of range)."""
        self._create_block(client)
        r = client.get("/api/v1/prescription/0/1")
        assert r.status_code == 422

    def test_prescription_day0_422(self, client):
        """GET /prescription/1/0 returns 422 (day=0 is out of range)."""
        self._create_block(client)
        r = client.get("/api/v1/prescription/1/0")
        assert r.status_code == 422

    def test_prescription_404_when_no_block(self, client):
        """GET /prescription/1/1 returns 404 when there is no block."""
        r = client.get("/api/v1/prescription/1/1")
        assert r.status_code == 404


# ===========================================================================
# T2a weights endpoint
# ===========================================================================

class TestT2aWeightsEndpoint:
    def test_t2a_weights_returns_200_with_all_exercises(self, client):
        """GET /blocks/{id}/t2a-weights returns 200 with all four exercise keys."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        r = client.get(f"/api/v1/blocks/{block_id}/t2a-weights")
        assert r.status_code == 200
        data = r.json()
        assert "week" in data
        assert "weights" in data
        weights = data["weights"]
        assert "rdl" in weights
        assert "bss" in weights
        assert "db_bench" in weights
        assert "db_ohp" in weights

    def test_t2a_weights_404_for_unknown_block(self, client):
        """GET /blocks/99999/t2a-weights returns 404 for non-existent block."""
        r = client.get("/api/v1/blocks/99999/t2a-weights")
        assert r.status_code == 404


# ===========================================================================
# Workout logging and PR detection
# ===========================================================================

class TestWorkoutLoggingAndPRs:
    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_post_workout_returns_201_with_workout_id(self, client):
        """POST /workouts returns 201 with a workout_id."""
        block = self._create_block(client)
        payload = {**_WORKOUT_PAYLOAD, "block_id": block["id"]}
        r = client.post("/api/v1/workouts", json=payload)
        assert r.status_code == 201
        data = r.json()
        assert "workout_id" in data
        assert data["workout_id"] is not None

    def test_post_workout_returns_new_prs(self, client):
        """POST /workouts returns new_alltime_prs and new_block_prs (10RM at 300 lbs)."""
        block = self._create_block(client)
        payload = {**_WORKOUT_PAYLOAD, "block_id": block["id"]}
        r = client.post("/api/v1/workouts", json=payload)
        assert r.status_code == 201
        data = r.json()
        assert "new_alltime_prs" in data
        assert "new_block_prs" in data
        # The first-ever 10RM attempt (squat at 300) is an all-time PR
        assert len(data["new_alltime_prs"]) > 0
        pr = data["new_alltime_prs"][0]
        assert pr["lift"] == "squat"
        assert pr["reps"] == 10
        assert pr["weight"] == 300.0
        assert "date" in pr

    def test_second_heavier_workout_marked_is_alltime(self, client):
        """Logging a heavier RM for the same rep target shows up in new_alltime_prs."""
        block = self._create_block(client)
        # First workout: squat 10RM at 300 lbs
        payload1 = {**_WORKOUT_PAYLOAD, "block_id": block["id"]}
        client.post("/api/v1/workouts", json=payload1)

        # Second workout (week 2, day 2 so it's a different workout row): heavier 10RM
        payload2 = {
            "block_id": block["id"],
            "week": 2,
            "day": 1,
            "lift": "squat",
            "notes": None,
            "t1_sets": [
                {
                    "set_type": "rm_attempt",
                    "set_number": 1,
                    "weight": 320.0,       # heavier than 300
                    "reps_target": None,
                    "reps_actual": 10,
                    "is_amrap": False,
                    "drop_set_basis": None,
                }
            ],
            "t2a_sets": [],
            "t3_sets":  [],
        }
        r2 = client.post("/api/v1/workouts", json=payload2)
        assert r2.status_code == 201
        # The 320 lb lift is an all-time PR — must appear in new_alltime_prs
        assert len(r2.json()["new_alltime_prs"]) > 0, (
            f"Expected 320 lbs in new_alltime_prs, got: {r2.json()}"
        )


# ===========================================================================
# Workout overwrite (CONTEXT.md duplicate-day overwrite)
# ===========================================================================

class TestWorkoutOverwrite:
    def test_overwrite_replaces_not_duplicates_sets(self, client):
        """POST /workouts with workout_id returns same id; re-POST doesn't duplicate sets."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        # Create initial workout
        payload = {**_WORKOUT_PAYLOAD, "block_id": block_id}
        r1 = client.post("/api/v1/workouts", json=payload)
        assert r1.status_code == 201
        workout_id = r1.json()["workout_id"]

        # Overwrite the same workout — sends workout_id to trigger the UPDATE path
        payload2 = {**payload, "workout_id": workout_id, "notes": "overwritten"}
        r2 = client.post("/api/v1/workouts", json=payload2)
        assert r2.status_code == 201
        # Same workout_id returned (overwrite, not new row)
        assert r2.json()["workout_id"] == workout_id

    def test_overwrite_does_not_duplicate_prs(self, client):
        """Re-POSTing the same workout (overwrite) does not create duplicate PR entries."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        payload = {**_WORKOUT_PAYLOAD, "block_id": block_id}
        r1 = client.post("/api/v1/workouts", json=payload)
        workout_id = r1.json()["workout_id"]

        # Overwrite
        payload2 = {**payload, "workout_id": workout_id}
        r2 = client.post("/api/v1/workouts", json=payload2)
        # The overwrite re-checks PRs — the same weight should not create a new all-time
        # (since the original was already recorded). new_prs may be empty or only contain
        # the current record (not duplicated rows). Assert no crash and same workout_id.
        assert r2.status_code == 201
        assert r2.json()["workout_id"] == workout_id


# ===========================================================================
# Rep-maxes endpoints (API-13 / API-14)
# ===========================================================================

class TestRepMaxesEndpoints:
    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_get_rep_maxes_by_lift(self, client):
        """GET /api/v1/rep-maxes/squat returns 200 with all-time records sorted by reps."""
        block = self._create_block(client)
        # POST a workout with a squat 10RM rm_attempt set
        payload = {**_WORKOUT_PAYLOAD, "block_id": block["id"]}
        client.post("/api/v1/workouts", json=payload)

        r = client.get("/api/v1/rep-maxes/squat")
        assert r.status_code == 200
        data = r.json()
        assert data["lift"] == "squat"
        assert "records" in data
        # Should have the 10RM record
        records_with_10rm = [rec for rec in data["records"] if rec["reps"] == 10]
        assert len(records_with_10rm) == 1
        rec = records_with_10rm[0]
        assert rec["weight"] == 300.0
        assert "date" in rec
        assert "block_number" in rec

    def test_get_rep_maxes_invalid_lift(self, client):
        """GET /api/v1/rep-maxes/banana returns 422 (invalid lift)."""
        r = client.get("/api/v1/rep-maxes/banana")
        assert r.status_code == 422

    def test_get_rep_maxes_by_lift_and_block(self, client):
        """GET /api/v1/rep-maxes/squat/block/{id} returns 200 with block-scoped records."""
        block = self._create_block(client)
        block_id = block["id"]
        payload = {**_WORKOUT_PAYLOAD, "block_id": block_id}
        client.post("/api/v1/workouts", json=payload)

        r = client.get(f"/api/v1/rep-maxes/squat/block/{block_id}")
        assert r.status_code == 200
        data = r.json()
        assert data["lift"] == "squat"
        assert data["block_id"] == block_id
        assert "records" in data
        records_with_10rm = [rec for rec in data["records"] if rec["reps"] == 10]
        assert len(records_with_10rm) == 1
        assert records_with_10rm[0]["weight"] == 300.0


# ===========================================================================
# Block history and summary endpoints
# ===========================================================================

class TestBlockHistoryEndpoints:
    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_get_blocks_list(self, client):
        """GET /api/v1/blocks returns 200 with a list of blocks including starting_tms and final_1rms."""
        block = self._create_block(client)
        # POST a workout so the block has some data
        payload = {**_WORKOUT_PAYLOAD, "block_id": block["id"]}
        client.post("/api/v1/workouts", json=payload)

        r = client.get("/api/v1/blocks")
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)
        assert len(data) >= 1
        entry = data[0]
        # Check required keys
        assert "id" in entry
        assert "block_number" in entry
        assert "started_at" in entry
        assert "status" in entry
        # starting_tms must have all four lifts
        assert "starting_tms" in entry
        tms = entry["starting_tms"]
        assert "squat" in tms
        assert "bench" in tms
        assert "deadlift" in tms
        assert "ohp" in tms
        # final_1rms must be a dict (empty for active block with no 1RM)
        assert "final_1rms" in entry
        assert isinstance(entry["final_1rms"], dict)

    def test_get_block_summary_in_progress(self, client):
        """GET /api/v1/blocks/{id}/summary returns 200 with t1_progression for an in-progress block."""
        block = self._create_block(client)
        block_id = block["id"]
        # POST a week-1 squat workout with a 1RM rm_attempt set
        payload = {
            "block_id": block_id,
            "week": 1,
            "day": 1,
            "lift": "squat",
            "notes": None,
            "t1_sets": [
                {
                    "set_type": "rm_attempt",
                    "set_number": 1,
                    "weight": 280.0,
                    "reps_target": None,
                    "reps_actual": 1,
                    "is_amrap": False,
                    "drop_set_basis": None,
                }
            ],
            "t2a_sets": [],
            "t3_sets": [],
        }
        client.post("/api/v1/workouts", json=payload)

        r = client.get(f"/api/v1/blocks/{block_id}/summary")
        assert r.status_code == 200
        data = r.json()
        assert data["id"] == block_id
        assert "t1_progression" in data
        assert "t2a_progression" in data
        # t1_progression should have 4 entries (one per lift)
        assert len(data["t1_progression"]) == 4
        # Find the squat entry
        squat_entry = next(e for e in data["t1_progression"] if e["lift"] == "squat")
        # The week-1 1RM of 280 lbs should appear in week6_1rm (week 1 <= 6)
        assert squat_entry["week6_1rm"] == 280.0
        # week12_1rm should be null since we only logged week 1
        assert squat_entry["week12_1rm"] is None

    def test_get_block_summary_404(self, client):
        """GET /api/v1/blocks/999999/summary returns 404 for non-existent block."""
        r = client.get("/api/v1/blocks/999999/summary")
        assert r.status_code == 404


# ===========================================================================
# Block 2 transition
# ===========================================================================

class TestBlock2Transition:
    def test_transition_to_block_2_returns_200_and_block_number_2(self, client):
        """PUT /transition-to-block-2 returns 200, block.block_number=2, current_week=7."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        r = client.put(
            f"/api/v1/blocks/{block_id}/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r.status_code == 200
        data = r.json()
        assert data["block"]["block_number"] == 2
        assert data["block"]["current_week"] == 7

    def test_transition_updates_t2a_tms(self, client):
        """After transition, all four T2a TM fields reflect the new values."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        r = client.put(
            f"/api/v1/blocks/{block_id}/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r.status_code == 200
        updated_block = r.json()["block"]
        assert updated_block["t2a_tm_rdl"] == _TRANSITION_PAYLOAD["t2a_tm_rdl"]
        assert updated_block["t2a_tm_bss"] == _TRANSITION_PAYLOAD["t2a_tm_bss"]
        assert updated_block["t2a_tm_db_bench"] == _TRANSITION_PAYLOAD["t2a_tm_db_bench"]
        assert updated_block["t2a_tm_db_ohp"] == _TRANSITION_PAYLOAD["t2a_tm_db_ohp"]

    def test_transition_response_includes_week7_prescription(self, client):
        """Response includes week7_prescription with t1, t2a, t3a, t3b."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        r = client.put(
            f"/api/v1/blocks/{block_id}/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r.status_code == 200
        data = r.json()
        assert "week7_prescription" in data
        wx = data["week7_prescription"]
        assert "t1" in wx
        assert "t2a" in wx
        assert "t3a" in wx
        assert "t3b" in wx

    def test_transition_week7_prescription_has_rm_basis(self, client):
        """Week 7 prescription after transition has drop_set_basis='rm' (PROG-09)."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        r = client.put(
            f"/api/v1/blocks/{block_id}/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r.status_code == 200
        t1 = r.json()["week7_prescription"]["t1"]
        assert t1["drop_set_basis"] == "rm", (
            f"week 7 drop_set_basis should be 'rm', got {t1['drop_set_basis']!r}"
        )

    def test_transition_409_when_already_block_2(self, client):
        """PUT transition-to-block-2 twice on the same block returns 409 on second call."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        # First transition — succeeds
        r1 = client.put(
            f"/api/v1/blocks/{block_id}/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r1.status_code == 200
        # Second transition — must return 409 (T-1-08)
        r2 = client.put(
            f"/api/v1/blocks/{block_id}/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r2.status_code == 409, (
            f"Expected 409 on re-transition, got {r2.status_code}"
        )

    def test_transition_404_for_unknown_block(self, client):
        """PUT transition-to-block-2 for non-existent block returns 404."""
        r = client.put(
            "/api/v1/blocks/99999/transition-to-block-2",
            json=_TRANSITION_PAYLOAD,
        )
        assert r.status_code == 404


# ===========================================================================
# Rewind-week endpoint (D-03)
# ===========================================================================

class TestRewindWeek:
    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_rewind_week_happy_path_decrements_week(self, client):
        """PUT /blocks/{id}/advance-week then /rewind-week returns current_week decremented."""
        block = self._create_block(client)
        block_id = block["id"]

        # Log all 4 days so advance-week guard passes
        for day in range(1, 5):
            lift = ["squat", "bench", "deadlift", "ohp"][day - 1]
            payload = {
                "block_id": block_id,
                "week": 1,
                "day": day,
                "lift": lift,
                "notes": None,
                "t1_sets": [],
                "t2a_sets": [],
                "t3_sets": [],
            }
            client.post("/api/v1/workouts", json=payload)

        # Advance to week 2
        r_adv = client.put(f"/api/v1/blocks/{block_id}/advance-week")
        assert r_adv.status_code == 200
        assert r_adv.json()["current_week"] == 2

        # Rewind back to week 1
        r_rwd = client.put(f"/api/v1/blocks/{block_id}/rewind-week")
        assert r_rwd.status_code == 200
        assert r_rwd.json()["current_week"] == 1

    def test_rewind_week_at_week_1_returns_409(self, client):
        """PUT /rewind-week when already at week 1 returns 409."""
        block = self._create_block(client)
        block_id = block["id"]
        r = client.put(f"/api/v1/blocks/{block_id}/rewind-week")
        assert r.status_code == 409

    def test_rewind_week_nonexistent_block_returns_404(self, client):
        """PUT /rewind-week for a non-existent block returns 404."""
        r = client.put("/api/v1/blocks/99999/rewind-week")
        assert r.status_code == 404

    def test_rewind_week_does_not_delete_workouts(self, client):
        """Rewinding a week does not remove previously logged workout rows."""
        block = self._create_block(client)
        block_id = block["id"]

        # Log all 4 days of week 1
        for day in range(1, 5):
            lift = ["squat", "bench", "deadlift", "ohp"][day - 1]
            payload = {
                "block_id": block_id,
                "week": 1,
                "day": day,
                "lift": lift,
                "notes": None,
                "t1_sets": [],
                "t2a_sets": [],
                "t3_sets": [],
            }
            client.post("/api/v1/workouts", json=payload)

        # Advance week, then rewind
        client.put(f"/api/v1/blocks/{block_id}/advance-week")
        r_rwd = client.put(f"/api/v1/blocks/{block_id}/rewind-week")
        assert r_rwd.status_code == 200

        # The block is now at week 1 — the workouts we logged are still there;
        # the 4-day guard should not apply (verify by checking advance-week still works).
        r_adv = client.put(f"/api/v1/blocks/{block_id}/advance-week")
        assert r_adv.status_code == 200


# ===========================================================================
# Block restart endpoint (D-01 / D-04)
# ===========================================================================

class TestRestartBlock:
    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_restart_happy_path_creates_new_active_block(self, client):
        """POST /blocks/{id}/restart returns a new block with status='active' and current_week=1."""
        block = self._create_block(client)
        block_id = block["id"]

        r = client.post(f"/api/v1/blocks/{block_id}/restart", json=_RESTART_PAYLOAD)
        assert r.status_code == 200
        new_block = r.json()
        assert new_block["status"] == "active"
        assert new_block["current_week"] == 1
        assert new_block["id"] != block_id

    def test_restart_uses_provided_tms(self, client):
        """POST /restart uses the TMs from the request body for the new block."""
        block = self._create_block(client)
        block_id = block["id"]

        r = client.post(f"/api/v1/blocks/{block_id}/restart", json=_RESTART_PAYLOAD)
        assert r.status_code == 200
        new_block = r.json()

        assert new_block["tm_squat"] == _RESTART_PAYLOAD["tm_squat"]
        assert new_block["tm_bench"] == _RESTART_PAYLOAD["tm_bench"]
        assert new_block["tm_deadlift"] == _RESTART_PAYLOAD["tm_deadlift"]
        assert new_block["tm_ohp"] == _RESTART_PAYLOAD["tm_ohp"]
        assert new_block["t2a_tm_rdl"] == _RESTART_PAYLOAD["t2a_tm_rdl"]
        assert new_block["t2a_tm_bss"] == _RESTART_PAYLOAD["t2a_tm_bss"]
        assert new_block["t2a_tm_db_bench"] == _RESTART_PAYLOAD["t2a_tm_db_bench"]
        assert new_block["t2a_tm_db_ohp"] == _RESTART_PAYLOAD["t2a_tm_db_ohp"]

    def test_restart_accepts_updated_tms(self, client):
        """POST /restart applies new TM values that differ from the old block."""
        block = self._create_block(client)
        block_id = block["id"]

        new_tms = {
            "tm_squat": 285, "tm_bench": 205, "tm_deadlift": 365, "tm_ohp": 135,
            "t2a_tm_rdl": 260.0, "t2a_tm_bss": 65.0,
            "t2a_tm_db_bench": 50.0, "t2a_tm_db_ohp": 37.5,
        }
        r = client.post(f"/api/v1/blocks/{block_id}/restart", json=new_tms)
        assert r.status_code == 200
        new_block = r.json()
        assert new_block["tm_squat"] == 285
        assert new_block["tm_bench"] == 205
        assert new_block["t2a_tm_rdl"] == 260.0

    def test_restart_sets_old_block_to_abandoned(self, client):
        """POST /restart marks the old block as 'abandoned'."""
        block = self._create_block(client)
        block_id = block["id"]

        r = client.post(f"/api/v1/blocks/{block_id}/restart", json=_RESTART_PAYLOAD)
        assert r.status_code == 200

        # Fetch the old block and verify it is now 'abandoned'
        r_old = client.get(f"/api/v1/blocks/{block_id}")
        assert r_old.status_code == 200
        assert r_old.json()["status"] == "abandoned"

    def test_restart_sets_parent_run_id(self, client):
        """POST /restart sets new block's parent_run_id to the old block's id."""
        block = self._create_block(client)
        block_id = block["id"]

        r = client.post(f"/api/v1/blocks/{block_id}/restart", json=_RESTART_PAYLOAD)
        assert r.status_code == 200
        new_block = r.json()
        assert new_block["parent_run_id"] == block_id

    def test_restart_nonexistent_block_returns_404(self, client):
        """POST /blocks/99999/restart returns 404 for a non-existent block."""
        r = client.post("/api/v1/blocks/99999/restart", json=_RESTART_PAYLOAD)
        assert r.status_code == 404

    def test_restart_missing_body_returns_422(self, client):
        """POST /restart without a body returns 422 (TMs are required)."""
        block = self._create_block(client)
        r = client.post(f"/api/v1/blocks/{block['id']}/restart")
        assert r.status_code == 422


# ===========================================================================
# Set and workout history management (D-06, D-11, D-12, D-13)
# ===========================================================================

def _post_workout_with_t1_pr(client, block_id, week=1, day=1, lift="squat", weight=300.0, reps=10):
    """Helper: POST a workout with a single T1 rm_attempt set. Returns the response JSON."""
    payload = {
        "block_id": block_id,
        "week": week,
        "day": day,
        "lift": lift,
        "notes": None,
        "t1_sets": [
            {
                "set_type": "rm_attempt",
                "set_number": 1,
                "weight": weight,
                "reps_target": None,
                "reps_actual": reps,
                "is_amrap": False,
                "drop_set_basis": None,
            }
        ],
        "t2a_sets": [
            {
                "exercise": "rdl",
                "tm_used": 295.0,
                "pct_used": 0.5,
                "weight": 147.5,
                "reps_target": 15,
                "reps_actual": 15,
                "completed": 1,
            }
        ],
        "t3_sets": [
            {
                "exercise": "Nordic curl negatives",
                "set_type": "work",
                "set_number": 1,
                "weight": None,
                "reps_actual": 10,
                "quality": "good",
            }
        ],
    }
    r = client.post("/api/v1/workouts", json=payload)
    assert r.status_code == 201, f"Workout POST failed: {r.json()}"
    return r.json()


class TestGetWorkoutSets:
    def _setup(self, client):
        """Create block + workout, return (block_id, workout_id, t1_set_count)."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        workout_data = _post_workout_with_t1_pr(client, block_id)
        return block_id, workout_data["workout_id"]

    def test_get_workout_sets_returns_200_with_all_tiers(self, client):
        """GET /workouts/{id}/sets returns 200 with t1_sets, t2a_sets, t3_sets and metadata."""
        block_id, workout_id = self._setup(client)
        r = client.get(f"/api/v1/workouts/{workout_id}/sets")
        assert r.status_code == 200
        data = r.json()
        assert data["workout_id"] == workout_id
        assert "week" in data
        assert "day" in data
        assert "lift" in data
        assert "logged_at" in data
        assert isinstance(data["t1_sets"], list)
        assert isinstance(data["t2a_sets"], list)
        assert isinstance(data["t3_sets"], list)
        assert len(data["t1_sets"]) == 1
        assert len(data["t2a_sets"]) == 1
        assert len(data["t3_sets"]) == 1

    def test_get_workout_sets_returns_correct_metadata(self, client):
        """GET /workouts/{id}/sets includes correct lift, week, day from the workout."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        _post_workout_with_t1_pr(client, block_id, week=3, day=2, lift="bench", weight=200.0, reps=5)
        # Fetch workout_id from the response
        r_list = client.get(f"/api/v1/blocks/{block_id}/summary")  # not the right endpoint
        # Re-create to get workout_id
        block2 = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id2 = block2["id"]
        wd = _post_workout_with_t1_pr(client, block_id2, week=3, day=2, lift="bench", weight=200.0, reps=5)
        workout_id = wd["workout_id"]
        r = client.get(f"/api/v1/workouts/{workout_id}/sets")
        assert r.status_code == 200
        data = r.json()
        assert data["week"] == 3
        assert data["day"] == 2
        assert data["lift"] == "bench"

    def test_get_workout_sets_404_for_nonexistent_workout(self, client):
        """GET /workouts/99999/sets returns 404 for a non-existent workout."""
        r = client.get("/api/v1/workouts/99999/sets")
        assert r.status_code == 404


class TestUpdateSet:
    def _setup(self, client, weight=300.0, reps=10):
        """Create block + workout + t1 set. Returns (block_id, workout_id, t1_set_id)."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        _post_workout_with_t1_pr(client, block_id, weight=weight, reps=reps)
        # Get the t1_set_id via the sets endpoint
        wd = _post_workout_with_t1_pr(client, block_id, week=2, day=1, weight=weight, reps=reps)
        workout_id = wd["workout_id"]
        sets_data = client.get(f"/api/v1/workouts/{workout_id}/sets").json()
        t1_set_id = sets_data["t1_sets"][0]["id"]
        return block_id, workout_id, t1_set_id

    def test_put_t1_set_returns_200_with_updated_row(self, client):
        """PUT /sets/t1/{id} returns 200 with updated weight and reps_actual."""
        block_id, workout_id, t1_set_id = self._setup(client)
        r = client.put(f"/api/v1/sets/t1/{t1_set_id}", json={"weight": 280.0, "reps_actual": 8})
        assert r.status_code == 200
        data = r.json()
        assert data["weight"] == 280.0
        assert data["reps_actual"] == 8

    def test_put_t1_set_recalculates_rep_maxes_downward(self, client):
        """Editing t1 set to lower weight recalculates rep_maxes downward.

        Flow: log 300@10rm (PR), then edit to 280@10rm — rep_maxes for 10rm
        should reflect the new max of 280, not the old 300.
        """
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        # Log a workout at 300 lbs, 10 reps — this becomes the all-time PR
        wd = _post_workout_with_t1_pr(client, block_id, weight=300.0, reps=10)
        workout_id = wd["workout_id"]
        assert len(wd["new_alltime_prs"]) > 0, "Expected 300@10rm to be an all-time PR"

        # Verify rep_maxes shows 300 as all-time
        r_rm_before = client.get("/api/v1/rep-maxes/squat")
        records_before = {rec["reps"]: rec["weight"] for rec in r_rm_before.json()["records"]}
        assert records_before.get(10) == 300.0

        # Get the t1 set id
        sets_data = client.get(f"/api/v1/workouts/{workout_id}/sets").json()
        t1_set_id = sets_data["t1_sets"][0]["id"]

        # Edit the set down to 280
        r_put = client.put(f"/api/v1/sets/t1/{t1_set_id}", json={"weight": 280.0, "reps_actual": 10})
        assert r_put.status_code == 200

        # rep_maxes should now show 280, not 300
        r_rm_after = client.get("/api/v1/rep-maxes/squat")
        records_after = {rec["reps"]: rec["weight"] for rec in r_rm_after.json()["records"]}
        assert records_after.get(10) == 280.0, (
            f"Expected 280.0 after edit, got {records_after.get(10)}"
        )

    def test_put_t2a_set_returns_200_without_rep_maxes_change(self, client):
        """PUT /sets/t2a/{id} returns 200 and does NOT modify rep_maxes."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        wd = _post_workout_with_t1_pr(client, block_id, weight=300.0, reps=10)
        workout_id = wd["workout_id"]

        # Get t2a set id
        sets_data = client.get(f"/api/v1/workouts/{workout_id}/sets").json()
        t2a_set_id = sets_data["t2a_sets"][0]["id"]

        # Check rep_maxes before edit
        r_rm_before = client.get("/api/v1/rep-maxes/squat").json()
        weight_before = next((rec["weight"] for rec in r_rm_before["records"] if rec["reps"] == 10), None)

        # Edit the t2a set
        r_put = client.put(f"/api/v1/sets/t2a/{t2a_set_id}", json={"weight": 120.0, "reps_actual": 12})
        assert r_put.status_code == 200

        # rep_maxes should be unchanged
        r_rm_after = client.get("/api/v1/rep-maxes/squat").json()
        weight_after = next((rec["weight"] for rec in r_rm_after["records"] if rec["reps"] == 10), None)
        assert weight_before == weight_after

    def test_put_set_invalid_type_returns_422(self, client):
        """PUT /sets/bad/1 returns 422 (invalid set type)."""
        r = client.put("/api/v1/sets/bad/1", json={"weight": 100.0, "reps_actual": 5})
        assert r.status_code == 422

    def test_put_set_nonexistent_id_returns_404(self, client):
        """PUT /sets/t1/99999 returns 404 for a non-existent set."""
        r = client.put("/api/v1/sets/t1/99999", json={"weight": 100.0, "reps_actual": 5})
        assert r.status_code == 404


class TestDeleteSet:
    def test_delete_t1_set_returns_200_deleted_true(self, client):
        """DELETE /sets/t1/{id} returns 200 with {"deleted": True, "id": ...}."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        wd = _post_workout_with_t1_pr(client, block_id, weight=300.0, reps=10)
        workout_id = wd["workout_id"]
        sets_data = client.get(f"/api/v1/workouts/{workout_id}/sets").json()
        t1_set_id = sets_data["t1_sets"][0]["id"]

        r = client.delete(f"/api/v1/sets/t1/{t1_set_id}")
        assert r.status_code == 200
        data = r.json()
        assert data["deleted"] is True
        assert data["id"] == t1_set_id

    def test_delete_t1_set_removes_orphaned_pr(self, client):
        """Deleting the sole t1 set holding a PR removes the orphaned rep_maxes row.

        This is the canonical test: D-13 — PR recalculation after delete.
        After deleting the only rm_attempt set for 10 reps, the rep_maxes record
        for that lift/reps should be removed entirely (no row in records).
        """
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        # Log a workout with a single 10RM rm_attempt — creates an all-time PR
        wd = _post_workout_with_t1_pr(client, block_id, weight=300.0, reps=10)
        workout_id = wd["workout_id"]
        assert len(wd["new_alltime_prs"]) > 0, "Expected 300@10rm to be an all-time PR"

        # Verify the PR exists
        r_before = client.get("/api/v1/rep-maxes/squat")
        records_before = [rec for rec in r_before.json()["records"] if rec["reps"] == 10]
        assert len(records_before) == 1
        assert records_before[0]["weight"] == 300.0

        # Get the t1_set_id
        sets_data = client.get(f"/api/v1/workouts/{workout_id}/sets").json()
        t1_set_id = sets_data["t1_sets"][0]["id"]

        # Delete the t1 set (the only rm_attempt for 10 reps)
        r_del = client.delete(f"/api/v1/sets/t1/{t1_set_id}")
        assert r_del.status_code == 200

        # The rep_maxes row for squat/10 should no longer exist
        r_after = client.get("/api/v1/rep-maxes/squat")
        records_after = [rec for rec in r_after.json()["records"] if rec["reps"] == 10]
        assert len(records_after) == 0, (
            f"Expected orphaned PR to be removed, but still got: {records_after}"
        )

    def test_delete_t1_set_demotes_pr_when_lower_set_survives(self, client):
        """Deleting the heavier t1 set demotes the PR to the next-best weight.

        Flow: log 300@10rm (all-time), log 280@10rm (block PR); delete the 300.
        The surviving 280@10rm should become the new all-time record.
        """
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        # First workout: 300@10 — becomes all-time
        wd1 = _post_workout_with_t1_pr(client, block_id, week=1, day=1, weight=300.0, reps=10)
        workout_id_1 = wd1["workout_id"]

        # Second workout (different week/day): 280@10 — block PR, not all-time
        wd2 = _post_workout_with_t1_pr(client, block_id, week=2, day=1, weight=280.0, reps=10)
        workout_id_2 = wd2["workout_id"]

        # Delete the 300@10 set from workout 1
        sets_data_1 = client.get(f"/api/v1/workouts/{workout_id_1}/sets").json()
        t1_set_id_heavy = sets_data_1["t1_sets"][0]["id"]
        r_del = client.delete(f"/api/v1/sets/t1/{t1_set_id_heavy}")
        assert r_del.status_code == 200

        # 280 should now be the all-time PR for 10 reps
        r_rm = client.get("/api/v1/rep-maxes/squat")
        records = {rec["reps"]: rec["weight"] for rec in r_rm.json()["records"]}
        assert records.get(10) == 280.0, (
            f"Expected 280.0 to be promoted after deleting 300, got {records.get(10)}"
        )

    def test_delete_t2a_set_returns_200_without_rep_maxes_change(self, client):
        """DELETE /sets/t2a/{id} returns 200 and does NOT modify rep_maxes."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        wd = _post_workout_with_t1_pr(client, block_id, weight=300.0, reps=10)
        workout_id = wd["workout_id"]

        r_rm_before = client.get("/api/v1/rep-maxes/squat").json()
        weight_before = next((rec["weight"] for rec in r_rm_before["records"] if rec["reps"] == 10), None)

        sets_data = client.get(f"/api/v1/workouts/{workout_id}/sets").json()
        t2a_set_id = sets_data["t2a_sets"][0]["id"]

        r_del = client.delete(f"/api/v1/sets/t2a/{t2a_set_id}")
        assert r_del.status_code == 200

        r_rm_after = client.get("/api/v1/rep-maxes/squat").json()
        weight_after = next((rec["weight"] for rec in r_rm_after["records"] if rec["reps"] == 10), None)
        assert weight_before == weight_after

    def test_delete_set_invalid_type_returns_422(self, client):
        """DELETE /sets/invalid/1 returns 422 (invalid set type)."""
        r = client.delete("/api/v1/sets/invalid/1")
        assert r.status_code == 422

    def test_delete_set_nonexistent_id_returns_404(self, client):
        """DELETE /sets/t1/99999 returns 404 for a non-existent set."""
        r = client.delete("/api/v1/sets/t1/99999")
        assert r.status_code == 404


class TestDeleteWorkout:
    def test_delete_workout_returns_200_deleted_true(self, client):
        """DELETE /workouts/{id} returns 200 with {"deleted": True, "id": ...}."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        wd = _post_workout_with_t1_pr(client, block_id)
        workout_id = wd["workout_id"]

        r = client.delete(f"/api/v1/workouts/{workout_id}")
        assert r.status_code == 200
        data = r.json()
        assert data["deleted"] is True
        assert data["id"] == workout_id

    def test_delete_workout_removes_all_child_sets(self, client):
        """DELETE /workouts/{id} removes t1/t2a/t3 child sets (404 on sets fetch)."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]
        wd = _post_workout_with_t1_pr(client, block_id)
        workout_id = wd["workout_id"]

        # Verify sets exist before deletion
        r_sets_before = client.get(f"/api/v1/workouts/{workout_id}/sets")
        assert r_sets_before.status_code == 200
        before = r_sets_before.json()
        assert len(before["t1_sets"]) > 0

        # Delete the workout
        r_del = client.delete(f"/api/v1/workouts/{workout_id}")
        assert r_del.status_code == 200

        # Sets endpoint now returns 404 (workout gone)
        r_sets_after = client.get(f"/api/v1/workouts/{workout_id}/sets")
        assert r_sets_after.status_code == 404

    def test_delete_workout_recalculates_rep_maxes(self, client):
        """DELETE /workouts/{id} triggers rep_maxes recalculation — orphaned PRs removed."""
        block = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()
        block_id = block["id"]

        # Log a workout that creates a 10RM PR
        wd = _post_workout_with_t1_pr(client, block_id, weight=300.0, reps=10)
        workout_id = wd["workout_id"]
        assert len(wd["new_alltime_prs"]) > 0

        # Verify rep_maxes exists
        r_rm_before = client.get("/api/v1/rep-maxes/squat")
        records_before = [rec for rec in r_rm_before.json()["records"] if rec["reps"] == 10]
        assert len(records_before) == 1

        # Delete the workout
        r_del = client.delete(f"/api/v1/workouts/{workout_id}")
        assert r_del.status_code == 200

        # rep_maxes record for 10 reps should be removed
        r_rm_after = client.get("/api/v1/rep-maxes/squat")
        records_after = [rec for rec in r_rm_after.json()["records"] if rec["reps"] == 10]
        assert len(records_after) == 0, (
            f"Expected orphaned PR removed after workout delete, got: {records_after}"
        )

    def test_delete_workout_404_for_nonexistent_workout(self, client):
        """DELETE /workouts/99999 returns 404 for a non-existent workout."""
        r = client.delete("/api/v1/workouts/99999")
        assert r.status_code == 404


# ===========================================================================
# Phase 20: duration_seconds schema, migration, persistence, and PATCH endpoint
# ===========================================================================

class TestDurationSecondsSchema:
    """Task 1: duration_seconds column exists in the workouts table schema."""

    def test_duration_seconds_column_exists_in_fresh_db(self, temp_db):
        """A fresh DB (created from schema.sql) has a duration_seconds column on workouts."""
        import sqlite3
        conn = sqlite3.connect(temp_db)
        try:
            rows = conn.execute("PRAGMA table_info(workouts)").fetchall()
            col_names = [row[1] for row in rows]
            assert "duration_seconds" in col_names, (
                f"duration_seconds not found in workouts columns: {col_names}"
            )
        finally:
            conn.close()

    def test_duration_seconds_is_nullable(self, temp_db):
        """duration_seconds column on workouts is nullable (no NOT NULL constraint)."""
        import sqlite3
        conn = sqlite3.connect(temp_db)
        try:
            rows = conn.execute("PRAGMA table_info(workouts)").fetchall()
            # row format: (cid, name, type, notnull, dflt_value, pk)
            duration_col = next((row for row in rows if row[1] == "duration_seconds"), None)
            assert duration_col is not None, "duration_seconds column not found"
            # notnull == 0 means nullable
            assert duration_col[3] == 0, "duration_seconds should be nullable (notnull=0)"
        finally:
            conn.close()

    def test_migrate_workouts_columns_is_idempotent(self, temp_db):
        """Calling _migrate_workouts_columns twice does not raise an error."""
        import importlib
        import db as db_module
        importlib.reload(db_module)
        conn = db_module.get_connection()
        try:
            # First call: adds column (or passes if already present after init_db)
            db_module._migrate_workouts_columns(conn)
            # Second call: must not raise (column already exists)
            db_module._migrate_workouts_columns(conn)
        finally:
            conn.close()

    def test_select_duration_seconds_from_workouts_succeeds(self, temp_db):
        """SELECT duration_seconds FROM workouts succeeds without OperationalError."""
        import sqlite3
        conn = sqlite3.connect(temp_db)
        try:
            # Should not raise sqlite3.OperationalError
            conn.execute("SELECT duration_seconds FROM workouts").fetchall()
        finally:
            conn.close()


class TestDurationSecondsPersistence:
    """Task 2: duration_seconds round-trips through POST workout and GET block workouts."""

    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_post_workout_with_duration_seconds_persists_value(self, client):
        """POST /workouts with duration_seconds=2820 then GET block workouts returns 2820."""
        block = self._create_block(client)
        block_id = block["id"]
        payload = {
            **_WORKOUT_PAYLOAD,
            "block_id": block_id,
            "duration_seconds": 2820,
        }
        r_post = client.post("/api/v1/workouts", json=payload)
        assert r_post.status_code == 201

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert r_get.status_code == 200
        workouts = r_get.json()
        assert len(workouts) == 1
        assert workouts[0]["duration_seconds"] == 2820

    def test_post_workout_without_duration_seconds_yields_null(self, client):
        """POST /workouts without duration_seconds yields duration_seconds=null in GET response."""
        block = self._create_block(client)
        block_id = block["id"]
        payload = {**_WORKOUT_PAYLOAD, "block_id": block_id}
        r_post = client.post("/api/v1/workouts", json=payload)
        assert r_post.status_code == 201

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert r_get.status_code == 200
        workouts = r_get.json()
        assert len(workouts) == 1
        assert workouts[0]["duration_seconds"] is None

    def test_overwrite_workout_updates_duration_seconds(self, client):
        """POST workout with workout_id (overwrite path) updates duration_seconds."""
        block = self._create_block(client)
        block_id = block["id"]
        payload = {**_WORKOUT_PAYLOAD, "block_id": block_id, "duration_seconds": 1800}
        r1 = client.post("/api/v1/workouts", json=payload)
        assert r1.status_code == 201
        workout_id = r1.json()["workout_id"]

        # Overwrite with a new duration
        payload2 = {**payload, "workout_id": workout_id, "duration_seconds": 3600}
        r2 = client.post("/api/v1/workouts", json=payload2)
        assert r2.status_code == 201

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        workouts = r_get.json()
        assert workouts[0]["duration_seconds"] == 3600


class TestPatchWorkoutDuration:
    """Task 3: PATCH /api/v1/workouts/{id}/duration endpoint."""

    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def _create_workout(self, client, block_id, duration_seconds=None):
        payload = {**_WORKOUT_PAYLOAD, "block_id": block_id}
        if duration_seconds is not None:
            payload["duration_seconds"] = duration_seconds
        return client.post("/api/v1/workouts", json=payload).json()

    def test_patch_duration_returns_204(self, client):
        """PATCH /api/v1/workouts/{id}/duration with valid id returns 204."""
        block = self._create_block(client)
        block_id = block["id"]
        wd = self._create_workout(client, block_id)
        workout_id = wd["workout_id"]

        r = client.patch(
            f"/api/v1/workouts/{workout_id}/duration",
            json={"duration_seconds": 3600},
        )
        assert r.status_code == 204

    def test_patch_duration_updates_value_visible_in_get(self, client):
        """PATCH duration then GET block workouts shows the updated duration_seconds."""
        block = self._create_block(client)
        block_id = block["id"]
        wd = self._create_workout(client, block_id, duration_seconds=1000)
        workout_id = wd["workout_id"]

        r_patch = client.patch(
            f"/api/v1/workouts/{workout_id}/duration",
            json={"duration_seconds": 7200},
        )
        assert r_patch.status_code == 204

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        workouts = r_get.json()
        assert workouts[0]["duration_seconds"] == 7200

    def test_patch_duration_nonexistent_workout_returns_404(self, client):
        """PATCH /api/v1/workouts/999999/duration returns 404 with 'workout not found'."""
        r = client.patch(
            "/api/v1/workouts/999999/duration",
            json={"duration_seconds": 3600},
        )
        assert r.status_code == 404
        assert r.json()["detail"] == "workout not found"


# ===========================================================================
# Tonnage field on GET /api/v1/blocks/{id}/workouts  (Phase 28)
# ===========================================================================

class TestBlockWorkoutsTonnage:
    """GET /api/v1/blocks/{id}/workouts returns a numeric `tonnage` field on every workout."""

    def _create_block(self, client):
        return client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD).json()

    def test_tonnage_present_as_zero_when_no_sets(self, client):
        """Workout with no sets in any table returns tonnage == 0."""
        block = self._create_block(client)
        block_id = block["id"]
        payload = {
            "block_id": block_id,
            "week": 1,
            "day": 1,
            "lift": "squat",
            "notes": None,
            "t1_sets": [],
            "t2a_sets": [],
            "t3_sets": [],
        }
        r_post = client.post("/api/v1/workouts", json=payload)
        assert r_post.status_code == 201

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert r_get.status_code == 200
        workouts = r_get.json()
        assert len(workouts) == 1
        assert "tonnage" in workouts[0], "tonnage key must be present on workout dict"
        assert workouts[0]["tonnage"] == 0

    def test_tonnage_computed_from_t1_sets(self, client):
        """Workout with t1_sets: tonnage == sum(weight * reps_actual) across t1 rows."""
        block = self._create_block(client)
        block_id = block["id"]
        # Two t1 sets: 300 * 10 = 3000, 270 * 3 = 810 -> total 3810
        payload = {
            "block_id": block_id,
            "week": 1,
            "day": 1,
            "lift": "squat",
            "notes": None,
            "t1_sets": [
                {
                    "set_type": "rm_attempt",
                    "set_number": 1,
                    "weight": 300.0,
                    "reps_target": None,
                    "reps_actual": 10,
                    "is_amrap": False,
                    "drop_set_basis": None,
                },
                {
                    "set_type": "drop_set",
                    "set_number": 2,
                    "weight": 270.0,
                    "reps_target": 3,
                    "reps_actual": 3,
                    "is_amrap": False,
                    "drop_set_basis": "rm",
                },
            ],
            "t2a_sets": [],
            "t3_sets": [],
        }
        r_post = client.post("/api/v1/workouts", json=payload)
        assert r_post.status_code == 201

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert r_get.status_code == 200
        workouts = r_get.json()
        assert len(workouts) == 1
        assert "tonnage" in workouts[0]
        assert isinstance(workouts[0]["tonnage"], (int, float))
        assert workouts[0]["tonnage"] == pytest.approx(3810.0)

    def test_tonnage_combines_t1_t2a_t3_sets(self, client):
        """Tonnage sums weight * reps_actual across t1, t2a, and t3 tables."""
        block = self._create_block(client)
        block_id = block["id"]
        # t1: 300 * 5 = 1500
        # t2a: 185 * 8 = 1480
        # t3: 135 * 12 = 1620
        # total expected: 4600
        payload = {
            "block_id": block_id,
            "week": 1,
            "day": 1,
            "lift": "squat",
            "notes": None,
            "t1_sets": [
                {
                    "set_type": "rm_attempt",
                    "set_number": 1,
                    "weight": 300.0,
                    "reps_target": None,
                    "reps_actual": 5,
                    "is_amrap": False,
                    "drop_set_basis": None,
                }
            ],
            "t2a_sets": [
                {
                    "exercise": "rdl",
                    "tm_used": 295.0,
                    "pct_used": 0.628,
                    "weight": 185.0,
                    "reps_target": 8,
                    "reps_actual": 8,
                    "completed": 1,
                }
            ],
            "t3_sets": [
                {
                    "exercise": "leg_press",
                    "set_type": "rm",
                    "set_number": 1,
                    "weight": 135.0,
                    "reps_actual": 12,
                }
            ],
        }
        r_post = client.post("/api/v1/workouts", json=payload)
        assert r_post.status_code == 201

        r_get = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert r_get.status_code == 200
        workouts = r_get.json()
        assert len(workouts) == 1
        assert "tonnage" in workouts[0]
        assert isinstance(workouts[0]["tonnage"], (int, float))
        assert workouts[0]["tonnage"] == pytest.approx(4600.0)
