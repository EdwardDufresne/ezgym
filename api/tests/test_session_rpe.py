"""
Tests for session_rpe field in WorkoutCreate and workouts endpoints.

Phase 26 Plan 01 — TDD RED tests.

Covers:
  - WorkoutCreate accepts session_rpe values 1–10 and None
  - WorkoutCreate rejects session_rpe=0 (below range) with ValidationError
  - WorkoutCreate rejects session_rpe=11 (above range) with ValidationError
  - POST /api/v1/workouts accepts session_rpe=5 and persists it
  - POST /api/v1/workouts returns 422 for session_rpe=0
  - POST /api/v1/workouts returns 422 for session_rpe=11
  - GET /api/v1/blocks/{id}/workouts returns session_rpe for each workout
  - Workouts without session_rpe return session_rpe: null (no breakage)
"""

import pytest
from pydantic import ValidationError


# ---------------------------------------------------------------------------
# Reusable payloads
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

_BASE_WORKOUT_PAYLOAD = {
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
            "reps_actual": 8,
            "is_amrap": False,
            "drop_set_basis": None,
        }
    ],
    "t2a_sets": [],
    "t3_sets":  [],
}


# ---------------------------------------------------------------------------
# Unit tests: WorkoutCreate model validation
# ---------------------------------------------------------------------------

class TestWorkoutCreateSessionRpe:
    """Unit tests for WorkoutCreate.session_rpe field and validator."""

    def test_session_rpe_valid_mid_range(self):
        """session_rpe=5 is within 1-10, should be accepted."""
        from main import WorkoutCreate
        w = WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=5)
        assert w.session_rpe == 5

    def test_session_rpe_none_accepted(self):
        """session_rpe=None (default, omitted) should be accepted."""
        from main import WorkoutCreate
        w = WorkoutCreate(block_id=1, week=1, day=1, lift="squat")
        assert w.session_rpe is None

    def test_session_rpe_null_explicit(self):
        """session_rpe=None explicitly should be accepted."""
        from main import WorkoutCreate
        w = WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=None)
        assert w.session_rpe is None

    def test_session_rpe_boundary_low(self):
        """session_rpe=1 is the lower boundary, should be accepted."""
        from main import WorkoutCreate
        w = WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=1)
        assert w.session_rpe == 1

    def test_session_rpe_boundary_high(self):
        """session_rpe=10 is the upper boundary, should be accepted."""
        from main import WorkoutCreate
        w = WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=10)
        assert w.session_rpe == 10

    def test_session_rpe_zero_rejected(self):
        """session_rpe=0 is below 1, should raise ValidationError."""
        from main import WorkoutCreate
        with pytest.raises(ValidationError):
            WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=0)

    def test_session_rpe_eleven_rejected(self):
        """session_rpe=11 is above 10, should raise ValidationError."""
        from main import WorkoutCreate
        with pytest.raises(ValidationError):
            WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=11)

    def test_session_rpe_negative_rejected(self):
        """session_rpe=-1 is below 1, should raise ValidationError."""
        from main import WorkoutCreate
        with pytest.raises(ValidationError):
            WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=-1)

    def test_session_rpe_large_value_rejected(self):
        """session_rpe=100 is above 10, should raise ValidationError."""
        from main import WorkoutCreate
        with pytest.raises(ValidationError):
            WorkoutCreate(block_id=1, week=1, day=1, lift="squat", session_rpe=100)


# ---------------------------------------------------------------------------
# Integration tests: POST /api/v1/workouts with session_rpe
# ---------------------------------------------------------------------------

class TestWorkoutEndpointSessionRpe:
    """Integration tests for session_rpe in the workout endpoint."""

    def test_post_workout_with_rpe_5_returns_200(self, client):
        """POST /api/v1/workouts with session_rpe=5 should return 200."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "session_rpe": 5}
        resp = client.post("/api/v1/workouts", json=payload)
        assert resp.status_code in (200, 201), resp.text

    def test_post_workout_without_rpe_returns_200(self, client):
        """POST /api/v1/workouts with no session_rpe (null) should return 200 (no breakage)."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id}
        resp = client.post("/api/v1/workouts", json=payload)
        assert resp.status_code in (200, 201), resp.text

    def test_post_workout_rpe_0_returns_422(self, client):
        """POST /api/v1/workouts with session_rpe=0 should return HTTP 422."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "session_rpe": 0}
        resp = client.post("/api/v1/workouts", json=payload)
        assert resp.status_code == 422, f"Expected 422, got {resp.status_code}: {resp.text}"

    def test_post_workout_rpe_11_returns_422(self, client):
        """POST /api/v1/workouts with session_rpe=11 should return HTTP 422."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "session_rpe": 11}
        resp = client.post("/api/v1/workouts", json=payload)
        assert resp.status_code == 422, f"Expected 422, got {resp.status_code}: {resp.text}"

    def test_post_workout_rpe_boundary_1_returns_200(self, client):
        """POST /api/v1/workouts with session_rpe=1 (boundary) should return 200."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "session_rpe": 1}
        resp = client.post("/api/v1/workouts", json=payload)
        assert resp.status_code in (200, 201), resp.text

    def test_post_workout_rpe_boundary_10_returns_200(self, client):
        """POST /api/v1/workouts with session_rpe=10 (boundary) should return 200."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "session_rpe": 10}
        resp = client.post("/api/v1/workouts", json=payload)
        assert resp.status_code in (200, 201), resp.text


# ---------------------------------------------------------------------------
# Integration tests: GET /api/v1/blocks/{id}/workouts returns session_rpe
# ---------------------------------------------------------------------------

class TestGetBlockWorkoutsSessionRpe:
    """Integration tests for session_rpe in GET /api/v1/blocks/{id}/workouts."""

    def test_get_block_workouts_returns_session_rpe(self, client):
        """GET /api/v1/blocks/{id}/workouts should include session_rpe for each workout."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "session_rpe": 8}
        post_resp = client.post("/api/v1/workouts", json=payload)
        assert post_resp.status_code in (200, 201)

        get_resp = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert get_resp.status_code == 200
        workouts = get_resp.json()
        assert len(workouts) >= 1
        assert "session_rpe" in workouts[0], "session_rpe key must be present in workout response"
        assert workouts[0]["session_rpe"] == 8

    def test_get_block_workouts_null_session_rpe(self, client):
        """Workouts saved without session_rpe should return session_rpe: null."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id}
        post_resp = client.post("/api/v1/workouts", json=payload)
        assert post_resp.status_code in (200, 201)

        get_resp = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert get_resp.status_code == 200
        workouts = get_resp.json()
        assert len(workouts) >= 1
        assert "session_rpe" in workouts[0], "session_rpe key must be present even when null"
        assert workouts[0]["session_rpe"] is None

    def test_get_block_workouts_returns_notes(self, client):
        """GET /api/v1/blocks/{id}/workouts should include notes for each workout (D-03)."""
        block_resp = client.post("/api/v1/blocks", json=_BLOCK_PAYLOAD)
        assert block_resp.status_code in (200, 201)
        block_id = block_resp.json()["id"]

        payload = {**_BASE_WORKOUT_PAYLOAD, "block_id": block_id, "notes": "Felt strong today"}
        post_resp = client.post("/api/v1/workouts", json=payload)
        assert post_resp.status_code in (200, 201)

        get_resp = client.get(f"/api/v1/blocks/{block_id}/workouts")
        assert get_resp.status_code == 200
        workouts = get_resp.json()
        assert len(workouts) >= 1
        assert "notes" in workouts[0], "notes key must be present in workout response"
        assert workouts[0]["notes"] == "Felt strong today"
