"""ADR 0002: every event type through POST /events, plus the reads that project them."""
import json
import sqlite3

import pytest

from tests.api_helpers import PREFIX, event, new_uuid, post_events, raw_get as get, tick
from tests.event_helpers import (accessory_events, decide_event, detail, do_session, one, pending, send, set_events,
                                 start, state)


# ------------------------------------------------------------------------------------------ envelope and idempotency

def test_batch_result_shape_and_cursor(client):
    sid, _ = start(client)
    body = post_events(client, [event("set_skipped", {"slot": "squat:bar:1"}, session_id=sid)])
    assert set(body) == {"results", "counts", "cursor", "pending_proposal_count"}
    assert body["counts"] == {"accepted": 1, "duplicate": 0, "rejected": 0, "retry": 0}
    assert body["cursor"] == 2 and state(client)["server"]["cursor"] == 2


def test_replay_is_a_duplicate_and_changes_nothing(client, db):
    sid = new_uuid()
    e = event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid)
    assert one(client, e)["status"] == "accepted"
    again = post_events(client, [e, e])
    assert [r["status"] for r in again["results"]] == ["duplicate", "duplicate"]
    assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 1


def test_same_id_different_content_is_rejected(client):
    sid = new_uuid()
    e = event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid)
    one(client, e)
    other = {**e, "payload": {"seq": 0, "session_key": "B"}}
    r = one(client, other)
    assert (r["status"], r["code"]) == ("rejected", "uuid_reuse")


def test_event_stored_with_device_and_server_time(client, db, clock_box):
    sid = new_uuid()
    one(client, event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid, at="2026-11-30T17:00:00.123456+00:00"))
    row = db.execute("SELECT * FROM events").fetchone()
    assert row["device_time"] == "2026-11-30T17:00:00.123Z" and row["received_at"] == "2026-11-26T18:00:00Z"
    assert row["session_id"] == sid and json.loads(row["payload_json"]) == {"seq": 0, "session_key": "A"}


@pytest.mark.parametrize("ev,fragment", [
    ({"type": "nope", "payload": {}}, "unknown event type"),
    ({"type": "set_logged", "payload": {"slot": "x", "reps": 5}}, "needs a session_id"),
    ({"type": "settings_changed", "session_id": new_uuid(), "payload": {"changes": {"rest_buzz": True}}}, "not tied to a session"),
    ({"type": "session_started", "session_id": new_uuid(), "payload": {"seq": 0, "session_key": "A", "extra": 1}}, "extra"),
    ({"type": "set_logged", "session_id": new_uuid(), "payload": {"slot": "x", "reps": -1}}, "reps"),
    ({"type": "set_logged", "session_id": new_uuid(), "payload": {"slot": "x", "reps": 5, "weight": 99999}}, "weight"),
    ({"type": "set_corrected", "session_id": new_uuid(), "payload": {"slot": "x"}}, "reps and/or weight"),
    ({"type": "settings_changed", "payload": {"changes": {}}}, "no settings"),
    ({"type": "settings_changed", "payload": {"changes": {"rest_targets": {"nap": 5}}}}, "rest_targets"),
    ({"type": "tm_proposal_decided", "payload": {"proposal": "p", "decision": "accept"}}, "accept needs tm"),
    ({"type": "tm_proposal_decided", "payload": {"proposal": "p", "decision": "hold", "tm": 200}}, "only allowed"),
    ({"type": "accessory_added", "session_id": new_uuid(), "payload": {"key": "Bad Key", "name": "x", "sets": 1, "reps": 1}}, "key"),
])
def test_malformed_events_are_rejected_individually(client, ev, fragment):
    good = event("session_started", {"seq": 0, "session_key": "A"}, session_id=new_uuid())
    bad = {"id": new_uuid(), "at": tick(), **ev}
    res = send(client, bad, good)
    assert res[0]["status"] == "rejected" and res[0]["code"] == "invalid_event" and fragment in res[0]["message"]
    assert res[1]["status"] == "accepted"          # one bad event never sinks the batch


def test_bad_time_and_garbage_are_rejected_not_500(client):
    res = send(client, {"id": new_uuid(), "type": "settings_changed", "at": "1850-01-01T00:00:00Z",
                        "payload": {"changes": {"rest_buzz": True}}}, "not an object", {"id": "nope"})
    assert [r["status"] for r in res] == ["rejected"] * 3
    assert client.post(PREFIX + "/events", json={"events": "x"}).status_code == 422
    assert client.post(PREFIX + "/events", json={"events": [{}] * 501}).status_code == 422


def test_wrong_program_is_rejected(client):
    e = event("session_started", {"seq": 0, "session_key": "A"}, session_id=new_uuid())
    r = one(client, {**e, "program_id": "other"})
    assert (r["status"], r["code"]) == ("rejected", "wrong_program")
    assert one(client, {**event("session_started", {"seq": 0, "session_key": "A"}, session_id=new_uuid()),
                        "program_id": "newborn_531"})["status"] == "accepted"


# ------------------------------------------------------------------------------------------ session_started

def test_session_started_checks(client):
    s1 = new_uuid()
    one(client, event("session_started", {"seq": 0, "session_key": "A"}, session_id=s1))
    r = one(client, event("session_started", {"seq": 1, "session_key": "A"}, session_id=new_uuid()))
    assert (r["status"], r["code"], r["expected_session_key"]) == ("rejected", "session_mismatch", "B")
    r = one(client, event("session_started", {"seq": 1, "session_key": "Z"}, session_id=new_uuid()))
    assert (r["status"], r["code"]) == ("rejected", "unknown_session_key")
    r = one(client, event("session_started", {"seq": 1, "session_key": "B"}, session_id=s1))
    assert (r["status"], r["code"]) == ("rejected", "session_exists")
    r = one(client, event("session_started", {"seq": 0, "session_key": "A"}, session_id=new_uuid()))
    assert r["status"] == "accepted" and r["warning"]["code"] == "seq_taken"       # kept, never lost
    assert len(get(client, "/history").json()["sessions"]) == 2


def test_not_yet_due_session_is_retryable_never_permanent(client):
    s2 = new_uuid()
    e2 = event("session_started", {"seq": 1, "session_key": "B"}, session_id=s2)
    r = one(client, e2)
    assert (r["status"], r["code"], r["expected_seq"]) == ("retry", "seq_gap", 0)
    assert client.get(PREFIX + "/events").json()["events"] == []           # nothing stored
    one(client, event("session_started", {"seq": 0, "session_key": "A"}, session_id=new_uuid()))
    assert one(client, e2)["status"] == "accepted"                          # the same event id works on the retry


def test_out_of_order_batch_lands_in_one_request(client):
    s1, s2 = new_uuid(), new_uuid()
    batch = [event("set_logged", {"slot": "deadlift:bar:1", "reps": 5, "weight": 45}, session_id=s2),
             event("session_started", {"seq": 1, "session_key": "B"}, session_id=s2),
             event("session_started", {"seq": 0, "session_key": "A"}, session_id=s1)]
    assert [r["status"] for r in send(client, *batch)] == ["accepted"] * 3      # the retry loop reorders them
    res = send(client, *batch)
    assert [r["status"] for r in res] == ["duplicate"] * 3


def test_state_after_start_shows_session_in_progress(client):
    sid, nxt = start(client)
    st = state(client)
    assert st["current_session"]["id"] == sid and st["current_session"]["status"] == "in_progress"
    assert st["next_session"]["in_progress"] is True and st["next_session"]["session_id"] == sid
    assert st["next_session"]["seq"] == 0 and st["completed_sessions"] == 0


# ------------------------------------------------------------------------------------------ set events

def test_set_logged_and_unknown_slots(client):
    sid, nxt = start(client)
    ok = one(client, event("set_logged", {"slot": "squat:work:1", "reps": 5, "weight": 155}, session_id=sid))
    assert ok["status"] == "accepted"
    r = one(client, event("set_logged", {"slot": "squat:nope:9", "reps": 5}, session_id=sid))
    assert (r["status"], r["code"], r["slot"]) == ("rejected", "unknown_slot", "squat:nope:9")
    r = one(client, event("set_logged", {"slot": "deadlift:work:1", "reps": 5}, session_id=sid))     # session B's lift
    assert r["code"] == "unknown_slot"
    r = one(client, event("set_logged", {"slot": "squat:work:1", "reps": 5}, session_id=new_uuid()))
    assert (r["status"], r["code"]) == ("retry", "unknown_session")
    d = detail(client, sid)
    log = next(s for s in d["prescription"]["lifts"][0]["sets"] if s["slot"] == "squat:work:1")["log"]
    assert (log["status"], log["weight"], log["reps"]) == ("logged", 155.0, 5)


def test_set_corrected_replaces_fields_and_rederives_the_proposal(client):
    sid, nxt = do_session(client, calibration_extra=5)               # squat 85% x10 -> calibration proposal
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    assert squat["detail"]["reps"] == 10
    top = [s["slot"] for s in nxt["lifts"][0]["sets"] if s["main"]][-1]
    r = one(client, event("set_corrected", {"slot": top, "reps": 12}, session_id=sid))
    assert r["status"] == "accepted"
    squat2 = next(p for p in pending(client) if p["lift"] == "squat")
    assert squat2["id"] == squat["id"] and squat2["detail"]["reps"] == 12 and squat2["proposed_tm"] > squat["proposed_tm"]
    one(client, event("set_corrected", {"slot": top, "weight": None}, session_id=sid))      # weight cleared, reps kept
    log = next(s for s in detail(client, sid)["prescription"]["lifts"][0]["sets"] if s["slot"] == top)["log"]
    assert log["weight"] is None and log["reps"] == 12


def test_skip_and_unskip(client):
    sid, nxt = start(client)
    top = [s["slot"] for s in nxt["lifts"][0]["sets"] if s["main"]][-1]
    send(client, *set_events(sid, nxt, calibration_extra=5))
    assert one(client, event("session_ended", {}, session_id=sid))["status"] == "accepted"
    assert any(p["lift"] == "squat" for p in pending(client))
    one(client, event("set_skipped", {"slot": top, "reason": "shoulder"}, session_id=sid))
    log = next(s for s in detail(client, sid)["prescription"]["lifts"][0]["sets"] if s["slot"] == top)["log"]
    assert log["status"] == "skipped" and log["skip_reason"] == "shoulder"
    assert not any(p["lift"] == "squat" for p in pending(client))            # a skipped top set proposes nothing
    one(client, event("set_unskipped", {"slot": top}, session_id=sid))
    assert any(p["lift"] == "squat" for p in pending(client))                # the logged value is still there


def test_skip_after_log_on_an_open_session_keeps_the_numbers_and_unskip_restores(client, db):
    sid, nxt = start(client)
    slot = nxt["lifts"][0]["sets"][0]["slot"]
    one(client, event("set_logged", {"slot": slot, "reps": 5, "weight": 100}, session_id=sid))
    assert one(client, event("set_skipped", {"slot": slot}, session_id=sid))["status"] == "accepted"
    row = db.execute("SELECT * FROM set_logs WHERE slot = ?", (slot,)).fetchone()
    assert (row["skipped"], row["reps"], row["weight"]) == (1, 5, 100.0)
    one(client, event("set_unskipped", {"slot": slot}, session_id=sid))
    assert db.execute("SELECT skipped FROM set_logs WHERE slot = ?", (slot,)).fetchone()["skipped"] == 0


def test_set_cleared_returns_the_set_to_pending_and_logging_again_restores_it(client, db):
    sid, nxt = start(client)
    slot = nxt["lifts"][0]["sets"][0]["slot"]
    one(client, event("set_logged", {"slot": slot, "reps": 5, "weight": 100}, session_id=sid))
    assert db.execute("SELECT COUNT(*) c FROM set_logs WHERE slot = ?", (slot,)).fetchone()["c"] == 1
    assert one(client, event("set_cleared", {"slot": slot}, session_id=sid))["status"] == "accepted"
    assert db.execute("SELECT COUNT(*) c FROM set_logs WHERE slot = ?", (slot,)).fetchone()["c"] == 0
    log = next(s for s in detail(client, sid)["prescription"]["lifts"][0]["sets"] if s["slot"] == slot)["log"]
    assert not log or (log.get("status") in (None, "unlogged") and log.get("reps") is None)
    one(client, event("set_logged", {"slot": slot, "reps": 6, "weight": 100}, session_id=sid))
    assert db.execute("SELECT reps FROM set_logs WHERE slot = ?", (slot,)).fetchone()["reps"] == 6
    # a skipped set cleared is pending too, and clearing a never-logged slot changes nothing
    one(client, event("set_skipped", {"slot": slot}, session_id=sid))
    one(client, event("set_cleared", {"slot": slot}, session_id=sid))
    assert db.execute("SELECT COUNT(*) c FROM set_logs WHERE slot = ?", (slot,)).fetchone()["c"] == 0
    r = one(client, event("set_cleared", {"slot": "squat:nope:9"}, session_id=sid))
    assert (r["status"], r["code"]) == ("rejected", "unknown_slot")


def test_set_cleared_on_the_calibration_set_rederives_the_proposal(client):
    sid, nxt = do_session(client, calibration_extra=5)
    assert any(p["lift"] == "squat" for p in pending(client))
    top = [s["slot"] for s in nxt["lifts"][0]["sets"] if s["main"]][-1]
    assert one(client, event("set_cleared", {"slot": top}, session_id=sid))["status"] == "accepted"
    assert not any(p["lift"] == "squat" for p in pending(client))            # no logged top set, no proposal
    one(client, event("set_logged", {"slot": top, "reps": 15}, session_id=sid))
    assert any(p["lift"] == "squat" for p in pending(client))               # logging it again brings it back


def test_set_cleared_orders_by_device_time_not_arrival(client, db):
    sid, nxt = start(client)
    slot = nxt["lifts"][0]["sets"][0]["slot"]
    early = event("set_logged", {"slot": slot, "reps": 5, "weight": 100}, session_id=sid)
    late = event("set_cleared", {"slot": slot}, session_id=sid)
    send(client, late, early)                                                # arrives cleared-first, but was cleared last
    assert db.execute("SELECT COUNT(*) c FROM set_logs WHERE slot = ?", (slot,)).fetchone()["c"] == 0


def test_skipped_set_without_a_value_is_recorded(client, db):
    sid, _ = start(client)
    one(client, event("set_skipped", {"slot": "squat:supplemental:5"}, session_id=sid))
    row = db.execute("SELECT * FROM set_logs").fetchone()
    assert (row["slot"], row["skipped"], row["reps"]) == ("squat:supplemental:5", 1, None)


# ------------------------------------------------------------------------------------------ aux, accessories

def test_aux_sets_added_and_deleted(client):
    sid, _ = start(client)
    aux = new_uuid()
    assert one(client, event("aux_set_added", {"aux_id": aux, "exercise": "Dips", "reps": 12, "weight": 25}, session_id=sid))["status"] == "accepted"
    assert [a["exercise"] for a in detail(client, sid)["aux_sets"]] == ["Dips"]
    again = one(client, event("aux_set_added", {"aux_id": aux, "exercise": "Dips", "reps": 12}, session_id=sid))
    assert (again["status"], again["code"]) == ("rejected", "aux_exists")
    assert one(client, event("aux_set_deleted", {"aux_id": aux}, session_id=sid))["status"] == "accepted"
    assert detail(client, sid)["aux_sets"] == []
    r = one(client, event("aux_set_deleted", {"aux_id": new_uuid()}, session_id=sid))
    assert (r["status"], r["code"]) == ("retry", "unknown_aux_set")


def test_aux_sets_never_count_toward_progress(client):
    sid, nxt = do_session(client, calibration_extra=0)
    before = pending(client)
    one(client, event("aux_set_added", {"aux_id": new_uuid(), "exercise": "Squat", "reps": 20, "weight": 300}, session_id=sid))
    assert pending(client) == before


def test_accessory_swap(client):
    sid, nxt = start(client, key=None)
    assert nxt["session_key"] == "A"
    r = one(client, event("accessory_swapped", {"accessory": "face_pull", "to": "Band pull-apart"}, session_id=sid))
    assert (r["status"], r["code"]) == ("rejected", "unknown_alternative")
    r = one(client, event("accessory_swapped", {"accessory": "chin_up", "to": "One-arm pulley pulldown"}, session_id=sid))
    assert r["code"] == "unknown_accessory"                       # chin-ups are a session B accessory
    # finish A and B to reach chin-ups
    one(client, event("session_ended", {}, session_id=sid))
    sid_b, nxt_b = start(client)
    assert one(client, event("accessory_swapped", {"accessory": "chin_up", "to": "One-arm pulley pulldown"}, session_id=sid_b))["status"] == "accepted"
    chin = next(a for a in get(client, "/sessions/next").json()["accessories"] if a["key"] == "chin_up")
    assert chin["name"] == "One-arm pulley pulldown" and chin["configured_name"] == "Chin-up"
    d = detail(client, sid_b)
    assert next(a for a in d["prescription"]["accessories"] if a["key"] == "chin_up")["chosen_name"] == "One-arm pulley pulldown"
    one(client, event("accessory_swapped", {"accessory": "chin_up", "to": "Chin-up"}, session_id=sid_b))      # swap back
    assert next(a for a in get(client, "/sessions/next").json()["accessories"] if a["key"] == "chin_up")["name"] == "Chin-up"


def test_accessory_added_and_logged(client):
    sid, _ = start(client)
    slot_ev = event("set_logged", {"slot": "added:shrug:1", "reps": 15, "weight": 50}, session_id=sid)
    assert one(client, slot_ev)["status"] == "retry"                      # accessory_added may still be on its way
    r = one(client, event("accessory_added", {"key": "shrug", "name": "Shrug", "sets": 2, "reps": 15}, session_id=sid))
    assert r["status"] == "accepted"
    assert one(client, slot_ev)["status"] == "accepted"
    dup = one(client, event("accessory_added", {"key": "shrug", "name": "x", "sets": 1, "reps": 1}, session_id=sid))
    assert dup["code"] == "accessory_exists"
    assert one(client, event("accessory_added", {"key": "face_pull", "name": "x", "sets": 1, "reps": 1}, session_id=sid))["code"] == "accessory_exists"
    d = detail(client, sid)
    assert d["added_accessories"][0]["name"] == "Shrug"
    assert [l["status"] for l in d["added_accessories"][0]["logs"]] == ["logged", "unlogged"]
    nxt = get(client, "/sessions/next").json()
    assert next(a for a in nxt["accessories"] if a["key"] == "shrug")["slots"] == ["added:shrug:1", "added:shrug:2"]


# ------------------------------------------------------------------------------------------ end, delete, restore

def test_session_ended_flags_and_note(client):
    sid, nxt = start(client)
    send(client, *set_events(sid, nxt)[:3])
    one(client, event("session_ended", {"ended_early": True, "minimum": True, "note": "tired"}, session_id=sid))
    d = detail(client, sid)
    assert (d["status"], d["ended_early"], d["minimum"], d["note"]) == ("done", True, True, "tired")
    st = state(client)
    assert st["completed_sessions"] == 1 and st["next_session"]["seq"] == 1 and st["next_session"]["session_key"] == "B"


def test_minimum_session_extra_sets_do_not_count(client):
    sid, nxt = start(client)
    evs = set_events(sid, nxt, calibration_extra=0)
    # an accessory/supplemental set is stored but the session is a minimum one: only work sets feed the engine
    send(client, *evs)
    one(client, event("session_ended", {"minimum": True}, session_id=sid))
    d = detail(client, sid)
    assert d["minimum"] and d["sets_logged"] == len(evs)


def test_delete_and_restore_session(client):
    sid, _ = do_session(client, calibration_extra=5)
    assert len(pending(client)) == 2
    assert one(client, event("session_deleted", {"reason": "wrong day"}, session_id=sid))["status"] == "accepted"
    st = state(client)
    assert st["completed_sessions"] == 0 and st["next_session"]["seq"] == 0 and pending(client) == []
    assert get(client, "/history").json()["sessions"] == []
    gone = get(client, "/history", params={"include_deleted": "true"}).json()["sessions"]
    assert [(s["id"], s["status"]) for s in gone] == [(sid, "deleted")]
    assert detail(client, sid)["deleted"] is True                          # the data is still all there
    assert one(client, event("session_restored", {}, session_id=sid))["status"] == "accepted"
    assert len(pending(client)) == 2 and state(client)["completed_sessions"] == 1


def test_restore_after_the_slot_was_reused_keeps_both_with_a_warning(client):
    sid, _ = do_session(client)
    one(client, event("session_deleted", {}, session_id=sid))
    do_session(client)                                                      # new session 0
    r = one(client, event("session_restored", {}, session_id=sid))
    assert r["status"] == "accepted" and r["warning"]["code"] == "seq_taken"
    assert len(get(client, "/history").json()["sessions"]) == 2


def test_discarded_in_progress_session_frees_its_seq_for_a_clean_restart(client):
    """Discard workout = session_deleted on a started-but-not-ended session: the program position must not advance."""
    do_session(client)                                                      # session 0 done, so the discard is of session 1
    sid, nxt = start(client)
    assert nxt["seq"] == 1
    send(client, *set_events(sid, nxt, calibration_extra=5)[:3])
    assert one(client, event("session_deleted", {"reason": "discarded"}, session_id=sid))["status"] == "accepted"
    st = state(client)
    assert st["completed_sessions"] == 1
    r = one(client, event("session_started", {"seq": 1, "session_key": nxt["session_key"]}, session_id=new_uuid()))
    assert r["status"] == "accepted" and not r.get("warning"), r
    assert [s["seq"] for s in get(client, "/history").json()["sessions"]].count(1) == 1       # the discarded one never shows


def test_discard_and_restart_in_one_offline_batch_is_clean(client):
    """What an offline phone sends after discarding and starting again: start, sets, delete, start (same seq), ... in one POST."""
    nxt = get(client, "/sessions/next").json()
    a, b = new_uuid(), new_uuid()
    res = send(client, event("session_started", {"seq": 0, "session_key": nxt["session_key"]}, session_id=a),
               *set_events(a, nxt)[:2], event("session_deleted", {"reason": "discarded"}, session_id=a),
               event("session_started", {"seq": 0, "session_key": nxt["session_key"]}, session_id=b))
    assert [r["status"] for r in res] == ["accepted"] * 5 and not any(r.get("warning") for r in res), res
    assert [s["id"] for s in get(client, "/history").json()["sessions"]] == [b]


def test_discarded_session_leaks_nothing_into_tms_proposals_or_history(client):
    sid, nxt = start(client)
    send(client, *set_events(sid, nxt, calibration_extra=5))
    one(client, event("session_deleted", {}, session_id=sid))
    assert pending(client) == [] and state(client)["tms"]["squat"]["tm"] == 240.0
    assert get(client, "/history").json()["sessions"] == []
    sid2, nxt2 = start(client)
    assert nxt2["seq"] == 0
    send(client, *set_events(sid2, nxt2, calibration_extra=5) + accessory_events(sid2, nxt2))
    one(client, event("session_ended", {}, session_id=sid2))
    live = get(client, "/history").json()["sessions"]
    assert [(s["id"], s["seq"]) for s in live] == [(sid2, 0)]
    assert len(pending(client)) == 2


def test_delete_and_restore_events_for_unknown_session_retry(client):
    for t in ("session_deleted", "session_restored", "session_ended"):
        r = one(client, event(t, {}, session_id=new_uuid()))
        assert (r["status"], r["code"]) == ("retry", "unknown_session")


# ------------------------------------------------------------------------------------------ TM proposals

def test_calibration_proposals_are_server_derived(client):
    do_session(client, calibration_extra=5)
    props = {p["lift"]: p for p in pending(client)}
    assert props["squat"]["proposed_tm"] == 245.0 and props["squat"]["reason"] == "calibration"
    assert props["squat"]["id"].startswith("calibration:squat:")


def test_accept_applies_from_the_next_session_and_history_keeps_the_old_tm(client):
    sid, _ = do_session(client, calibration_extra=5)
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    assert one(client, decide_event(squat))["status"] == "accepted"
    st = state(client)
    assert st["tms"]["squat"]["tm"] == 245.0 and st["tms"]["squat"]["source"] == "accepted"
    assert st["tms"]["squat"]["effective_from_seq"] == 1
    assert {p["lift"] for p in st["pending_proposals"]} == {"bench"}
    assert detail(client, sid)["tms"]["squat"] == 240.0                      # the session as it was prescribed
    nxt = get(client, "/sessions/next").json()                                # session B: squat is not in it, bench is
    assert nxt["session_key"] == "B"
    h = get(client, "/tm-history", params={"lift": "squat"}).json()["history"]
    assert [(r["tm"], r["source"], r["proposal_id"]) for r in h] == [(240.0, "initial", None), (245.0, "accepted", squat["id"])]


def test_hold_changes_nothing(client):
    do_session(client, calibration_extra=5)
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    assert one(client, decide_event(squat, "hold"))["status"] == "accepted"
    assert state(client)["tms"]["squat"]["tm"] == 240.0
    held = get(client, "/tm-proposals", params={"status": "held"}).json()["proposals"]
    assert [p["id"] for p in held] == [squat["id"]]


def test_decision_errors(client):
    do_session(client, calibration_extra=5)
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    r = one(client, event("tm_proposal_decided", {"proposal": "calibration:squat:nope", "decision": "hold"}))
    assert (r["status"], r["code"]) == ("retry", "unknown_proposal")
    assert one(client, decide_event(squat, tm=0))["code"] == "bad_tm"
    assert one(client, decide_event(squat, tm=44))["code"] == "bad_tm"
    assert one(client, decide_event(squat, tm=246))["code"] == "bad_tm"        # not a multiple of 5
    far = one(client, decide_event(squat, tm=310))
    assert (far["code"], far["current_tm"]) == ("tm_needs_confirm", 240.0)
    assert one(client, decide_event(squat, tm=310, confirm=True))["status"] == "accepted"
    h = get(client, "/tm-history", params={"lift": "squat"}).json()["history"]
    assert h[-1]["tm"] == 310.0 and h[-1]["source"] == "manual"
    again = one(client, decide_event(squat, "hold"))
    assert (again["status"], again["code"]) == ("rejected", "already_decided")
    assert one(client, decide_event(squat, tm=310, confirm=True))["status"] == "accepted"      # same decision again: a no-op
    assert len([r for r in get(client, "/tm-history", params={"lift": "squat"}).json()["history"]]) == 2


def test_deleting_the_session_withdraws_its_proposal_and_tm_and_restore_brings_them_back(client):
    sid, _ = do_session(client, calibration_extra=5)
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    one(client, decide_event(squat))
    assert state(client)["tms"]["squat"]["tm"] == 245.0
    one(client, event("session_deleted", {}, session_id=sid))
    assert state(client)["tms"]["squat"]["tm"] == 240.0
    one(client, event("session_restored", {}, session_id=sid))
    st = state(client)
    assert st["tms"]["squat"]["tm"] == 245.0
    assert get(client, "/tm-proposals", params={"status": "accepted"}).json()["proposals"][0]["id"] == squat["id"]


def test_cycle_end_bump_after_six_sessions(client):
    ids = []
    for i in range(6):
        sid, _ = do_session(client, calibration_extra=0)
        ids.append(sid)
        if i == 1:
            for p in pending(client):
                one(client, decide_event(p, "hold"))
    props = {p["lift"]: p for p in pending(client)}
    assert {l: p["reason"] for l, p in props.items()} == {l: "cycle_end" for l in ("squat", "bench", "deadlift", "press")}
    assert props["squat"]["proposed_tm"] - props["squat"]["current_tm"] == 10 and props["bench"]["proposed_tm"] - props["bench"]["current_tm"] == 5
    assert props["squat"]["trigger_session"] == ids[-1]


def test_a_newer_proposal_supersedes_an_undecided_older_one(client):
    do_session(client, calibration_extra=5)
    first = next(p for p in pending(client) if p["lift"] == "squat")
    for _ in range(5):
        do_session(client)
    sup = get(client, "/tm-proposals", params={"status": "superseded"}).json()["proposals"]
    assert first["id"] in {p["id"] for p in sup}
    assert next(p for p in pending(client) if p["lift"] == "squat")["reason"] == "cycle_end"


def test_tm_test_failure_proposes_minus_ten_percent(client):
    for _ in range(20):                                                       # leader x2, deload, anchor: 10 waves
        do_session(client)
    sid, nxt = start(client)
    assert nxt["block"]["kind"] == "tm_test" and nxt["seq"] == 20
    tops = {l["lift"]: [s["slot"] for s in l["sets"] if s["main"]][-1] for l in nxt["lifts"]}
    evs = set_events(sid, nxt, reps={tops["squat"]: 2, tops["bench"]: 3})
    evs.append(event("session_ended", {}, session_id=sid))
    assert all(r["status"] == "accepted" for r in send(client, *evs))
    fails = [p for p in pending(client) if p["reason"] == "tm_test_fail"]
    assert [(p["lift"], p["proposed_tm"]) for p in fails] == [("squat", 215.0)]    # bench had 3 reps: a pass


# ------------------------------------------------------------------------------------------ settings and suggestions

def settings(client):
    return state(client)["settings"]


def test_default_settings(client):
    s = settings(client)
    assert s["rest_buzz"] is True and s["second_buzz_offset_s"] == 180 and s["keep_awake"] is True
    assert {e["plate"]: e["count"] for e in s["plate_inventory"]}[45.0] == 6
    assert s["increments"] == {"squat": 10.0, "bench": 5.0, "deadlift": 10.0, "press": 5.0}


def test_settings_changed_merges_and_validates(client):
    r = one(client, event("settings_changed", {"changes": {"rest_targets": {"work": 150}, "rest_buzz": False,
                                                          "second_buzz_offset_s": 120, "keep_awake": False}}))
    assert r["status"] == "accepted"
    s = settings(client)
    assert s["rest_targets"]["work"] == 150 and s["rest_targets"]["warmup"] == 60            # merged, not replaced
    assert (s["rest_buzz"], s["second_buzz_offset_s"], s["keep_awake"]) == (False, 120, False)
    assert get(client, "/sessions/next").json()["settings"]["rest_buzz"] is False
    assert one(client, event("settings_changed", {"changes": {"increments": {"curl": 5}}}))["code"] == "unknown_lift"
    assert one(client, event("settings_changed", {"changes": {"default_accessories": {"nope": "x"}}}))["code"] == "unknown_accessory"
    assert one(client, event("settings_changed", {"changes": {"default_accessories": {"chin_up": "Nope"}}}))["code"] == "unknown_alternative"
    bad = one(client, event("settings_changed", {"changes": {"plate_inventory": [{"plate": 45, "count": 2}, {"plate": 45, "count": 4}]}}))
    assert bad["code"] == "invalid_event"


def test_default_accessory_setting_changes_the_next_session_name(client):
    do_session(client)
    one(client, event("settings_changed", {"changes": {"default_accessories": {"chin_up": "One-arm pulley pulldown"}}}))
    chin = next(a for a in get(client, "/sessions/next").json()["accessories"] if a["key"] == "chin_up")
    assert chin["name"] == "One-arm pulley pulldown"
    one(client, event("settings_changed", {"changes": {"default_accessories": {"chin_up": None}}}))
    assert next(a for a in get(client, "/sessions/next").json()["accessories"] if a["key"] == "chin_up")["name"] == "Chin-up"


def squat_stacks(payload):
    return [s["plates"]["text"] for l in payload["lifts"] if l["lift"] == "squat" for s in l["sets"]]


def test_plate_change_replans_future_sessions_only(client):
    sid, nxt = do_session(client)
    old_hist = detail(client, sid)
    nxt_b = get(client, "/sessions/next").json()
    inv = [{"plate": 45, "count": 2}, {"plate": 10, "count": 4}, {"plate": 5, "count": 4}, {"plate": 2.5, "count": 4},
           {"plate": 1.25, "count": 2}]
    assert one(client, event("settings_changed", {"changes": {"plate_inventory": inv}}))["status"] == "accepted"
    new_b = get(client, "/sessions/next").json()
    assert new_b["plates"]["inventory"][0] == {"plate": 45, "count": 2}
    assert new_b["payload_hash"] != nxt_b["payload_hash"]                        # future sessions are re-planned
    after = detail(client, sid)
    assert after["prescription"] == old_hist["prescription"]                     # history keeps what was lifted
    assert [s["log"] for l in after["prescription"]["lifts"] for s in l["sets"]] == \
           [s["log"] for l in old_hist["prescription"]["lifts"] for s in l["sets"]]


def test_in_progress_session_keeps_its_plates_when_settings_change(client):
    sid, nxt = start(client)
    one(client, event("settings_changed", {"changes": {"plate_inventory": [{"plate": 45, "count": 2}, {"plate": 5, "count": 4},
                                                                           {"plate": 2.5, "count": 4}]}}))
    again = get(client, "/sessions/next").json()
    assert again["in_progress"] and again["plates"] == nxt["plates"] and again["lifts"] == nxt["lifts"]
    one(client, event("session_ended", {}, session_id=sid))
    assert get(client, "/sessions/next").json()["plates"]["inventory"][0] == {"plate": 45, "count": 2}


def test_increments_setting_changes_future_cycle_end_proposals(client):
    one(client, event("settings_changed", {"changes": {"increments": {"squat": 5}}}))
    for _ in range(6):
        do_session(client)
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    assert squat["reason"] == "cycle_end" and squat["proposed_tm"] - squat["current_tm"] == 5


def test_suggestion_decided_records_and_applies_accepted_changes(client, db):
    ev_accept = event("suggestion_decided", {"suggestion": "rest:squat:work", "kind": "rest", "decision": "accept",
                                             "apply": {"rest_targets": {"work": 210}}})
    ev_keep = event("suggestion_decided", {"suggestion": "acc:curl:bump", "kind": "accessory", "decision": "keep",
                                           "apply": {"rest_targets": {"work": 999}}})
    assert [r["status"] for r in send(client, ev_accept, ev_keep)] == ["accepted", "accepted"]
    assert settings(client)["rest_targets"]["work"] == 210                       # keep applies nothing
    rows = db.execute("SELECT suggestion_id, kind, decision FROM suggestion_decisions ORDER BY decided_at").fetchall()
    assert [tuple(r) for r in rows] == [("rest:squat:work", "rest", "accept"), ("acc:curl:bump", "accessory", "keep")]
    assert one(client, event("suggestion_decided", {"suggestion": "x", "kind": "weird", "decision": "accept"}))["code"] == "invalid_event"


# ------------------------------------------------------------------------------------------ reads

def test_get_events_pages_by_cursor(client):
    sid, _ = start(client)
    send(client, event("set_skipped", {"slot": "squat:bar:1"}, session_id=sid), event("set_unskipped", {"slot": "squat:bar:1"}, session_id=sid))
    page = get(client, "/events", params={"limit": 2}).json()
    assert [e["type"] for e in page["events"]] == ["session_started", "set_skipped"] and page["cursor"] == 2
    rest = get(client, "/events", params={"after": page["cursor"]}).json()
    assert [e["type"] for e in rest["events"]] == ["set_unskipped"]
    assert get(client, "/events", params={"after": 3}).json() == {"events": [], "cursor": 3}


def test_history_list_and_detail(client):
    s1, _ = do_session(client, calibration_extra=5)
    s2, _ = do_session(client)
    hist = get(client, "/history").json()["sessions"]
    assert [h["id"] for h in hist] == [s2, s1]                                   # newest first
    h1 = hist[1]
    assert (h1["status"], h1["seq"], h1["session_key"], h1["block_key"]) == ("done", 0, "A", "leader_1")
    assert {t["lift"]: (t["weight"], t["reps"]) for t in h1["top_sets"]}["squat"] == (205.0, 10)
    assert get(client, "/history", params={"before_seq": 1}).json()["sessions"][0]["id"] == s1
    d = detail(client, s1)
    assert [e["type"] for e in d["events"]][0] == "session_started" and d["events"][-1]["type"] == "session_ended"
    assert {p["lift"] for p in d["proposals"]} == {"squat", "bench"}
    assert d["prescription"]["lifts"][0]["sets"][0]["plates"]["text"] == "bar"
    assert get(client, "/history/not-a-session").status_code == 404


def test_state_bundle(client):
    do_session(client, calibration_extra=5)
    st = state(client)
    assert set(st) == {"server", "program", "position", "blocks", "completed_sessions", "current_session", "next_session",
                       "tms", "programs", "pending_proposals", "pending_suggestions", "settings", "recent_history"}
    assert st["server"]["cursor"] == st["server"]["events"] > 0
    assert st["next_session"]["session_key"] == "B" and st["next_session"]["tms"]["deadlift"] == 315.0
    assert st["next_session"]["lifts"][0]["sets"][0]["plates"]["text"] == "bar"
    assert [p["lift"] for p in st["pending_proposals"]] == ["squat", "bench"]
    assert st["recent_history"][0]["status"] == "done"
    assert get(client, "/program").json()["completed_sessions"] == 1


def test_export_json_rebuilds_the_same_state(client, tmp_path, program, clock_box):
    from fastapi.testclient import TestClient
    from app.main import create_app
    do_session(client, calibration_extra=5)
    one(client, decide_event(next(p for p in pending(client) if p["lift"] == "squat")))
    r = get(client, "/export")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    exp = r.json()
    assert exp["export_schema"] == 1 and exp["program"]["id"] == "newborn_531"
    assert [e["type"] for e in exp["events"]][0] == "session_started" and exp["events"][-1]["type"] == "tm_proposal_decided"
    fresh = create_app(db_path=tmp_path / "fresh.db", clock=lambda: clock_box[0])
    with TestClient(fresh) as c2:
        raw = [{"id": e["id"], "type": e["type"], "at": e["at"], "payload": e["payload"],
                **({"session_id": e["session_id"]} if e["session_id"] else {})} for e in exp["events"]]
        assert {x["status"] for x in post_events(c2, raw)["results"]} == {"accepted"}
        assert c2.get(PREFIX + "/export").json()["projection"] == exp["projection"]


def test_export_csv(client):
    sid, _ = do_session(client, calibration_extra=5)
    one(client, event("aux_set_added", {"aux_id": new_uuid(), "exercise": "Dips", "reps": 12}, session_id=sid))
    r = get(client, "/export.csv")
    assert r.headers["content-type"].startswith("text/csv") and "attachment" in r.headers["content-disposition"]
    lines = r.text.strip().split("\n")
    assert lines[0].startswith("session_id,seq,session_key") and any(",aux," in l for l in lines)
    assert any(",squat:work:3,work,3,85,205.0,205.0,10,0," in l for l in lines)
    assert len(lines) > 30


def test_session_events_stamped_before_their_start_are_not_dropped(client, db):
    sid = new_uuid()
    early = event("set_logged", {"slot": "squat:work:1", "reps": 5, "weight": 155}, session_id=sid)      # earlier at
    started = event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid)
    ended = event("session_ended", {}, session_id=sid, at=early["at"])                                    # also before start
    assert [r["status"] for r in send(client, early, started, ended)] == ["accepted"] * 3
    assert db.execute("SELECT COUNT(*) FROM set_logs WHERE session_id=? AND slot='squat:work:1'", (sid,)).fetchone()[0] == 1
    assert db.execute("SELECT COUNT(*) FROM ignored_events").fetchone()[0] == 0
    assert db.execute("SELECT ended FROM sessions WHERE id=?", (sid,)).fetchone()[0] == 1


def test_second_accept_with_a_different_tm_is_rejected_not_silently_ignored(client):
    do_session(client, calibration_extra=5)
    squat = next(p for p in pending(client) if p["lift"] == "squat")
    assert one(client, decide_event(squat))["status"] == "accepted"
    r = one(client, decide_event(squat, tm=squat["proposed_tm"] + 5))
    assert (r["status"], r["code"]) == ("rejected", "already_decided")
    h = get(client, "/tm-history", params={"lift": "squat"}).json()["history"]
    assert h[-1]["tm"] == squat["proposed_tm"]


def test_swap_accepts_any_catalog_name_and_the_payload_ships_the_catalog_and_rack_rule(client):
    sid, nxt = start(client, key=None)
    assert nxt["rack_rule"] == {"equipment": "pulley", "lifts": ["squat", "press"]}
    names = {c["name"] for c in nxt["catalog"]}
    assert {"Pulley face pull", "One-arm PowerBlock row", "Chin-up", "DB rear-delt fly"} <= names
    assert all(c["slot"] in ("Pull", "Upper back", "Shoulders", "Push", "Arms", "Core", "Legs") for c in nxt["catalog"])
    assert one(client, event("accessory_swapped", {"accessory": "face_pull", "to": "DB rear-delt fly"}, session_id=sid))["status"] == "accepted"
    assert one(client, event("accessory_swapped", {"accessory": "face_pull", "to": "Pulley face pull"}, session_id=sid))["status"] == "accepted"
    assert one(client, event("accessory_swapped", {"accessory": "face_pull", "to": "Band pull-apart"}, session_id=sid))["code"] == "unknown_alternative"


# ------------------------------------------------------------------------------------------ aux corrections, history counts

def _history(client):
    body = get(client, "/history").json()
    return body["sessions"] if isinstance(body, dict) else body


def test_aux_set_corrected_replaces_fields(client):
    sid, _ = start(client)
    aux = new_uuid()
    one(client, event("aux_set_added", {"aux_id": aux, "exercise": "Dips", "reps": 12, "weight": 25}, session_id=sid))
    assert one(client, event("aux_set_corrected", {"aux_id": aux, "reps": 10}, session_id=sid))["status"] == "accepted"
    a = detail(client, sid)["aux_sets"][0]
    assert (a["reps"], a["weight"], a["exercise"]) == (10, 25.0, "Dips")
    one(client, event("aux_set_corrected", {"aux_id": aux, "weight": None}, session_id=sid))      # weight cleared, reps kept
    a = detail(client, sid)["aux_sets"][0]
    assert (a["reps"], a["weight"]) == (10, None)
    one(client, event("aux_set_corrected", {"aux_id": aux, "reps": 8, "weight": 30}, session_id=sid))
    a = detail(client, sid)["aux_sets"][0]
    assert (a["reps"], a["weight"]) == (8, 30.0)
    for bad in ({"aux_id": aux}, {"aux_id": aux, "reps": None}, {"aux_id": aux, "reps": -1}):
        assert one(client, event("aux_set_corrected", bad, session_id=sid))["status"] == "rejected"
    r = one(client, event("aux_set_corrected", {"aux_id": new_uuid(), "reps": 3}, session_id=sid))
    assert (r["status"], r["code"]) == ("retry", "unknown_aux_set")


def test_aux_correction_sent_before_its_add_lands_in_one_batch(client):
    sid, _ = start(client)
    aux = new_uuid()
    add = event("aux_set_added", {"aux_id": aux, "exercise": "Dips", "reps": 12}, session_id=sid)
    tick()
    cor = event("aux_set_corrected", {"aux_id": aux, "reps": 9}, session_id=sid)
    res = send(client, cor, add)
    assert [r["status"] for r in res] == ["accepted", "accepted"]
    assert detail(client, sid)["aux_sets"][0]["reps"] == 9


def test_history_summary_counts_working_sets_apart_from_warmups(client):
    sid, nxt = start(client)
    send(client, *set_events(sid, nxt))
    one(client, event("session_ended", {}, session_id=sid))
    d = next(h for h in _history(client) if h["id"] == sid)
    sets = [s for l in nxt["lifts"] for s in l["sets"]]
    warm = sum(1 for s in sets if s["kind"] in ("bar", "warmup"))
    work = len(sets) - warm
    assert warm > 0 and d["warmups_done"] == warm and d["working_sets_done"] == work
    assert d["sets_logged"] == warm + work                               # old field unchanged
    assert d["working_sets_skipped"] == d["warmups_skipped"] == 0
    wslot = next(s["slot"] for s in sets if s["kind"] == "warmup")
    xslot = next(s["slot"] for s in sets if s["kind"] == "work")
    one(client, event("set_skipped", {"slot": wslot}, session_id=sid))
    one(client, event("set_skipped", {"slot": xslot}, session_id=sid))
    d = next(h for h in _history(client) if h["id"] == sid)
    assert (d["warmups_done"], d["warmups_skipped"], d["working_sets_done"], d["working_sets_skipped"]) == (warm - 1, 1, work - 1, 1)
    assert d["sets_skipped"] == 2


def test_swap_of_an_added_accessory_waits_for_its_accessory_added(client):
    sid, _ = start(client)
    swap = event("accessory_swapped", {"accessory": "shrug", "to": "Dumbbell shrug"}, session_id=sid)
    r = one(client, swap)
    assert (r["status"], r["code"]) == ("retry", "unknown_accessory")
    # in one batch, arrival order does not matter: the swap lands after the add
    add = event("accessory_added", {"key": "shrug", "name": "Shrug", "sets": 2, "reps": 15}, session_id=sid)
    res = send(client, swap, add)
    assert [x["status"] for x in res] == ["accepted", "accepted"]
    # a template key of another session is still a permanent rejection, and so is a malformed key (invalid_event)
    assert one(client, event("accessory_swapped", {"accessory": "chin_up", "to": "Chin-up"}, session_id=sid))["status"] == "rejected"


def test_database_locked_is_a_503_with_retry_after(client, monkeypatch):
    import app.routes.events as routes

    def locked(*a, **k):
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr(routes, "ingest", locked)
    r = client.post(PREFIX + "/events", json={"events": [event("session_ended", {}, session_id=new_uuid())]})
    assert r.status_code == 503 and r.headers["Retry-After"] == "2"
    monkeypatch.setattr(routes, "ingest", lambda *a, **k: (_ for _ in ()).throw(sqlite3.OperationalError("no such table: x")))
    with pytest.raises(sqlite3.OperationalError):
        client.post(PREFIX + "/events", json={"events": []})
