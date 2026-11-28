"""Server-derived suggestions: accessory double progression and rest targets (docs/api-v2.md "Suggestions")."""
from datetime import datetime, timedelta, timezone

from app.services.suggestions import next_loadable, powerblock_loadable
from tests.api_helpers import event
from tests.event_helpers import get, send, start, state

INV = [{"plate": 45, "count": 4}, {"plate": 25, "count": 2}, {"plate": 10, "count": 4}, {"plate": 5, "count": 2}, {"plate": 2.5, "count": 2}]
_day = [0]


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


def run_session(client, *, gap=120, acc=None, end=True):
    """One full session on a fresh day: every set logged `gap` seconds after the previous one; acc = {key: (reps, weight)}."""
    _day[0] += 1
    t = datetime(2027, 1, 1, 9, 0, tzinfo=timezone.utc) + timedelta(days=_day[0])
    sid, nxt = start(client)
    evs = []

    def at():
        nonlocal t
        t += timedelta(seconds=gap)
        return iso(t)

    for lift in nxt["lifts"]:
        for s in lift["sets"]:
            evs.append(event("set_logged", {"slot": s["slot"], "reps": s["reps"], "weight": s["weight"]}, session_id=sid, at=at()))
    for a in nxt["accessories"]:
        reps, weight = (acc or {}).get(a["key"], (a["reps"], 20.0))
        for slot in a["slots"]:
            evs.append(event("set_logged", {"slot": slot, "reps": reps, "weight": weight}, session_id=sid, at=at()))
    if end:
        evs.append(event("session_ended", {}, session_id=sid, at=at()))
    res = send(client, *evs)
    assert all(r["status"] == "accepted" for r in res), [r for r in res if r["status"] != "accepted"]
    return sid, nxt


def pending(client):
    return state(client)["pending_suggestions"]


def by_title(rows, title):
    return [r for r in rows if r["title"] == title]


def decide(client, sg, decision):
    p = {"suggestion": sg["id"], "kind": sg["kind"], "decision": decision}
    if decision == "accept" and sg.get("apply"):
        p["apply"] = sg["apply"]
    r = send(client, event("suggestion_decided", p))[0]
    assert r["status"] == "accepted", r


def test_loadable_weights():
    assert [w for w in range(0, 60) if powerblock_loadable(w)] == [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]
    assert powerblock_loadable(7.5) and powerblock_loadable(47.5) and not powerblock_loadable(12.5) and not powerblock_loadable(22.5)
    assert next_loadable("powerblock", 17.5, INV) == 20
    assert next_loadable("powerblock", 20, INV) == 25
    assert next_loadable("powerblock", 50, INV) is None and next_loadable("powerblock", 47.5, INV) == 50
    assert next_loadable("bodyweight", 0, INV) is None and next_loadable(None, 10, INV) is None
    # pulley: plates split over two sides (pairs only), base 0
    assert next_loadable("pulley", 0, INV) == 5
    assert next_loadable("pulley", 40, INV) == 45
    top = 2 * (45 * 2 + 25 + 10 * 2 + 5 + 2.5)
    assert next_loadable("pulley", top, INV) is None


def test_nothing_without_history(client):
    assert pending(client) == []
    assert get(client, "/suggestions").json() == {"suggestions": []}
    assert state(client)["next_session"]["accessory_next"] == {}


def test_accessory_bump_when_every_set_hits_the_top(client):
    run_session(client, acc={"lateral_raise": (20, 15.0), "one_arm_row": (12, 50.0), "face_pull": (14, 40.0)})
    rows = pending(client)
    lat = by_title(rows, "PowerBlock lateral raise")[0]
    assert (lat["kind"], lat["was"], lat["now"], lat["reps"], lat["apply"]) == ("accessory", "15 lb", "17.5 lb", 15, None)
    assert "20 reps" in lat["detail"] and "back to 15 reps" in lat["detail"]
    assert by_title(rows, "One-arm PowerBlock row") == [], "PowerBlock tops out at 50 lb: no suggestion past it"
    assert by_title(rows, "Pulley face pull") == [], "14 < 15: not every set at the top"


def test_accessory_pulley_and_bodyweight(client):
    run_session(client, acc={"face_pull": (15, 40.0)})
    pull = by_title(pending(client), "Pulley face pull")[0]
    assert pull["proposed"] == next_loadable("pulley", 40.0, state(client)["settings"]["plate_inventory"]) and pull["proposed"] > 40
    run_session(client, acc={"chin_up": (10, 0.0)})          # Session B, bodyweight: nothing
    assert by_title(pending(client), "Chin-up") == []


def test_accessory_needs_clean_evidence(client):
    sid, nxt = run_session(client, acc={"lateral_raise": (20, 15.0)}, end=False)
    assert pending(client) == [], "not ended: no evidence yet"
    send(client, event("set_corrected", {"slot": "lateral_raise:2", "reps": 19}, session_id=sid, at="2030-01-01T00:00:00.000Z"),
         event("session_ended", {}, session_id=sid, at="2030-01-01T00:00:01.000Z"))
    assert by_title(pending(client), "PowerBlock lateral raise") == []


def test_accept_applies_to_the_next_session_payload_and_clears(client):
    run_session(client, acc={"lateral_raise": (20, 15.0)})
    sg = by_title(pending(client), "PowerBlock lateral raise")[0]
    decide(client, sg, "accept")
    assert by_title(pending(client), "PowerBlock lateral raise") == []
    assert state(client)["next_session"]["accessory_next"] == {"PowerBlock lateral raise": 17.5}
    assert get(client, "/suggestions", params={"status": "accepted"}).json()["suggestions"][0]["id"] == sg["id"]
    run_session(client)                                      # session B in between: still in effect
    assert state(client)["next_session"]["accessory_next"] == {"PowerBlock lateral raise": 17.5}
    run_session(client, acc={"lateral_raise": (16, 20.0)})   # lifted again: the phone's own memory takes over
    assert state(client)["next_session"]["accessory_next"] == {}


def test_keep_dismisses_until_the_evidence_changes(client):
    run_session(client, acc={"lateral_raise": (20, 15.0)})
    sg = by_title(pending(client), "PowerBlock lateral raise")[0]
    decide(client, sg, "keep")
    assert by_title(pending(client), "PowerBlock lateral raise") == []
    assert state(client)["next_session"]["accessory_next"] == {}
    run_session(client)                                      # B
    run_session(client, acc={"lateral_raise": (20, 15.0)})   # a new session hits the top again: new evidence, new id
    again = by_title(pending(client), "PowerBlock lateral raise")[0]
    assert again["id"] != sg["id"]


def test_swapped_accessory_follows_its_name(client):
    sid, nxt = start(client)
    send(client, event("accessory_swapped", {"accessory": "lateral_raise", "to": "Pulley lateral raise"}, session_id=sid))
    evs = [event("set_logged", {"slot": f"lateral_raise:{i}", "reps": 15, "weight": 20.0}, session_id=sid) for i in (1, 2, 3)]
    send(client, *evs, event("session_ended", {}, session_id=sid))
    sg = by_title(pending(client), "Pulley lateral raise")      # catalog range 12-15, pulley
    assert sg and sg[0]["proposed"] > 20 and sg[0]["reps"] == 12


def test_rest_suggestion_from_actual_gaps(client):
    for _ in range(3):
        run_session(client, gap=165)           # 165 s between taps = 120 s rest + ~45 s for the next set
        run_session(client, gap=165)
    work = by_title(pending(client), "Work set rest")[0]
    assert (work["was"], work["now"], work["apply"]) == ("3:00", "2:00", {"rest_targets": {"work": 120}})
    assert work["sessions"] == 3 and work["samples"] >= 4
    decide(client, work, "accept")
    assert state(client)["settings"]["rest_targets"]["work"] == 120
    assert by_title(pending(client), "Work set rest") == []


def test_rest_close_to_target_suggests_nothing(client):
    run_session(client, gap=210)           # 30 s from the 180 s target on the raw gap, ~165 s of rest once set time is taken off
    assert by_title(pending(client), "Work set rest") == []


def test_rest_obeying_the_timer_does_not_ratchet_the_target_up(client):
    """Tap-to-tap gap = rest + the next set (45 s on work, 60 on AMRAP). A lifter who rests exactly the target must not
    be told to lengthen it, cycle after cycle."""
    for _ in range(3):
        run_session(client, gap=180 + 45)
        run_session(client, gap=180 + 45)
    assert by_title(pending(client), "Work set rest") == []


def test_rest_gaps_over_twenty_minutes_are_breaks(client):
    run_session(client, gap=1500)
    assert by_title(pending(client), "Work set rest") == []


def test_rest_keep_hides_that_proposal(client):
    run_session(client, gap=100)
    sg = by_title(pending(client), "Work set rest")[0]
    decide(client, sg, "keep")
    assert by_title(pending(client), "Work set rest") == []
    assert state(client)["settings"]["rest_targets"]["work"] == 180


def test_suggestions_endpoint(client):
    run_session(client, acc={"lateral_raise": (20, 15.0)})
    before = pending(client)
    assert get(client, "/suggestions", params={"status": "all"}).json()["suggestions"] == before
    assert get(client, "/suggestions", params={"status": "nope"}).status_code == 422


def test_a_session_that_skipped_the_accessory_does_not_hide_the_evidence(client):
    run_session(client, acc={"lateral_raise": (20, 15.0)})
    run_session(client)                                       # B
    sid, nxt = start(client)                                  # A again, ended early: every accessory set skipped
    evs = [event("set_skipped", {"slot": slot}, session_id=sid) for a in nxt["accessories"] for slot in a["slots"]]
    send(client, *evs, event("session_ended", {"ended_early": True}, session_id=sid))
    assert by_title(pending(client), "PowerBlock lateral raise"), "the last session where it was lifted still counts"
