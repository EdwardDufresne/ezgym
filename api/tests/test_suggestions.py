"""Server-derived suggestions: accessory double progression and rest targets (docs/api-v2.md "Suggestions")."""
from datetime import datetime, timedelta, timezone

from app.services.suggestions import fmt_clock, next_loadable, powerblock_loadable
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
    work = by_title(pending(client), "Squat work rest")[0]
    cur = state(client)["settings"]["rest_targets"]["squat:work"]
    assert (work["was"], work["now"], work["apply"]) == (fmt_clock(cur), "2:00", {"rest_targets": {"squat:work": 120}})
    assert work["id"] == f"rest:squat:work:{cur}:120" and work["detail"].endswith(f"Target is {fmt_clock(cur)}.")
    assert work["sessions"] == 3 and work["samples"] >= 4
    assert not by_title(pending(client), "Work set rest"), "work rests are per lift, never one global proposal"
    decide(client, work, "accept")
    assert state(client)["settings"]["rest_targets"]["squat:work"] == 120
    assert by_title(pending(client), "Squat work rest") == []


def test_rest_close_to_target_suggests_nothing(client):
    run_session(client, gap=210)           # 30 s from the 180 s target on the raw gap, ~165 s of rest once set time is taken off
    assert not [r for r in pending(client) if r["kind"] == "rest" and r["rest_kind"] == "work"]


def test_rest_obeying_the_timer_does_not_ratchet_the_target_up(client):
    """Tap-to-tap gap = rest + the next set (45 s on work, 60 on AMRAP). A lifter who rests exactly the target must not
    be told to lengthen it, cycle after cycle. Squat and deadlift have a 3:30 target of their own."""
    rt = state(client)["settings"]["rest_targets"]
    assert rt["squat:work"] == rt["deadlift:work"] == 210
    for _ in range(3):
        run_session(client, gap=210 + 45)
        run_session(client, gap=210 + 45)
    assert [r["title"] for r in pending(client) if r["title"] in ("Squat work rest", "Deadlift work rest")] == []


def test_rest_gaps_over_twenty_minutes_are_breaks(client):
    run_session(client, gap=1500)
    assert not [r for r in pending(client) if r["kind"] == "rest" and r["rest_kind"] == "work"]


def test_rest_keep_hides_that_proposal(client):
    for _ in range(4):
        run_session(client, gap=100)
    sg = [r for r in pending(client) if r["kind"] == "rest" and r["rest_kind"] == "work"][0]
    before = dict(state(client)["settings"]["rest_targets"])
    decide(client, sg, "keep")
    assert sg["id"] not in [r["id"] for r in pending(client)]
    assert state(client)["settings"]["rest_targets"] == before


# ---- rest-bugs chunk: pair gaps, calibration, two sessions, outliers -------------------------------------------------
def run_pair_session(client, *, cycle):
    """A squat session where each FSL set and its partner row are tapped together, `cycle` seconds apart (the real habit)."""
    from tests.event_helpers import set_events
    _day[0] += 1
    t0 = datetime(2027, 1, 1, 9, 0, tzinfo=timezone.utc) + timedelta(days=_day[0])
    sid, nxt = start(client)
    evs, t = [], t0
    squat = next(lift for lift in nxt["lifts"] if lift["lift"] == "squat")
    row = next(a for a in nxt["accessories"] if a["key"] == "one_arm_row")
    for st in squat["sets"]:
        if st["kind"] != "supplemental":
            t += timedelta(seconds=100)
            evs.append(event("set_logged", {"slot": st["slot"], "reps": st["reps"], "weight": st["weight"]}, session_id=sid, at=iso(t)))
    fsl = [st for st in squat["sets"] if st["kind"] == "supplemental"]
    t += timedelta(seconds=300)
    for st, slot in zip(fsl, row["slots"]):
        evs.append(event("set_logged", {"slot": st["slot"], "reps": st["reps"], "weight": st["weight"]}, session_id=sid, at=iso(t)))
        evs.append(event("set_logged", {"slot": slot, "reps": 10, "weight": 50.0}, session_id=sid, at=iso(t + timedelta(seconds=1))))
        t += timedelta(seconds=cycle)
    evs.append(event("session_ended", {}, session_id=sid, at=iso(t)))
    res = send(client, *evs)
    assert all(r["status"] == "accepted" for r in res), [r for r in res if r["status"] != "accepted"]
    return sid


def test_rest_pair_gaps_go_to_the_fsl_target_less_both_sets(client):
    """FSL + partner tapped together: the gap from the partner to the next FSL is the lift's FSL rest plus that next FSL
    set and its partner set. 146 s cycle - 1 s - 45 (FSL) - 40 (partner) = 60 s of rest, filed under squat:supplemental."""
    run_pair_session(client, cycle=146)
    run_session(client, gap=120)                              # session B in between (no squat)
    run_pair_session(client, cycle=146)
    rest = [r for r in pending(client) if r["kind"] == "rest"]
    fsl = by_title(rest, "Squat FSL rest")
    assert len(fsl) == 1 and fsl[0]["proposed"] == 60 and fsl[0]["samples"] == 8 and fsl[0]["sessions"] == 2
    assert fsl[0]["apply"] == {"rest_targets": {"squat:supplemental": 60}}
    assert by_title(rest, "Accessory rest") == [], "pair gaps never reach the accessory bucket"


def test_rest_needs_two_finished_sessions(client):
    run_pair_session(client, cycle=146)                       # 4 pair gaps from ONE session: enough samples, not enough sessions
    assert by_title(pending(client), "Squat FSL rest") == []
    run_session(client, gap=120)
    run_pair_session(client, cycle=146)
    assert len(by_title(pending(client), "Squat FSL rest")) == 1


def test_rest_calibration_set_is_filed_under_amrap(client, db_path, program):
    from app import db as dbmod
    from app.services.suggestions import _ended_sessions, _rest_samples
    run_session(client, gap=100)                              # session A, week 1: the 85% set is calibration=true, amrap=false
    conn = dbmod.connect(db_path)
    try:
        samples = _rest_samples(conn, program, _ended_sessions(conn))
    finally:
        conn.close()
    assert sorted(g for per in samples["amrap"].values() for g in per) == [55, 55], "squat and bench calibration sets, 100 s less the FSL's 45"


def test_rest_outliers_over_twice_the_target_are_trimmed(client, monkeypatch):
    from app.services import suggestions as sug
    a, _ = run_session(client, gap=100)
    b, _ = run_session(client, gap=100)
    cur = state(client)["settings"]["rest_targets"]["squat:work"]
    big = 2 * cur + 60
    fake = {"squat:work": {a: [100, 110, 105, big, 95], b: [105, 95, 100, big, 110]}}
    monkeypatch.setattr(sug, "_rest_samples", lambda *args, **kw: fake)
    sg = by_title(pending(client), "Squat work rest")
    assert len(sg) == 1 and sg[0]["proposed"] == 105 and sg[0]["samples"] == 8, "the interruptions are dropped before the median"


def test_rest_much_longer_than_target_still_proposes_a_longer_target(client, monkeypatch):
    """Every real rest runs about 2.5x the target: judged against the target alone they would all be 'interruptions' and no suggestion
    could ever appear. They are judged against the lifter's own rests, so the target is raised."""
    from app.services import suggestions as sug
    a, _ = run_session(client, gap=100)
    b, _ = run_session(client, gap=100)
    cur = state(client)["settings"]["rest_targets"]["squat:work"]
    long = int(2.5 * cur)
    fake = {"squat:work": {a: [long, long + 10, long - 10, long + 5], b: [long, long - 5, long + 10, long]}}
    monkeypatch.setattr(sug, "_rest_samples", lambda *args, **kw: fake)
    sg = by_title(pending(client), "Squat work rest")
    assert len(sg) == 1 and sg[0]["proposed"] > cur and sg[0]["samples"] == 8
