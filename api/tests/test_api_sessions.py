"""Chunk 3: POST /sessions, idempotency, ordering, validation and proposal derivation (plan 7.3)."""
import copy
import json
import threading

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.api_helpers import (
    build_body, decide, get, lift_sets, log_next, new_uuid, next_payload, post, top_slot,
)

CAL = {"squat:work:3": (205.0, 6), "bench:work:3": (152.5, 6)}


def count(db, table):
    return db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]


def err(r, status, code):
    assert r.status_code == status, r.text
    assert r.json()["detail"]["code"] == code
    return r.json()["detail"]


def first_session(client, **kw):
    body = build_body(next_payload(client), overrides=CAL, **kw)
    return body, post(client, "/sessions", body)


# ---------------------------------------------------------------- the happy path

def test_log_first_session_derives_calibration_proposals(client, db):
    body, r = first_session(client)
    assert r.status_code == 201
    out = r.json()
    assert out["duplicate"] is False
    s = out["session"]
    assert (s["id"], s["seq"], s["session_key"], s["client_uuid"], s["minimum"]) == (
        body["client_uuid"], 0, "A", body["client_uuid"], False)
    assert s["sets_logged"] == len(body["sets"]) == 12 + 11 + 5 + 5 + 3
    assert s["performed_at"] == "2026-11-26T18:02:11Z"
    assert out["next"] == {"seq": 1, "session_key": "B"}
    props = out["new_proposals"]
    assert [(p["lift"], p["current_tm"], p["proposed_tm"], p["reason"], p["trigger_seq"], p["status"]) for p in props] == [
        ("squat", 240.0, 220.0, "calibration", 0, "pending"), ("bench", 180.0, 165.0, "calibration", 0, "pending")]
    assert props[0]["detail"] == {"weight": 205.0, "reps": 6, "rir": 2, "e1rm": 259.67, "raw_tm": 220.72, "lo": 215.0,
                                  "hi": 260.0, "clamped": False}
    assert props[1]["detail"]["e1rm"] == 193.17 and props[1]["detail"]["lo"] == 162.5
    assert props[0]["created_at"].startswith("2026-11-26T18:00:") and props[0]["decided_at"] is None   # the session's end time
    assert count(db, "sessions") == 1 and count(db, "tm_proposals") == 2


def test_stored_rows_are_derived_from_the_prescription(client, db):
    body, _ = first_session(client)
    row = db.execute("SELECT * FROM sessions").fetchone()
    assert (row["id"], row["seq"], row["session_key"], row["macro_cycle"], row["block_key"], row["wave"], row["minimum"],
            row["note"], row["ended"], row["deleted"]) == (body["client_uuid"], 0, "A", 0, "leader_1", 0, 0, None, 1, 0)
    assert json.loads(row["tms_json"]) == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    top = db.execute("SELECT * FROM set_logs WHERE slot = 'squat:work:3'").fetchone()
    assert (top["exercise"], top["kind"], top["n"], top["pct"], top["tm"], top["prescribed_weight"], top["weight"],
            top["reps"], top["amrap"], top["calibration"]) == ("squat", "work", 3, 85, 240.0, 205.0, 205.0, 6, 0, 1)
    acc = db.execute("SELECT * FROM set_logs WHERE slot = 'face_pull:2'").fetchone()
    assert (acc["exercise"], acc["kind"], acc["n"], acc["pct"], acc["tm"], acc["weight"], acc["reps"]) == \
        ("face_pull", "accessory", 2, None, None, None, 12)
    ords = [r["ord"] for r in db.execute("SELECT ord FROM set_logs ORDER BY ord")]
    assert ords == sorted(ords) and len(set(ords)) == len(ords)
    assert db.execute("SELECT ord FROM set_logs WHERE slot = 'squat:bar:1'").fetchone()[0] == 0
    assert db.execute("SELECT kind FROM set_logs WHERE ord = (SELECT MAX(ord) FROM set_logs)").fetchone()[0] == "accessory"
    assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == len(body["sets"]) + 2     # started, sets, ended


def test_only_some_sets_logged_is_fine(client):
    r = post(client, "/sessions", build_body(next_payload(client), only={"squat:work:3", "face_pull:1"}))
    assert r.status_code == 201 and r.json()["session"]["sets_logged"] == 2


def test_empty_session_counts(client):
    r = post(client, "/sessions", build_body(next_payload(client), only=set()))
    assert r.status_code == 201 and r.json()["new_proposals"] == []
    assert get(client, "/program").json()["completed_sessions"] == 1


def test_omitted_seq_logs_at_next_position(client):
    log_next(client)
    body = build_body(next_payload(client))
    del body["seq"]
    out = post(client, "/sessions", body).json()
    assert out["session"]["seq"] == 1 and out["next"] == {"seq": 2, "session_key": "A"}
    body = build_body(next_payload(client), seq=None)
    assert post(client, "/sessions", body).json()["session"]["seq"] == 2


def test_minimum_session_still_advances(client, db):
    p = next_payload(client)
    main = {s["slot"] for l in p["lifts"] for s in l["sets"] if s["main"]}
    body = build_body(p, only=main, minimum=True, note="rough day", overrides=CAL)
    r = post(client, "/sessions", body)
    assert r.status_code == 201 and r.json()["session"]["minimum"] is True
    assert r.json()["session"]["sets_logged"] == 6
    assert [x["lift"] for x in r.json()["new_proposals"]] == ["squat", "bench"]     # main sets are enough
    row = db.execute("SELECT minimum, note FROM sessions").fetchone()
    assert (row["minimum"], row["note"]) == (1, "rough day")
    assert get(client, "/program").json()["position"]["seq"] == 1


def test_session_b_proposals_include_clamp(client):
    first_session(client)
    body = build_body(next_payload(client), overrides={"deadlift:work:3": (260.0, 5), "press:work:3": (90.0, 7)})
    out = post(client, "/sessions", body).json()
    got = {p["lift"]: p for p in out["new_proposals"]}
    assert (got["deadlift"]["proposed_tm"], got["deadlift"]["detail"]["clamped"]) == (285.0, True)
    assert got["press"]["proposed_tm"] == 100.0
    assert out["next"] == {"seq": 2, "session_key": "A"}


def test_logged_weight_not_prescribed_weight_drives_proposal(client):
    body = build_body(next_payload(client), overrides={"squat:work:3": (215.0, 6)})
    sq = next(s for s in body["sets"] if s["slot"] == "squat:work:3")
    sq["prescribed_weight"] = 205.0
    p = post(client, "/sessions", body).json()["new_proposals"]
    assert [(x["lift"], x["proposed_tm"], x["detail"]["weight"]) for x in p if x["lift"] == "squat"] == [("squat", 230.0, 215.0)]


@pytest.mark.parametrize("reps,expected", [(4, 215.0), (5, 215.0), (10, 245.0), (12, 255.0), (14, 260.0), (20, 260.0)])
def test_squat_calibration_table_through_api(client, reps, expected):
    body = build_body(next_payload(client), overrides={"squat:work:3": (205.0, reps)})
    out = post(client, "/sessions", body).json()
    assert [(p["lift"], p["proposed_tm"]) for p in out["new_proposals"] if p["lift"] == "squat"] == [("squat", expected)]


def test_no_proposal_when_top_set_not_logged(client):
    """Never substitute an earlier set for the calibration set."""
    body = build_body(next_payload(client), only={"squat:work:1", "squat:work:2", "bench:work:2"},
                      overrides={"squat:work:2": (180.0, 15)})
    assert post(client, "/sessions", body).json()["new_proposals"] == []


def test_top_set_without_weight_derives_from_the_prescribed_weight(client, db):
    """Spec: a main-lift top set logged with a null or 0 weight uses the prescribed weight for derivation."""
    body = build_body(next_payload(client))
    for s in body["sets"]:
        if s["slot"] == "squat:work:3":
            s["weight"], s["reps"] = None, 10          # prescribed 205 x 10 -> 245
        if s["slot"] == "bench:work:3":
            s["weight"], s["reps"] = 0, 9              # prescribed 152.5 x 9 -> 177.5
    p = post(client, "/sessions", body).json()["new_proposals"]
    assert [(x["lift"], x["proposed_tm"], x["detail"]["weight"]) for x in p] == [
        ("squat", 245.0, 205.0), ("bench", 177.5, 152.5)]
    # the log itself is stored as sent: the missing weight is not invented
    assert db.execute("SELECT weight FROM set_logs WHERE slot = 'squat:work:3'").fetchone()[0] is None
    assert db.execute("SELECT weight FROM set_logs WHERE slot = 'bench:work:3'").fetchone()[0] == 0


def test_missing_weight_on_a_lower_set_derives_nothing(client):
    body = build_body(next_payload(client), only={"squat:work:2", "bench:work:2"})
    for s in body["sets"]:
        s["weight"], s["reps"] = None, 15
    assert post(client, "/sessions", body).json()["new_proposals"] == []


def test_calibration_equal_to_tm_makes_no_proposal(client):
    """205 x 9 -> e1RM (11 reps) 280.2, 85% = 238.2, rounds to 240 = the current TM: nothing to propose for squat."""
    body = build_body(next_payload(client), overrides={"squat:work:3": (205.0, 9)})
    out = post(client, "/sessions", body).json()
    assert [p["lift"] for p in out["new_proposals"]] == ["bench"]        # bench still got its default 5 reps


def test_second_calibration_session_session_index_two_has_none(client):
    first_session(client)
    log_next(client)
    out = log_next(client, overrides={"squat:work:3": (205.0, 20)})
    assert out["session"]["seq"] == 2 and out["new_proposals"] == []


def test_note_is_stored(client, db):
    p = next_payload(client)
    body = build_body(p, only=set(), performed_at="2026-11-26T10:02:11-08:00", note="felt good")
    out = post(client, "/sessions", body).json()
    assert out["session"]["performed_at"] == "2026-11-26T18:02:11Z"
    assert db.execute("SELECT note FROM sessions WHERE seq = 0").fetchone()[0] == "felt good"


# ---------------------------------------------------------------- idempotency and ordering

def test_replay_returns_stored_body(client, db):
    body, first = first_session(client)
    again = post(client, "/sessions", body)
    assert again.status_code == 200
    assert again.json() == {**first.json(), "duplicate": True}
    assert count(db, "sessions") == 1 and count(db, "tm_proposals") == 2 and count(db, "events") == len(body["sets"]) + 2
    third = post(client, "/sessions", body)
    assert third.status_code == 200 and third.json() == again.json()


def test_same_id_with_different_contents_is_refused_and_changes_nothing(client, db):
    body, first = first_session(client)
    other = copy.deepcopy(body)
    other["note"] = "different"
    other["seq"] = 0
    other["session_key"] = "B"
    r = post(client, "/sessions", other)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "uuid_reuse"
    assert count(db, "set_logs") == first.json()["session"]["sets_logged"] and count(db, "events") == len(body["sets"]) + 2


def test_replay_after_later_sessions_still_returns_original(client, db):
    body, first = first_session(client)
    log_next(client)
    log_next(client)
    r = post(client, "/sessions", body)
    assert r.status_code == 200 and r.json()["session"] == first.json()["session"]
    assert r.json()["next"] == first.json()["next"]
    assert count(db, "sessions") == 3


def test_uuid_case_is_canonicalised(client):
    body = build_body(next_payload(client), only=set(), uuid="2F0C1C7E-6C1E-4D0B-9B0E-3D8B5A1F7A10")
    first = post(client, "/sessions", body).json()
    assert first["session"]["client_uuid"] == "2f0c1c7e-6c1e-4d0b-9b0e-3d8b5a1f7a10"
    body["client_uuid"] = body["client_uuid"].lower()
    r = post(client, "/sessions", body)
    assert r.status_code == 200 and r.json()["duplicate"] is True


def test_an_event_id_used_for_two_different_events_is_refused(client):
    first_session(client)
    shared = new_uuid()
    pid, other = [p["id"] for p in get(client, "/tm-proposals").json()["proposals"]]
    assert decide(client, pid, uuid=shared).status_code == 200
    r = decide(client, other, uuid=shared)
    err(r, 409, "uuid_reuse")


def test_a_second_session_at_a_logged_seq_is_kept_not_lost(client, db):
    first = build_body(next_payload(client))
    log_next(client)
    r = post(client, "/sessions", dict(first, client_uuid=new_uuid()))      # another id for seq 0: a real second session
    assert r.status_code == 201
    assert count(db, "sessions") == 2 and db.execute("SELECT COUNT(*) FROM sessions WHERE seq = 0").fetchone()[0] == 2
    assert get(client, "/sessions/next").json()["seq"] == 1


def test_seq_gap(client):
    log_next(client)
    d = err(post(client, "/sessions", build_body(next_payload(client), seq=2)), 409, "seq_gap")
    assert d["expected_seq"] == 1


def test_out_of_order_replay_is_safe(client, db):
    """B (seq 1) arrives before A (seq 0): refused, then lands once A is in; replays of both are harmless."""
    p0 = next_payload(client)
    a = build_body(p0, overrides=CAL)
    b_source = build_body(p0, seq=1)                       # shape only; B needs its own prescription, so fetch after A
    r = post(client, "/sessions", {**b_source, "session_key": "B"})
    err(r, 409, "seq_gap")
    assert count(db, "sessions") == 0 and count(db, "events") == 0
    assert post(client, "/sessions", a).status_code == 201
    b = build_body(next_payload(client))
    assert post(client, "/sessions", b).status_code == 201
    assert post(client, "/sessions", a).status_code == 200
    assert post(client, "/sessions", b).status_code == 200
    assert [r["seq"] for r in db.execute("SELECT seq FROM sessions ORDER BY seq")] == [0, 1]


def test_rejected_write_does_not_burn_the_uuid(client):
    u = new_uuid()
    p = next_payload(client)
    bad = build_body(p, seq=3, uuid=u, only=set())
    err(post(client, "/sessions", bad), 409, "seq_gap")
    good = build_body(p, uuid=u, only=set())
    assert post(client, "/sessions", good).status_code == 201


def test_session_mismatch(client, db):
    body = build_body(next_payload(client))
    body["session_key"] = "B"
    d = err(post(client, "/sessions", body), 422, "session_mismatch")
    assert d["expected_session_key"] == "A"
    assert count(db, "sessions") == 0


def test_unknown_slot(client, db):
    body = build_body(next_payload(client), only={"squat:work:3"})
    body["sets"].append({"slot": "squat:work:9", "weight": 205, "reps": 5})
    d = err(post(client, "/sessions", body), 422, "unknown_slot")
    assert d["slot"] == "squat:work:9"
    assert count(db, "sessions") == 0 and count(db, "set_logs") == 0


@pytest.mark.parametrize("slot", ["face_pull:6", "face_pull:0", "curl:1", "deadlift:work:1", "squat:amrap:1",
                                  "squat:bar:2", "squat:supplemental:6", "lateral_raise:4", "bogus"])
def test_unknown_slots_are_rejected_strictly(client, slot):
    body = build_body(next_payload(client), only=set())
    body["sets"].append({"slot": slot, "weight": 10, "reps": 5})
    err(post(client, "/sessions", body), 422, "unknown_slot")


def test_duplicate_slot(client, db):
    body = build_body(next_payload(client), only={"squat:work:3"})
    body["sets"].append(dict(body["sets"][0]))
    d = err(post(client, "/sessions", body), 422, "duplicate_slot")
    assert d["slot"] == "squat:work:3"
    assert count(db, "sessions") == 0


def test_amrap_slot_only_exists_in_anchor_blocks(client):
    body = build_body(next_payload(client), only=set())
    body["sets"].append({"slot": "squat:amrap:1", "weight": 205, "reps": 9})
    err(post(client, "/sessions", body), 422, "unknown_slot")


# Shape validation of the old whole-session body is gone with POST /sessions; the event payload models are covered by
# test_events_api.py (test_malformed_events_are_rejected_individually).


def test_boundary_values_accepted(client):
    body = build_body(next_payload(client), only={"squat:work:3", "squat:work:2", "squat:work:1"})
    body["sets"][0].update(reps=0, weight=0)
    body["sets"][1].update(reps=200, weight=1500)
    assert post(client, "/sessions", body).status_code == 201


def test_two_hundred_sets_limit(client):
    body = build_body(next_payload(client), only=set())
    body["sets"] = [{"slot": "squat:work:3", "weight": 1, "reps": 1}] * 200
    err(post(client, "/sessions", body), 422, "duplicate_slot")          # passes the size limit, then fails on content


# ---------------------------------------------------------------- concurrency and atomicity

def test_twenty_concurrent_identical_batches_log_once(client, db):
    from tests.api_helpers import event
    sid = new_uuid()
    batch = [event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid),
             event("set_logged", {"slot": "squat:work:3", "reps": 6, "weight": 205.0}, session_id=sid),
             event("session_ended", {}, session_id=sid)]
    barrier = threading.Barrier(20)
    results = []

    def go():
        barrier.wait()
        results.append(client.post("/api/v2/events", json={"events": batch}).json()["results"])

    threads = [threading.Thread(target=go) for _ in range(20)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    flat = [r["status"] for res in results for r in res]
    assert flat.count("accepted") == 3 and flat.count("duplicate") == 57
    assert count(db, "sessions") == 1 and count(db, "tm_proposals") == 1 and count(db, "events") == 3


def test_concurrent_distinct_sessions_at_the_same_seq_are_all_kept(client, db):
    from tests.api_helpers import event
    batches = [[event("session_started", {"seq": 0, "session_key": "A"}, session_id=new_uuid())] for _ in range(10)]
    barrier = threading.Barrier(10)
    results = []

    def go(b):
        barrier.wait()
        results.append(client.post("/api/v2/events", json={"events": b}).json()["results"][0])

    threads = [threading.Thread(target=go, args=(b,)) for b in batches]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert [r["status"] for r in results] == ["accepted"] * 10
    assert sum("warning" in r for r in results) == 9                      # all but the first are flagged seq_taken
    assert count(db, "sessions") == 10 and db.execute("SELECT MAX(seq) FROM sessions").fetchone()[0] == 0


def test_failure_mid_write_rolls_everything_back(db_path, clock_box, monkeypatch, db):
    app = create_app(db_path=db_path, clock=lambda: clock_box[0])
    with TestClient(app, raise_server_exceptions=False) as c:
        import app.events.store as store
        real = store.write_projection
        monkeypatch.setattr(store, "write_projection", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
        body = build_body(next_payload(c), overrides=CAL)
        from tests.api_helpers import event
        raw = c.post("/api/v2/events", json={"events": [event("session_started", {"seq": 0, "session_key": "A"},
                                                             session_id=body["client_uuid"])]})
        assert raw.status_code == 500
        assert count(db, "sessions") == 0 and count(db, "set_logs") == 0 and count(db, "events") == 0
        monkeypatch.setattr(store, "write_projection", real)
        r = post(c, "/sessions", body)
        assert r.status_code == 201 and len(r.json()["new_proposals"]) == 2


def test_pending_proposals_accumulate_across_lifts(client):
    first_session(client)
    post(client, "/sessions", build_body(next_payload(client), overrides={"deadlift:work:3": (270.0, 6)}))
    pend = get(client, "/tm-proposals").json()["proposals"]
    assert [p["lift"] for p in pend] == ["squat", "bench", "deadlift", "press"]
    assert [p["id"] for p in pend] == [1, 2, 3, 4]
