"""What the History screen reads: one set-count definition, the plates in force, and the correction / delete / restore flow."""
from tests.api_helpers import event
from tests.event_helpers import detail, do_session, get, one, send, start, set_events, accessory_events


def test_summary_counts_working_sets_only(client):
    sid, nxt = do_session(client)
    d = detail(client, sid)
    warm = sum(1 for lift in d["prescription"]["lifts"] for s in lift["sets"] if s["kind"] in ("bar", "warmup"))
    assert warm > 0
    assert d["work_logged"] == d["sets_logged"] - warm - d["accessory_done"]
    assert d["work_skipped"] == 0
    listed = get(client, "/history").json()["sessions"][0]
    assert listed["work_logged"] == d["work_logged"]


def test_skipped_warmups_do_not_count_as_skipped_work_sets(client):
    sid, nxt = start(client)
    warm = [s["slot"] for lift in nxt["lifts"] for s in lift["sets"] if s["kind"] in ("bar", "warmup")]
    evs = set_events(sid, nxt, skip=warm) + accessory_events(sid, nxt)
    evs += [event("set_skipped", {"slot": slot}, session_id=sid) for slot in warm]
    evs.append(event("session_ended", {}, session_id=sid))
    assert all(r["status"] == "accepted" for r in send(client, *evs))
    d = detail(client, sid)
    assert d["sets_skipped"] == len(warm) and d["work_skipped"] == 0


def test_detail_carries_the_plates_in_force_and_equipment(client):
    sid, _ = do_session(client)
    d = detail(client, sid)
    assert d["plates"]["bar"] == 45 and d["plates"]["inventory"]
    for a in d["prescription"]["accessories"]:
        assert a["chosen_equipment"]


def test_correcting_an_unskipped_and_a_skipped_set_recomputes_the_summary(client):
    sid, nxt = start(client)
    top = "squat:work:3"
    assert any(s["slot"] == top for lift in nxt["lifts"] for s in lift["sets"])
    evs = set_events(sid, nxt, skip=[top]) + accessory_events(sid, nxt)
    evs.append(event("set_skipped", {"slot": top}, session_id=sid))
    evs.append(event("session_ended", {}, session_id=sid))
    assert all(r["status"] == "accepted" for r in send(client, *evs))
    before = detail(client, sid)
    assert before["work_skipped"] == 1
    assert not any(t["slot"] == top for t in before["top_sets"])
    # un-skip by correcting it: reps and weight, the same event the workout sends
    r = one(client, event("set_corrected", {"slot": top, "reps": 9, "weight": 205}, session_id=sid))
    assert r["status"] == "accepted", r
    after = detail(client, sid)
    assert after["work_skipped"] == 0 and after["work_logged"] == before["work_logged"] + 1
    t = next(t for t in after["top_sets"] if t["slot"] == top)
    assert t["reps"] == 9 and t["weight"] == 205 and t["e1rm"] > 0


def test_delete_then_restore_round_trip(client):
    sid, _ = do_session(client)
    assert one(client, event("session_deleted", {"reason": "test"}, session_id=sid))["status"] == "accepted"
    assert get(client, "/history").json()["sessions"] == []
    gone = get(client, "/history?include_deleted=true").json()["sessions"]
    assert [s["status"] for s in gone] == ["deleted"]
    assert one(client, event("session_restored", {}, session_id=sid))["status"] == "accepted"
    back = get(client, "/history").json()["sessions"]
    assert [s["id"] for s in back] == [sid] and back[0]["status"] == "done"


def test_summary_counts_accessories_apart_from_work_sets(client):
    """16 work sets and 13 accessory sets are not 29 working sets: main-lift sets and accessory sets are counted apart."""
    sid, nxt = start(client)
    sets = [s for lift in nxt["lifts"] for s in lift["sets"]]
    warm = sum(1 for s in sets if s["kind"] in ("bar", "warmup"))
    acc = sum(len(a["slots"]) for a in nxt["accessories"])
    send(client, *set_events(sid, nxt), *accessory_events(sid, nxt))
    one(client, event("session_ended", {}, session_id=sid))
    d = detail(client, sid)
    assert d["accessory_done"] == acc > 0 and d["accessory_skipped"] == 0
    assert d["work_logged"] == d["working_sets_done"] == len(sets) - warm
    assert d["sets_logged"] == warm + d["work_logged"] + acc
    listed = get(client, "/history").json()["sessions"][0]
    assert (listed["work_logged"], listed["accessory_done"]) == (d["work_logged"], acc)
    slot = nxt["accessories"][0]["slots"][0]
    one(client, event("set_skipped", {"slot": slot}, session_id=sid))
    d = detail(client, sid)
    assert (d["accessory_done"], d["accessory_skipped"], d["work_skipped"]) == (acc - 1, 1, 0)
