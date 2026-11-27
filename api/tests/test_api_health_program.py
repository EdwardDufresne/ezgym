"""Chunk 3: /health, /program, /tm-history and GET /sessions/next on a fresh database (plan 7.3)."""
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.payload import payload_hash
from app.services.state import block_layout
from tests.api_helpers import (
    accept_all_pending, assert_payload_invariants, cost_vector, get, lift_sets, log_next, next_payload, weights,
    work_weights,
)


def test_health(client):
    r = get(client, "/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "service": "ezgym", "api": 2, "schema": 2, "program": "newborn_531"}


def test_health_reports_database_failure(tmp_path, clock_box):
    app = create_app(db_path=tmp_path / "ezgym.db", clock=lambda: clock_box[0])
    with TestClient(app) as c:
        app.state.db_path = str(tmp_path / "missing-dir" / "x.db")      # unopenable
        r = get(c, "/health")
    assert r.status_code == 503
    assert r.json() == {"status": "error"}


def test_database_initialised_at_startup(client, db):
    assert db.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == 4


def test_restart_keeps_data(db_path, clock_box):
    for _ in range(2):
        with TestClient(create_app(db_path=db_path, clock=lambda: clock_box[0])) as c:
            assert len(get(c, "/tm-history").json()["history"]) == 4


def test_program_fresh(client):
    r = get(client, "/program")
    assert r.status_code == 200
    body = r.json()
    assert body["program"]["id"] == "newborn_531" and body["program"]["units"] == "lb"
    assert body["completed_sessions"] == 0
    pos = body["position"]
    assert (pos["seq"], pos["session_key"], pos["block_key"], pos["block_name"], pos["wave"], pos["wave_number"]) == \
        (0, "A", "leader_1", "Leader 1", 0, 1)
    assert (pos["macro_cycle"], pos["waves_in_block"], pos["macro_wave"], pos["scheme_kind"]) == (0, 3, 0, "leader")
    assert pos["scheme_label"] == "5's PRO"
    assert pos["is_wave_end"] is False and pos["is_block_end"] is False
    assert pos["calibration_lifts"] == ["squat", "bench"]
    assert "block_index" not in pos
    assert {k: v["tm"] for k, v in body["tms"].items()} == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    assert all(v["effective_from_seq"] == 0 and v["source"] == "initial" and v["set_at"] is None
               for v in body["tms"].values())
    assert body["pending_proposals"] == [] and body["recent_sessions"] == []
    assert [(b["key"], b["first_seq"], b["last_seq"]) for b in body["blocks"]] == [
        ("leader_1", 0, 5), ("leader_2", 6, 11), ("deload", 12, 13), ("anchor", 14, 19), ("tm_test", 20, 21)]
    assert [b["waves"] for b in body["blocks"]] == [3, 3, 1, 3, 1]
    assert body["blocks"][0]["name"] == "Leader 1" and body["blocks"][2]["scheme"] == "deload"


def test_block_layout_offsets_by_macro_cycle(program):
    cycle1 = block_layout(program, 1)
    assert (cycle1[0]["first_seq"], cycle1[-1]["last_seq"]) == (22, 43)
    assert [b["first_seq"] for b in cycle1] == [22, 28, 34, 36, 42]


def test_program_after_sessions(client):
    a = log_next(client)
    log_next(client)
    log_next(client)
    body = get(client, "/program").json()
    assert body["completed_sessions"] == 3
    assert body["position"]["seq"] == 3 and body["position"]["session_key"] == "B"
    assert body["position"]["wave_number"] == 2 and body["position"]["calibration_lifts"] == []
    assert [s["seq"] for s in body["recent_sessions"]] == [2, 1, 0]
    first = body["recent_sessions"][2]
    assert {k: first[k] for k in ("seq", "session_key", "block_key", "wave", "minimum", "status", "id")} == {
        "seq": 0, "session_key": "A", "block_key": "leader_1", "wave": 0, "minimum": False, "status": "done",
        "id": a["session"]["client_uuid"]}
    assert len(body["pending_proposals"]) == 4          # calibration proposals still undecided


def test_recent_sessions_capped_at_ten(client):
    for _ in range(12):
        log_next(client, only={"squat:work:3"})
    body = get(client, "/program").json()
    assert [s["seq"] for s in body["recent_sessions"]] == list(range(11, 1, -1))


def test_tm_history_and_filter(client):
    h = get(client, "/tm-history").json()["history"]
    assert [(r["lift"], r["tm"]) for r in h] == [("squat", 240.0), ("bench", 180.0), ("deadlift", 315.0), ("press", 105.0)]
    assert [r["id"] for r in h] == [1, 2, 3, 4]                     # numbered by the legacy view in tests/api_helpers
    assert h[0] == {"id": 1, "lift": "squat", "tm": 240.0, "effective_from_seq": 0, "set_at": None,
                    "source": "initial", "proposal_id": None}
    only = get(client, "/tm-history", params={"lift": "bench"}).json()["history"]
    assert [r["lift"] for r in only] == ["bench"]
    r = get(client, "/tm-history", params={"lift": "curl"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "unknown_lift"


# ---------------------------------------------------------------- GET /sessions/next, fresh database

def test_next_session_header(client):
    p = next_payload(client)
    assert (p["seq"], p["session_key"], p["title"], p["program_id"], p["units"]) == (0, "A", "Session A", "newborn_531", "lb")
    assert p["generated_at"] == "2026-11-26T18:00:00Z" and p["payload_version"] == 1
    assert p["block"] == {"key": "leader_1", "name": "Leader 1", "scheme": "leader", "label": "5's PRO", "wave": 0,
                          "wave_number": 1, "waves_in_block": 3, "macro_cycle": 0, "kind": "leader"}
    assert p["tms"] == {"squat": 240.0, "bench": 180.0}
    assert p["pending_proposal_count"] == 0
    assert p["plates"]["bar"] == 45.0
    assert p["plates"]["inventory"] == [{"plate": 45.0, "count": 6}, {"plate": 35.0, "count": 2}, {"plate": 25.0, "count": 4},
                                        {"plate": 15.0, "count": 2}, {"plate": 10.0, "count": 4}, {"plate": 5.0, "count": 4},
                                        {"plate": 2.5, "count": 4}, {"plate": 1.25, "count": 2}]
    assert [l["lift"] for l in p["lifts"]] == ["squat", "bench"]
    assert [(l["name"], l["tm"], l["step"]) for l in p["lifts"]] == [("Squat", 240.0, 5.0), ("Bench press", 180.0, 2.5)]


def test_next_session_squat_matches_plan(client):
    p = next_payload(client)
    sets = lift_sets(p, "squat")
    assert [s["slot"] for s in sets] == (
        ["squat:bar:1"] + [f"squat:warmup:{i}" for i in (1, 2, 3)] + [f"squat:work:{i}" for i in (1, 2, 3)]
        + [f"squat:supplemental:{i}" for i in range(1, 6)])
    assert weights(p, "squat") == [45, 95, 115, 145, 155, 180, 205, 155, 155, 155, 155, 155]
    assert work_weights(p, "squat") == [155, 180, 205]
    warm = {s["slot"]: s for s in sets if s["kind"] == "warmup"}
    assert warm["squat:warmup:2"]["weight"] == 115 and warm["squat:warmup:2"]["nominal_weight"] == 120
    assert warm["squat:warmup:2"]["plates"]["flags"] == ["adjusted"]
    assert warm["squat:warmup:1"]["exact_weight"] == 96 and warm["squat:warmup:1"]["weight"] == 95
    # LIFO plate moves, hand-counted (heaviest innermost): 0+1+1+2+1+3+3+4 = 15, plus 3 to strip 25+25+5 = 18 for the lift
    assert sum(s["plates"]["changes"] for s in sets) == 15
    assert cost_vector(p, "squat") == (15, 0, 5, 32)
    top = next(s for s in sets if s["slot"] == "squat:work:3")
    assert top["calibration"] is True and top["main"] is True and top["pct"] == 85 and top["reps"] == 5
    assert top["amrap"] is False and top["kind"] == "work" and top["n"] == 3 and top["reps_max"] is None
    assert top["exact_weight"] == 204.0 and top["nominal_weight"] == 205.0
    # per side 80 = 25+25+15+10+5, built on the 25+25+15+2.5 of the 180 set: 2.5 off, 10 and 5 on = 3 moves; no 35 needed
    assert top["plates"]["text"] == "25 + 25 + 15 + 10 + 5"
    assert top["plates"]["changes"] == 3 and top["plates"]["flags"] == []
    assert top["plates"]["per_side"] == [{"plate": 25.0, "count": 2}, {"plate": 15.0, "count": 1},
                                         {"plate": 10.0, "count": 1}, {"plate": 5.0, "count": 1}]
    assert top["plates"]["delta"] == [{"plate": 10.0, "count": 1}, {"plate": 5.0, "count": 1}, {"plate": 2.5, "count": -1}]
    assert top["plates"]["removed"] == [{"plate": 2.5, "count": 1}]
    assert top["plates"]["added"] == [{"plate": 10.0, "count": 1}, {"plate": 5.0, "count": 1}]
    bar = sets[0]
    assert bar["kind"] == "bar" and bar["pct"] is None and bar["reps"] == 5 and bar["plates"]["text"] == "bar"
    assert bar["calibration"] is False and bar["main"] is False
    assert [s["calibration"] for s in sets].count(True) == 1
    sup = [s for s in sets if s["kind"] == "supplemental"]
    assert all(s["pct"] == 65 and s["reps"] == 5 and not s["main"] for s in sup)


def test_next_session_squat_stacks_and_deltas(client):
    sets = lift_sets(next_payload(client), "squat")
    texts = [s["plates"]["text"] for s in sets]
    # with the 15s the whole lift stays on a 25 + 25 base from the 145 warm-up on (18 moves incl. the 3-plate strip)
    assert texts == ["bar", "25", "25 + 10", "25 + 25", "25 + 25 + 5", "25 + 25 + 15 + 2.5", "25 + 25 + 15 + 10 + 5"] + ["25 + 25 + 5"] * 5
    assert [s["plates"]["changes"] for s in sets] == [0, 1, 1, 2, 1, 3, 3, 4, 0, 0, 0, 0]
    d = {s["slot"]: s["plates"]["delta"] for s in sets}
    assert d["squat:work:1"] == [{"plate": 5.0, "count": 1}]
    assert d["squat:supplemental:2"] == []
    assert d["squat:work:3"] == [{"plate": 10.0, "count": 1}, {"plate": 5.0, "count": 1}, {"plate": 2.5, "count": -1}]
    moves = {s["slot"]: (s["plates"]["removed"], s["plates"]["added"]) for s in sets}
    assert moves["squat:warmup:3"] == ([{"plate": 10.0, "count": 1}], [{"plate": 25.0, "count": 1}])
    # back from 25+25+15+10+5 to 25+25+5: 5, 10 and 15 come off (outside in), then the 5 goes back on = 4 moves
    assert moves["squat:supplemental:1"] == ([{"plate": 15.0, "count": 1}, {"plate": 10.0, "count": 1}, {"plate": 5.0, "count": 1}],
                                             [{"plate": 5.0, "count": 1}])
    assert moves["squat:supplemental:2"] == ([], [])


def test_next_session_bench(client, program):
    p = next_payload(client)
    sets = lift_sets(p, "bench")
    assert sets[0]["kind"] == "warmup"                      # no empty-bar set for bench
    assert [s["nominal_weight"] for s in sets] == [72.5, 90, 107.5, 117.5, 135, 152.5] + [117.5] * 5
    assert [s["exact_weight"] for s in sets[:3]] == [72, 90, 108]
    # hand count (heaviest innermost): 15 | 25 | 25+5 | 25+10+1.25 | 25+10+10 | +5+2.5+1.25 | back to 25+10+1.25
    # = 1+2+1+3+2+3+5 = 17, plus 3 to strip the last 25+10+1.25 = 20 for the lift
    assert sum(s["plates"]["changes"] for s in sets) == 17
    assert cost_vector(p, "bench") == (17, 0, 10, 31)
    assert work_weights(p, "bench") == [117.5, 135, 152.5]
    assert next(s for s in sets if s["slot"] == "bench:work:3")["calibration"] is True
    assert_payload_invariants(p, program)


def test_next_session_accessories(client):
    acc = {a["key"]: a for a in next_payload(client)["accessories"]}
    assert list(acc) == ["face_pull", "one_arm_row", "lateral_raise"]
    fp = acc["face_pull"]
    assert (fp["name"], fp["sets"], fp["reps"], fp["reps_max"], fp["per_side"], fp["equipment"]) == \
        ("Pulley face pull", 5, 12, 15, False, "pulley")
    assert fp["slots"] == [f"face_pull:{i}" for i in range(1, 6)]
    # no pulley with the squat (Edward, 2026-11-26): the face pull supersets with the bench FSL, the row with the squat FSL
    assert fp["pairs_with"] == {"lift": "bench", "kind": "supplemental"} and fp["alternatives"] == []
    assert acc["one_arm_row"]["pairs_with"] == {"lift": "squat", "kind": "supplemental"}
    assert acc["one_arm_row"]["slots"] == [f"one_arm_row:{i}" for i in range(1, 6)] and acc["one_arm_row"]["per_side"] is True
    assert (acc["one_arm_row"]["reps"], acc["one_arm_row"]["reps_max"]) == (10, 12)
    assert acc["lateral_raise"]["slots"] == [f"lateral_raise:{i}" for i in range(1, 4)]
    assert (acc["lateral_raise"]["reps"], acc["lateral_raise"]["reps_max"]) == (15, 20)
    assert all("weight" not in a for a in acc.values())
    assert acc["one_arm_row"]["equipment"] == "powerblock" and "5-50 lb per hand" in acc["one_arm_row"]["equipment_note"]
    assert fp["equipment_note"] == ""


def test_next_session_b_accessories_and_alternative(client):
    log_next(client)
    p = next_payload(client)
    assert p["session_key"] == "B" and [l["lift"] for l in p["lifts"]] == ["deadlift", "press"]
    acc = {a["key"]: a for a in p["accessories"]}
    assert list(acc) == ["curl", "chin_up", "triceps_pushdown"]
    assert acc["chin_up"]["alternatives"] == ["One-arm pulley pulldown"]
    assert acc["chin_up"]["pairs_with"] == {"lift": "press", "kind": "supplemental"}
    assert acc["curl"]["pairs_with"] == {"lift": "deadlift", "kind": "supplemental"}


def test_next_session_deadlift_and_press_costs(client, program):
    log_next(client)
    p = next_payload(client)
    assert weights(p, "deadlift") == [45, 125, 155, 185, 205, 235, 270] + [205] * 5
    assert [s["plates"]["text"] for s in lift_sets(p, "deadlift")][:7] == [
        "bar", "25 + 15", "45 + 10", "45 + 25", "45 + 25 + 10", "45 + 25 + 25", "45 + 25 + 25 + 15 + 2.5"]
    # hand count: 0+2+4+2+1+2+2 = 13, back to 45+25+10 for the 205 sets = +4 -> 17 (+3 strip = 20); the 125 no longer needs a 35
    assert [s["plates"]["changes"] for s in lift_sets(p, "deadlift")] == [0, 2, 4, 2, 1, 2, 2, 4, 0, 0, 0, 0]
    assert cost_vector(p, "deadlift") == (17, 0, 10, 32)
    assert work_weights(p, "press") == [67.5, 80, 90]
    assert cost_vector(p, "press") == (14, 0, 5, 20)
    assert_payload_invariants(p, program)


def test_payload_invariants_fresh(client, program):
    assert_payload_invariants(next_payload(client), program)


def test_payload_hash_is_content_addressed(client, clock_box):
    p1 = next_payload(client)
    assert p1["payload_hash"] == payload_hash(p1) and len(p1["payload_hash"]) == 64
    clock_box[0] = clock_box[0].replace(hour=19)
    p2 = next_payload(client)
    assert p2["generated_at"] != p1["generated_at"] and p2["payload_hash"] == p1["payload_hash"]
    tampered = dict(p1, seq=5)
    assert payload_hash(tampered) != p1["payload_hash"]


def test_payload_etag_and_304(client):
    r = get(client, "/sessions/next")
    etag = r.headers["etag"]
    assert etag == f'"{r.json()["payload_hash"]}"'
    r2 = get(client, "/sessions/next", headers={"If-None-Match": etag})
    assert r2.status_code == 304 and r2.content == b""
    assert get(client, "/sessions/next", headers={"If-None-Match": '"stale"'}).status_code == 200
    log_next(client)
    assert get(client, "/sessions/next", headers={"If-None-Match": etag}).status_code == 200


def test_payload_hash_changes_when_tm_changes(client):
    h0 = next_payload(client)["payload_hash"]
    log_next(client, overrides={"squat:work:3": 8, "bench:work:3": 8})
    log_next(client)
    h2 = next_payload(client)["payload_hash"]
    accept_all_pending(client)
    h3 = next_payload(client)
    assert len({h0, h2, h3["payload_hash"]}) == 3
    assert h3["pending_proposal_count"] == 0


def test_next_session_does_not_write(client, db):
    before = [db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("sessions", "set_logs", "tm_proposals", "tm_history", "events")]
    next_payload(client)
    get(client, "/program")
    get(client, "/state")
    get(client, "/history")
    after = [db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("sessions", "set_logs", "tm_proposals", "tm_history", "events")]
    assert before == after


@pytest.mark.parametrize("path", ["/sessions/next", "/program", "/tm-proposals", "/tm-history", "/health"])
def test_get_endpoints_are_json(client, path):
    r = get(client, path)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/json")
