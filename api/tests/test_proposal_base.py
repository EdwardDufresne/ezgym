"""A proposal is built on the TMs in force when its session ended, so a bump accepted while that session was
under way is part of its base (audit finding: otherwise the next block-end proposal re-proposes the same TM and one bump is lost)."""
from tests.api_helpers import PREFIX, event, new_uuid, post_events


def _next(client):
    return client.get(PREFIX + "/sessions/next").json()


def _start(client):
    n = _next(client)
    sid = new_uuid()
    r = post_events(client, [event("session_started", {"seq": n["seq"], "session_key": n["session_key"]}, session_id=sid)])
    assert r["results"][0]["status"] == "accepted", r
    return sid, n


def _sets(sid, n):
    return [event("set_logged", {"slot": s["slot"], "reps": s["reps"], "weight": s["weight"]}, session_id=sid)
            for lift in n["lifts"] for s in lift["sets"]]


def _full(client, end=True):
    sid, n = _start(client)
    evs = _sets(sid, n)
    if end:
        evs.append(event("session_ended", {}, session_id=sid))
    assert all(x["status"] == "accepted" for x in post_events(client, evs)["results"])
    return sid, n


def _props(client, status):
    return client.get(PREFIX + "/tm-proposals", params={"status": status}).json()["proposals"]


def _accept(client, p):
    return post_events(client, [event("tm_proposal_decided", {"proposal": p["id"], "decision": "accept", "tm": p["proposed_tm"], "proposed_tm": p["proposed_tm"]})])["results"][0]["status"]


def test_bump_accepted_during_the_next_block_end_is_not_lost(client):
    for _ in range(6):
        _full(client)                                    # seq 0..5: the first leader block ends at 5
    ce5 = {p["lift"]: p for p in _props(client, "pending") if p["reason"] == "cycle_end"}
    assert (ce5["squat"]["current_tm"], ce5["squat"]["proposed_tm"]) == (240.0, 250.0)
    for _ in range(5):
        _full(client)                                    # seq 6..10, the bump stays undecided
    sid, n = _full(client, end=False)                    # seq 11: the next block end, already under way
    assert _accept(client, ce5["squat"]) == "accepted"   # accepted while session 11 is in progress
    post_events(client, [event("session_ended", {}, session_id=sid)])
    assert client.get(PREFIX + "/state").json()["tms"]["squat"]["tm"] == 250.0
    ce11 = [p for p in _props(client, "pending") if p["reason"] == "cycle_end" and p["lift"] == "squat"][0]
    assert (ce11["current_tm"], ce11["proposed_tm"]) == (250.0, 260.0)
    assert _accept(client, ce11) == "accepted"
    assert client.get(PREFIX + "/state").json()["tms"]["squat"]["tm"] == 260.0
