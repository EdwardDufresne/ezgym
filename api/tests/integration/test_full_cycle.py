"""Integration test of chunks 1-3 together, through the HTTP API only (TestClient on a temp database).

The oracle (tests/integration/oracle.py) re-types the spec numbers and does its own Decimal arithmetic, so a bug in
the program engine, plate engine or services shows up as a disagreement rather than being mirrored.
Stored rows are read through the `db` fixture only where there is no API for them (set_logs row counts, AMRAP reps).
"""
from datetime import datetime, timedelta, timezone

from tests.api_helpers import (
    build_body, decide, get, lift_sets, new_uuid, next_payload, post,
)

from . import oracle as o
from .checks import check_payload

TMS = dict(o.START_TMS)


def advance_clock(clock_box, days: float) -> None:
    clock_box[0] = clock_box[0] + timedelta(days=days)


def tms_in_force(client) -> dict[str, float]:
    return {k: v["tm"] for k, v in get(client, "/program").json()["tms"].items()}


def pending(client) -> dict[str, dict]:
    return {p["lift"]: p for p in get(client, "/tm-proposals").json()["proposals"]}


def log(client, tms, *, seq, overrides=None, only=None, minimum=False, performed_at=None, expect=201, edit=None):
    """Check the next payload against the oracle, then log it (as prescribed unless overridden)."""
    payload = next_payload(client)
    check_payload(payload, seq, tms)
    body = build_body(payload, overrides=overrides, only=only, minimum=minimum, performed_at=performed_at or o.day(seq))
    if edit:
        edit(body)
    r = post(client, "/sessions", body)
    assert r.status_code == expect, r.text
    out = r.json()
    assert out["session"]["seq"] == seq
    assert out["next"] == {"seq": seq + 1, "session_key": "AB"[(seq + 1) % 2]}
    return out, body


def main_only(payload_pos_seq, lifts):
    pos = o.position(payload_pos_seq)
    return {s for lift in lifts for s in o.main_slots(lift, pos)}


def summary(props):
    return [(p["lift"], p["current_tm"], p["proposed_tm"], p["reason"], p["trigger_seq"], p["status"]) for p in props]


def test_full_program_cycle(client, clock_box, db):
    tms = dict(TMS)

    # ------------------------------------------------------------------ first run: seeding
    h = get(client, "/health").json()
    assert (h["status"], h["api"], h["schema"]) == ("ok", 2, 1)
    st = get(client, "/program").json()
    assert st["completed_sessions"] == 0 and st["pending_proposals"] == []
    assert tms_in_force(client) == tms == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    hist = get(client, "/tm-history").json()["history"]
    assert [(h["lift"], h["tm"], h["effective_from_seq"], h["source"]) for h in hist] == [
        (l, tm, 0, "initial") for l, tm in tms.items()]
    pos0 = st["position"]
    assert (pos0["seq"], pos0["session_key"], pos0["block_key"], pos0["wave_number"], pos0["macro_cycle"]) == (0, "A", "leader_1", 1, 0)
    assert pos0["calibration_lifts"] == ["squat", "bench"]
    p0 = next_payload(client)
    check_payload(p0, 0, tms)
    # hand-computed spot values for session 0 (Leader wave 1): squat 65/75/85% of 240 -> 155/180/205 (204 rounds up)
    sq = {s["slot"]: s for s in lift_sets(p0, "squat")}
    assert [sq[f"squat:work:{i}"]["weight"] for i in (1, 2, 3)] == [155.0, 180.0, 205.0]
    assert [sq[f"squat:warmup:{i}"]["nominal_weight"] for i in (1, 2, 3)] == [95.0, 120.0, 145.0]
    assert sq["squat:bar:1"]["weight"] == 45.0 and sq["squat:work:3"]["calibration"] is True
    assert [s["weight"] for s in lift_sets(p0, "squat") if s["kind"] == "supplemental"] == [155.0] * 5
    bn = {s["slot"]: s for s in lift_sets(p0, "bench")}
    assert [bn[f"bench:work:{i}"]["weight"] for i in (1, 2, 3)] == [117.5, 135.0, 152.5]   # 117, 135, 153 -> 2.5 grid
    assert "bench:bar:1" not in bn
    # plate moves, computed by hand (heaviest innermost, last-in-first-out; the first set builds on the empty bar), with the 2 x 15 lb:
    # squat 45 | 25 | 25+10 | 25+25 | 25+25+5 | 25+25+15+2.5 | 25+25+15+10+5 | 25+25+5 x5 costs 0+1+1+2+1+3+3+4+0+0+0+0 = 15 to load,
    # plus 3 to strip the last 25+25+5 (each lift ends with the bar cleared) = 18 in all. No 35 is needed any more.
    # Every adjusted warm-up is within 5 lb of exact (the 120 warm-up is loaded as 115).
    sq_list = lift_sets(p0, "squat")
    assert [s["plates"]["text"] for s in sq_list][:7] == ["bar", "25", "25 + 10", "25 + 25", "25 + 25 + 5", "25 + 25 + 15 + 2.5", "25 + 25 + 15 + 10 + 5"]
    assert [s["plates"]["changes"] for s in sq_list] == [0, 1, 1, 2, 1, 3, 3, 4, 0, 0, 0, 0]
    assert [s["weight"] for s in sq_list][:4] == [45.0, 95.0, 115.0, 145.0] and sq_list[2]["nominal_weight"] == 120.0   # exact 120, adjusted down 5
    last = sq_list[6]["plates"]                       # 25+25+15+2.5 -> 25+25+15+10+5: the 2.5 comes off, the 10 and 5 go on
    assert ([(d["plate"], d["count"]) for d in last["removed"]], [(d["plate"], d["count"]) for d in last["added"]]) == (
        [(2.5, 1)], [(10.0, 1), (5.0, 1)])
    assert last["flags"] == [] and last["changes"] == 3
    assert next(l for l in p0["lifts"] if l["lift"] == "squat")["plate_changes"] == 18
    # bench: 15 | 25 | 25+5 | 25+10+1.25 | 25+10+10 | 25+10+10+5+2.5+1.25 | 25+10+1.25 x5 = 1+2+1+3+2+3+5 = 17, +3 strip = 20
    assert [s["plates"]["changes"] for s in lift_sets(p0, "bench")] == [1, 2, 1, 3, 2, 3, 5, 0, 0, 0, 0]
    assert next(l for l in p0["lifts"] if l["lift"] == "bench")["plate_changes"] == 20
    # AMRAP / range labels are on the payload: the calibration rep-outs only, nothing else
    amrap_label = {"kind": "amrap", "text": "AMRAP @ 2 RIR", "long_text": "As many reps as possible, stop with 2 reps in reserve"}
    assert [s["slot"] for l in p0["lifts"] for s in l["sets"] if s["label"]] == ["squat:work:3", "bench:work:3"]
    assert sq["squat:work:3"]["label"] == bn["bench:work:3"]["label"] == amrap_label

    # ------------------------------------------------------------------ session 0: calibration rep-outs (A)
    # squat 205 x 10: the e1RM counts reps + 2 (RIR): 287, 85% = 243.95 -> 245 (raise, inside +/-10%).
    # bench 152.5 x 4: under 5 reps -> TM -10% = 162 -> 162.5 (cut).
    clock_box[0] = datetime(2026, 11, 26, 19, 0, tzinfo=timezone.utc)
    out, _ = log(client, tms, seq=0, overrides={"squat:work:3": (205.0, 10), "bench:work:3": (152.5, 4)})
    assert o.calibration_tm("squat", 240, 205, 10) == 245.0 and o.calibration_tm("bench", 180, 152.5, 4) == 162.5
    assert summary(out["new_proposals"]) == [("squat", 240.0, 245.0, "calibration", 0, "pending"),
                                             ("bench", 180.0, 162.5, "calibration", 0, "pending")]
    assert out["new_proposals"][0]["detail"]["clamped"] is False
    assert out["new_proposals"][0]["detail"]["e1rm"] == 287.0
    props = pending(client)
    assert get(client, "/program").json()["completed_sessions"] == 1
    # accept squat, hold bench: only the squat TM changes, effective from the next session (seq 1)
    clock_box[0] += timedelta(minutes=5)
    assert decide(client, props["squat"]["id"]).json()["tm_applied"] == 245.0
    r = decide(client, props["bench"]["id"], "hold")
    assert r.json()["tm_applied"] is None and r.json()["proposal"]["status"] == "held"
    tms["squat"] = 245.0
    assert tms_in_force(client) == tms
    assert pending(client) == {}
    assert get(client, "/tm-history", params={"lift": "bench"}).json()["history"][-1]["source"] == "initial"

    # ------------------------------------------------------------------ session 1: capped and floored calibration (B)
    # deadlift 270 x 18: e1RM (20 reps) 450, 85% = 382.5 -> capped at +10% = 345 (floor(346.5) on the 5 lb grid).
    # press 85 x 5: e1RM (7 reps) 104.8, 85% = 89.1 -> 90, but -10% of 105 = 94.5 -> lower bound 95 (clamped).
    out, _ = log(client, tms, seq=1, overrides={"deadlift:work:3": (270.0, 18), "press:work:3": (85.0, 5)})
    assert o.calibration_tm("deadlift", 315, 270, 18) == 345.0 and o.calibration_tm("press", 105, 85, 5) == 95.0
    assert summary(out["new_proposals"]) == [("deadlift", 315.0, 345.0, "calibration", 1, "pending"),
                                             ("press", 105.0, 95.0, "calibration", 1, "pending")]
    dl, pr = out["new_proposals"]
    assert dl["detail"]["clamped"] is True and dl["detail"]["hi"] == 345.0 and dl["detail"]["raw_tm"] == 382.5
    assert pr["detail"]["clamped"] is True and pr["detail"]["lo"] == 95.0
    props = pending(client)
    assert decide(client, props["deadlift"]["id"]).json()["tm_applied"] == 345.0
    decide(client, props["press"]["id"], "hold")
    tms["deadlift"] = 345.0
    assert tms_in_force(client) == tms

    # ------------------------------------------------------------------ Leader 1 waves 2-3 (seq 2-5); seq 3 is a minimum session
    # seq 2: squat now 245 -> 70/80/90% = 171.5, 196, 220.5 -> 170/195/220 on the 5 lb grid
    p2 = next_payload(client)
    assert [s["weight"] for s in lift_sets(p2, "squat") if s["kind"] == "work"] == [170.0, 195.0, 220.0]
    assert [s["weight"] for s in lift_sets(p2, "bench") if s["kind"] == "work"] == [125.0, 145.0, 162.5]    # of TM 180 (held)
    out, _ = log(client, tms, seq=2)
    assert out["new_proposals"] == []
    # seq 3, minimum session: only the main sets (3 per lift), still counts as done
    p3 = next_payload(client)
    assert [s["weight"] for s in lift_sets(p3, "deadlift") if s["kind"] == "work"] == [240.0, 275.0, 310.0]
    assert [s["weight"] for s in lift_sets(p3, "press") if s["kind"] == "work"] == [72.5, 85.0, 95.0]       # TM 105 held: 73.5, 84, 94.5
    out, body = log(client, tms, seq=3, only=main_only(3, ("deadlift", "press")), minimum=True)
    assert out["session"]["sets_logged"] == 6 == len(body["sets"]) and out["session"]["minimum"] is True
    assert out["new_proposals"] == []
    prog = get(client, "/program").json()
    assert prog["completed_sessions"] == 4 and prog["recent_sessions"][0]["minimum"] is True
    assert prog["recent_sessions"][1]["minimum"] is False
    assert (prog["position"]["seq"], prog["position"]["wave_number"]) == (4, 3)
    log(client, tms, seq=4)

    # seq 5 ends Leader 1: a bump proposal for all four lifts, from the TMs in force (squat 245, bench 180, dl 345, press 105)
    out, _ = log(client, tms, seq=5)
    cycle1 = {p["lift"]: p for p in out["new_proposals"]}
    assert summary(out["new_proposals"]) == [("squat", 245.0, 255.0, "cycle_end", 5, "pending"),
                                             ("bench", 180.0, 185.0, "cycle_end", 5, "pending"),
                                             ("deadlift", 345.0, 355.0, "cycle_end", 5, "pending"),
                                             ("press", 105.0, 110.0, "cycle_end", 5, "pending")]
    # accept squat, bench and press; hold deadlift (it stays 345 and the next bump starts from there)
    for lift in ("squat", "bench", "press"):
        decide(client, cycle1[lift]["id"])
    decide(client, cycle1["deadlift"]["id"], "hold")
    tms.update(squat=255.0, bench=185.0, press=110.0)
    assert tms_in_force(client) == tms and tms["deadlift"] == 345.0

    # ------------------------------------------------------------------ Leader 2 (seq 6-11), with a missed-day gap
    p6 = next_payload(client)
    assert (p6["block"]["key"], p6["block"]["wave_number"]) == ("leader_2", 1)
    assert [s["weight"] for s in lift_sets(p6, "squat") if s["kind"] == "work"] == [165.0, 190.0, 215.0]   # 255: 165.75, 191.25, 216.75
    log(client, tms, seq=6)
    before = next_payload(client)
    advance_clock(clock_box, 21)             # three weeks off: nothing about the program depends on the calendar
    after = next_payload(client)
    assert after["generated_at"] != before["generated_at"] and after["payload_hash"] == before["payload_hash"]
    assert {k: v for k, v in after.items() if k != "generated_at"} == {k: v for k, v in before.items() if k != "generated_at"}
    assert get(client, "/program").json()["position"]["seq"] == 7
    log(client, tms, seq=7, performed_at=o.day(7 + 21))
    # the next session is logged with a timestamp EARLIER than the previous one: still the next session by position
    out, _ = log(client, tms, seq=8, performed_at=o.day(2))
    assert out["session"]["performed_at"] == o.day(2)
    for seq in (9, 10):
        log(client, tms, seq=seq, performed_at=o.day(seq + 21))
    out, _ = log(client, tms, seq=11, performed_at=o.day(11 + 21))
    assert summary(out["new_proposals"]) == [("squat", 255.0, 265.0, "cycle_end", 11, "pending"),
                                             ("bench", 185.0, 190.0, "cycle_end", 11, "pending"),
                                             ("deadlift", 345.0, 355.0, "cycle_end", 11, "pending"),
                                             ("press", 110.0, 115.0, "cycle_end", 11, "pending")]
    for p in out["new_proposals"]:
        decide(client, p["id"])
    tms.update(squat=265.0, bench=190.0, deadlift=355.0, press=115.0)
    assert tms_in_force(client) == tms

    # ------------------------------------------------------------------ 7th-week deload (seq 12-13)
    p12 = next_payload(client)
    assert [s["weight"] for s in lift_sets(p12, "squat") if s["main"]] == [185.0, 210.0, 240.0, 265.0]   # 70/80/90/100% of 265
    assert [s["reps"] for s in lift_sets(p12, "squat") if s["main"]] == [5, 3, 1, 1]
    assert lift_sets(p12, "squat")[-1]["weight"] == 265.0
    assert not any(s["kind"] == "supplemental" for l in p12["lifts"] for s in l["sets"])
    assert p12["block"]["waves_in_block"] == 1
    for seq in (12, 13):
        out, _ = log(client, tms, seq=seq)
        assert out["new_proposals"] == []
    assert pending(client) == {}

    # ------------------------------------------------------------------ Anchor (seq 14-19) with logged AMRAP reps
    amrap_reps = {14: {"squat:amrap:1": 9, "bench:amrap:1": 7}, 15: {"deadlift:amrap:1": 8, "press:amrap:1": 6},
                  16: {"squat:amrap:1": 6, "bench:amrap:1": 5}, 17: {"deadlift:amrap:1": 5, "press:amrap:1": 4},
                  18: {"squat:amrap:1": 3, "bench:amrap:1": 2}, 19: {"deadlift:amrap:1": 2, "press:amrap:1": 1}}
    p14 = next_payload(client)
    assert [(s["pct"], s["reps"], s["amrap"]) for s in lift_sets(p14, "squat") if s["main"]] == [
        (65, 5, False), (75, 5, False), (85, 5, True)]
    assert [s["weight"] for s in lift_sets(p14, "squat") if s["main"]] == [170.0, 200.0, 225.0]            # 265: 172.25, 198.75, 225.25
    assert [s["weight"] for s in lift_sets(p14, "squat") if s["kind"] == "supplemental"] == [170.0] * 3
    anchor_label = {"kind": "amrap", "text": "AMRAP @ 2 RIR", "long_text": "As many reps as possible, stop with 2 reps in reserve"}
    assert {s["slot"]: s["label"] for l in p14["lifts"] for s in l["sets"] if s["label"]} == {
        "squat:amrap:1": anchor_label, "bench:amrap:1": anchor_label}        # Anchor "+" sets; calibration is over
    # 265 / 190 plate moves (loads + strip) for this session, from the independent optimum (and checked set by set in check_payload)
    assert [l["plate_changes"] for l in p14["lifts"]] == [o.min_plate_moves(o.expected_sets("squat", 265.0, o.position(14)), "squat"),
                                                          o.min_plate_moves(o.expected_sets("bench", 190.0, o.position(14)), "bench")] == [24, 26]
    for seq in range(14, 20):
        out, _ = log(client, tms, seq=seq, overrides=amrap_reps[seq])
        assert (out["new_proposals"] == []) == (seq != 19), seq        # AMRAP reps never move a TM
    assert summary(out["new_proposals"]) == [("squat", 265.0, 275.0, "cycle_end", 19, "pending"),
                                             ("bench", 190.0, 195.0, "cycle_end", 19, "pending"),
                                             ("deadlift", 355.0, 365.0, "cycle_end", 19, "pending"),
                                             ("press", 115.0, 120.0, "cycle_end", 19, "pending")]
    # the AMRAP reps are stored as logged
    rows = db.execute("SELECT s.seq, l.slot, l.reps, l.amrap, l.weight FROM set_logs l JOIN sessions s ON s.id = l.session_id "
                      "WHERE l.amrap = 1 ORDER BY s.seq, l.ord").fetchall()
    assert [(r["seq"], r["slot"], r["reps"]) for r in rows] == [
        (seq, slot, reps) for seq in range(14, 20) for slot, reps in amrap_reps[seq].items()]
    cyc = {p["lift"]: p for p in out["new_proposals"]}
    for lift in ("squat", "deadlift", "press"):
        decide(client, cyc[lift]["id"])
    decide(client, cyc["bench"]["id"], "hold")
    tms.update(squat=275.0, deadlift=365.0, press=120.0)         # bench stays 190
    assert tms_in_force(client) == tms

    # ------------------------------------------------------------------ 7th-week TM test (seq 20-21)
    p20 = next_payload(client)
    assert [s["weight"] for s in lift_sets(p20, "squat") if s["main"]] == [195.0, 220.0, 250.0, 275.0]    # 192.5 rounds up
    assert [s["weight"] for s in lift_sets(p20, "bench") if s["main"]] == [132.5, 152.5, 170.0, 190.0]
    top = lift_sets(p20, "squat")[-1]
    assert (top["slot"], top["pct"], top["reps"], top["reps_max"]) == ("squat:work:4", 100, 3, 5)
    assert top["label"] == {"kind": "range", "text": "3-5 reps", "long_text": "Aim for 3 to 5 reps"}
    # TM-test weight rule: the 100% top set must be done AT the prescribed weight (or heavier) for 3+ reps.
    # squat: 275 x 2 -> fails on reps (as a minimum session: the top set is a main set) -> -10%;
    # bench: 195 x 3 (heavier than the prescribed 190, exactly 3 reps) -> passes.
    out, _ = log(client, tms, seq=20, only=main_only(20, ("squat", "bench")), minimum=True,
                 overrides={"squat:work:4": 2, "bench:work:4": (195.0, 3)})
    assert summary(out["new_proposals"]) == [("squat", 275.0, 250.0, "tm_test_fail", 20, "pending")]
    assert o.minus_ten("squat", 275) == 250.0                         # 247.5 rounds half up on the 5 lb grid
    assert out["new_proposals"][0]["detail"] == {"weight": 275.0, "reps": 2, "min_reps": 3, "prescribed_weight": 275.0,
                                                       "lighter_than_prescribed": False}
    p21 = next_payload(client)
    assert [s["weight"] for s in lift_sets(p21, "press") if s["main"]] == [85.0, 95.0, 107.5, 120.0]
    # deadlift: top set logged with no weight -> counts as the prescribed 365 (5 reps, passes);
    # press: 115 x 5 is LIGHTER than the prescribed 120, so it fails whatever the reps -> -10% = 108 -> 107.5
    out, _ = log(client, tms, seq=21, overrides={"deadlift:work:4": 5, "press:work:4": (115.0, 5)},
                 edit=lambda b: next(x for x in b["sets"] if x["slot"] == "deadlift:work:4").update(weight=None))
    assert o.minus_ten("press", 120) == 107.5
    assert summary(out["new_proposals"]) == [("press", 120.0, 107.5, "tm_test_fail", 21, "pending")]
    assert out["new_proposals"][0]["detail"] == {"weight": 115.0, "reps": 5, "min_reps": 3, "prescribed_weight": 120.0,
                                                       "lighter_than_prescribed": True}
    assert out["next"] == {"seq": 22, "session_key": "A"}
    fail = pending(client)
    assert list(fail) == ["squat", "press"]
    decide(client, fail["squat"]["id"])
    decide(client, fail["press"]["id"], "hold")                     # held: press stays 120
    tms["squat"] = 250.0

    # ------------------------------------------------------------------ wrap back to Leader with the updated TMs
    prog = get(client, "/program").json()
    pos = prog["position"]
    assert (pos["seq"], pos["session_key"], pos["macro_cycle"], pos["block_key"], pos["wave_number"]) == (22, "A", 1, "leader_1", 1)
    assert pos["calibration_lifts"] == []
    assert tms_in_force(client) == tms == {"squat": 250.0, "bench": 190.0, "deadlift": 365.0, "press": 120.0}
    p22 = next_payload(client)
    check_payload(p22, 22, tms)
    assert p22["block"]["macro_cycle"] == 1 and not any(s["calibration"] for l in p22["lifts"] for s in l["sets"])
    assert [s["weight"] for s in lift_sets(p22, "squat") if s["kind"] == "work"] == [165.0, 190.0, 215.0]       # 250: 162.5, 187.5, 212.5: ties round up
    assert [s["weight"] for s in lift_sets(p22, "bench") if s["kind"] == "work"] == [122.5, 142.5, 162.5]
    # a second macro cycle's Leader 1 runs on those TMs and bumps from them
    for seq in range(22, 27):
        out, _ = log(client, tms, seq=seq)
        assert out["new_proposals"] == []
    out, _ = log(client, tms, seq=27)
    assert summary(out["new_proposals"]) == [("squat", 250.0, 260.0, "cycle_end", 27, "pending"),
                                             ("bench", 190.0, 195.0, "cycle_end", 27, "pending"),
                                             ("deadlift", 365.0, 375.0, "cycle_end", 27, "pending"),
                                             ("press", 120.0, 125.0, "cycle_end", 27, "pending")]

    # ------------------------------------------------------------------ TM history: dated, append-only, with sources
    hist = get(client, "/tm-history").json()["history"]
    by_lift = {l: [(h["tm"], h["effective_from_seq"], h["source"]) for h in hist if h["lift"] == l] for l in tms}
    assert by_lift["squat"] == [(240.0, 0, "initial"), (245.0, 1, "accepted"), (255.0, 6, "accepted"),
                                (265.0, 12, "accepted"), (275.0, 20, "accepted"), (250.0, 22, "accepted")]
    assert by_lift["bench"] == [(180.0, 0, "initial"), (185.0, 6, "accepted"), (190.0, 12, "accepted")]
    assert by_lift["deadlift"] == [(315.0, 0, "initial"), (345.0, 2, "accepted"), (355.0, 12, "accepted"),
                                   (365.0, 20, "accepted")]
    assert by_lift["press"] == [(105.0, 0, "initial"), (110.0, 6, "accepted"), (115.0, 12, "accepted"), (120.0, 20, "accepted")]
    assert all(h["set_at"].endswith("Z") for h in hist)
    held = get(client, "/tm-proposals", params={"status": "held"}).json()["proposals"]
    assert [(p["lift"], p["reason"], p["trigger_seq"]) for p in held] == [
        ("bench", "calibration", 0), ("press", "calibration", 1), ("deadlift", "cycle_end", 5), ("bench", "cycle_end", 19),
        ("press", "tm_test_fail", 21)]
    assert get(client, "/program").json()["completed_sessions"] == 28
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 28


def test_replays_and_out_of_order_sync_never_double_count(client, db):
    tms = dict(TMS)
    p0 = next_payload(client)
    out0, body0 = log(client, tms, seq=0, overrides={"squat:work:3": (205.0, 10), "bench:work:3": (152.5, 6)})
    p1 = next_payload(client)
    out1, body1 = log(client, tms, seq=1)
    for p in pending(client).values():
        decide(client, p["id"], "hold")
    n_proposals = len(get(client, "/tm-proposals", params={"status": "all"}).json()["proposals"])
    assert n_proposals >= 2

    # a phone queued sessions 2, 3, 4 and 5 offline (A, B, A, B) and flushes them in a scrambled order
    uuids = {s: new_uuid() for s in (2, 3, 4, 5)}
    bodies = {2: build_body(p0, seq=2, uuid=uuids[2], performed_at=o.day(2)),
              3: build_body(p1, seq=3, uuid=uuids[3], performed_at=o.day(3)),
              4: build_body(p0, seq=4, uuid=uuids[4], performed_at=o.day(4)),
              5: build_body(p1, seq=5, uuid=uuids[5], performed_at=o.day(5))}
    counts = lambda: (get(client, "/program").json()["completed_sessions"],
                      db.execute("SELECT COUNT(*) FROM set_logs").fetchone()[0])
    base_sets = len(body0["sets"]) + len(body1["sets"])
    assert counts() == (2, base_sets)
    for seq in (5, 4, 3):                                   # all ahead of the next expected session: refused, nothing stored
        r = post(client, "/sessions", bodies[seq])
        assert r.status_code == 409 and r.json()["detail"]["code"] == "seq_gap" and r.json()["detail"]["expected_seq"] == 2
    assert counts() == (2, base_sets)
    assert post(client, "/sessions", bodies[2]).status_code == 201
    r = post(client, "/sessions", bodies[4])
    assert r.status_code == 409 and r.json()["detail"]["expected_seq"] == 3
    assert post(client, "/sessions", bodies[3]).status_code == 201
    assert post(client, "/sessions", bodies[4]).status_code == 201
    assert counts() == (5, base_sets + sum(len(bodies[s]["sets"]) for s in (2, 3, 4)))
    # duplicate arrivals of anything already stored: 200 + duplicate, the same session row, nothing added
    stored = counts()
    ids = {s: db.execute("SELECT id FROM sessions WHERE seq = ?", (s,)).fetchone()["id"] for s in (2, 3, 4)}
    for seq in (2, 3, 4, 2, 4):
        r = post(client, "/sessions", bodies[seq])
        assert r.status_code == 200 and r.json()["duplicate"] is True and r.json()["session"]["id"] == ids[seq]
    r = post(client, "/sessions", body0)                    # the very first session, replayed much later
    assert r.status_code == 200 and r.json()["duplicate"] is True and r.json()["session"]["seq"] == 0
    assert counts() == stored
    # a replay with the same uuid but different content is still just a replay: the stored original wins
    changed = dict(bodies[3], sets=[dict(s, reps=99) for s in bodies[3]["sets"]], note="edited")
    r = post(client, "/sessions", changed)
    assert r.status_code == 200 and r.json()["duplicate"] is True
    assert db.execute("SELECT MAX(reps) FROM set_logs s JOIN sessions x ON x.id = s.session_id WHERE x.seq = 3").fetchone()[0] != 99
    # a different uuid for an already logged seq is a conflict, not a second session
    r = post(client, "/sessions", dict(bodies[2], client_uuid=new_uuid()))
    assert r.status_code == 409 and r.json()["detail"]["code"] == "seq_conflict"
    assert counts() == stored
    # session 5 still lands once its predecessors are in, and ends Leader 1: four proposals, once
    out = post(client, "/sessions", bodies[5])
    assert out.status_code == 201
    assert [p["reason"] for p in out.json()["new_proposals"]] == ["cycle_end"] * 4
    assert [p["proposed_tm"] for p in out.json()["new_proposals"]] == [250.0, 185.0, 325.0, 110.0]
    proposals = get(client, "/tm-proposals", params={"status": "all"}).json()["proposals"]
    n_after = len(proposals)
    assert n_after == n_proposals + 4
    replay = post(client, "/sessions", bodies[5])
    assert replay.status_code == 200 and replay.json()["duplicate"] is True
    assert [p["id"] for p in replay.json()["new_proposals"]] == [p["id"] for p in out.json()["new_proposals"]]
    assert get(client, "/tm-proposals", params={"status": "all"}).json()["proposals"] == proposals
    assert get(client, "/program").json()["completed_sessions"] == 6
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 6
    # per-session set rows are exactly what was posted, once
    for seq, body in {0: body0, 1: body1, **bodies}.items():
        n = db.execute("SELECT COUNT(*) FROM set_logs l JOIN sessions s ON s.id = l.session_id WHERE s.seq = ?", (seq,)).fetchone()[0]
        assert n == len(body["sets"]), seq

    # TM decisions are idempotent too: replays and re-decisions add no history row and no second change
    cyc = {p["lift"]: p for p in out.json()["new_proposals"]}
    before = get(client, "/tm-history").json()["history"]
    u = new_uuid()
    first = decide(client, cyc["squat"]["id"], uuid=u)
    assert first.status_code == 200 and first.json()["duplicate"] is False
    again = decide(client, cyc["squat"]["id"], uuid=u)
    other = decide(client, cyc["squat"]["id"])             # a fresh uuid, same decision
    for r in (again, other):
        assert r.status_code == 200 and r.json()["duplicate"] is True and r.json()["tm_applied"] == first.json()["tm_applied"]
    r = decide(client, cyc["squat"]["id"], "hold")        # the opposite decision after the fact
    assert r.status_code == 409 and r.json()["detail"]["code"] == "already_decided"
    after = get(client, "/tm-history").json()["history"]
    assert len(after) == len(before) + 1 and after[-1]["lift"] == "squat" and after[-1]["effective_from_seq"] == 6
    # a uuid already spent on a session cannot be reused for a decision (and vice versa)
    r = post(client, f"/tm-proposals/{cyc['bench']['id']}/decision", {"client_uuid": uuids[2], "decision": "accept"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "uuid_reuse"
    r = post(client, "/sessions", dict(bodies[2], client_uuid=u))
    assert r.status_code == 409 and r.json()["detail"]["code"] == "uuid_reuse"
    assert len(get(client, "/tm-history").json()["history"]) == len(after)


def test_missed_days_do_not_change_the_program(client, clock_box):
    """Position is session-counted: months of silence, odd timestamps and a skipped week change nothing."""
    tms = dict(TMS)
    log(client, tms, seq=0, performed_at=o.day(0))
    before = next_payload(client)
    advance_clock(clock_box, 90)
    after = next_payload(client)
    assert before["payload_hash"] == after["payload_hash"] and after["seq"] == 1 and after["session_key"] == "B"
    assert after["block"]["wave_number"] == 1
    r = get(client, "/sessions/next", headers={"If-None-Match": f'"{before["payload_hash"]}"'})
    assert r.status_code == 304                              # the offline client's cached copy is still current
    log(client, tms, seq=1, performed_at=o.day(100))
    # a stale-looking (older) timestamp and a far-future one both just advance by one session
    out, _ = log(client, tms, seq=2, performed_at="2026-01-01T00:00:00Z")
    assert out["next"]["seq"] == 3
    out, _ = log(client, tms, seq=3, performed_at="2040-06-01T12:00:00+02:00")
    assert out["session"]["performed_at"] == "2040-06-01T10:00:00Z"
    prog = get(client, "/program").json()
    assert (prog["position"]["seq"], prog["position"]["wave_number"]) == (4, 3)
    assert [s["seq"] for s in prog["recent_sessions"]] == [3, 2, 1, 0]


def test_four_macro_cycles_every_payload_is_loadable_and_consistent(client):
    """88 sessions: every payload matches the oracle, loads from the inventory, and chains deltas consistently.
    TMs grow by the cycle-end bumps (accepted), so loads climb steadily."""
    tms = dict(TMS)
    for seq in range(4 * o.SESSIONS_PER_MACRO):
        pos = o.position(seq)
        out, _ = log(client, tms, seq=seq)
        for p in out["new_proposals"]:
            if p["reason"] == "calibration":
                decide(client, p["id"], "hold")              # keep the starting TMs: calibration is covered above
            else:
                assert p["reason"] == "cycle_end" and pos["block_end"] and pos["scheme"] in ("leader", "anchor")
                assert p["proposed_tm"] == p["current_tm"] + o.BUMP[p["lift"]] and p["current_tm"] == tms[p["lift"]]
                decide(client, p["id"])
                tms[p["lift"]] += o.BUMP[p["lift"]]
        if not pos["block_end"] or pos["scheme"] not in ("leader", "anchor"):
            assert [p for p in out["new_proposals"] if p["reason"] != "calibration"] == []
        assert tms_in_force(client) == tms
    # 3 bumps per macro cycle (Leader 1, Leader 2, Anchor) x 4 macro cycles
    assert tms == {"squat": 240 + 12 * 10.0, "bench": 180 + 12 * 5.0, "deadlift": 315 + 12 * 10.0, "press": 105 + 12 * 5.0}
    assert get(client, "/program").json()["completed_sessions"] == 88
    assert next_payload(client)["block"]["macro_cycle"] == 4


def test_calibration_applies_only_to_the_first_two_sessions(client):
    """Heavy reps on the flagged set of session 0 propose a TM; the same set later in the program does not."""
    tms = dict(TMS)
    out, _ = log(client, tms, seq=0, overrides={"squat:work:3": (205.0, 10)})
    # squat 205 x 10 -> 245; bench as prescribed (152.5 x 5) -> e1RM (7 reps) 188.1, 85% = 159.9, clamped up to -10% = 162.5
    assert summary(out["new_proposals"]) == [("squat", 240.0, 245.0, "calibration", 0, "pending"),
                                             ("bench", 180.0, 162.5, "calibration", 0, "pending")]
    for p in pending(client).values():
        decide(client, p["id"], "hold")
    log(client, tms, seq=1)
    for p in pending(client).values():
        decide(client, p["id"], "hold")
    out, _ = log(client, tms, seq=2, overrides={"squat:work:3": (220.0, 15)})
    assert out["new_proposals"] == []


import pytest  # noqa: E402


@pytest.mark.parametrize("reps, proposed", [(4, 215.0), (5, 215.0), (8, 230.0), (9, None), (10, 245.0), (15, 260.0)])
def test_calibration_reps_plus_two_numbers(client, reps, proposed):
    """Squat TM 240: the 85% set is 205. e1RM = 205 x (1 + (reps + 2)/30), TM = 85% of it on the 5 lb grid, clamped to
    215..260 (-10% rounded, +10% rounded down). Hand arithmetic: 5 reps -> 252.8 -> 214.9 -> 215; 8 -> 273.3 -> 232.3 -> 230;
    9 -> 280.2 -> 238.1 -> 240 (no change, no proposal); 10 -> 287.0 -> 243.9 -> 245; 15 -> 321.2 -> 273.0 -> clamped to 260.
    Under 5 reps is the flat -10% (216 -> 215), not the estimate."""
    out, _ = log(client, dict(TMS), seq=0, overrides={"squat:work:3": (205.0, reps)})
    got = [(p["current_tm"], p["proposed_tm"]) for p in out["new_proposals"] if p["lift"] == "squat"]
    assert got == ([] if proposed is None else [(240.0, proposed)])
    assert o.calibration_tm("squat", 240, 205, reps) == (240.0 if proposed is None else proposed)


def test_input_guards_through_the_api(client, db):
    tms = dict(TMS)
    # an unknown session key can never become due: permanent 422. A real key that is not due yet is a retryable 409.
    body = build_body(next_payload(client), seq=None)
    r = post(client, "/sessions", dict(body, session_key="C"))
    assert r.status_code == 422 and r.json()["detail"]["code"] == "unknown_session_key"
    r = post(client, "/sessions", dict(body, session_key="B"))
    assert r.status_code == 409 and r.json()["detail"]["code"] == "session_not_due" and r.json()["detail"]["expected_seq"] == 0
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
    # ... and once the due session lands, the same replay of key "A" with seq omitted is simply the next one
    r = post(client, "/sessions", body)
    assert r.status_code == 201 and r.json()["session"]["seq"] == 0
    # a minimum session stores its extra sets, but only the main sets count (6 of the B session's 24 deadlift/press sets)
    p1 = next_payload(client)
    out, body1 = log(client, tms, seq=1, minimum=True, overrides={"deadlift:work:3": (270.0, 6)})
    n_main = len(main_only(1, ("deadlift", "press")))
    assert (out["session"]["sets_counted"], out["session"]["sets_logged"]) == (n_main, len(body1["sets"]))
    assert n_main == 6 and out["session"]["sets_logged"] > 6
    assert [(p["lift"], p["proposed_tm"]) for p in out["new_proposals"]] == [("deadlift", 290.0), ("press", 95.0)]   # 270x6: e1RM 342, 85% = 290.7; derived from main sets only
    assert db.execute("SELECT COUNT(*) FROM set_logs l JOIN sessions s ON s.id = l.session_id WHERE s.seq = 1").fetchone()[0] == len(body1["sets"])
    assert get(client, "/program").json()["completed_sessions"] == 2
    # manual TM guards. Squat proposal (TM 240): 40 is below the 45 lb bar, 0 and -5 are not positive, 247 is off the
    # 5 lb grid -> 422 bad_tm each; more than 25% off (240 -> 305) needs confirm=true. Exactly 25% needs none (bench 180 -> 225).
    sq = next(p for p in pending(client).values() if p["lift"] == "squat")
    for bad in (40.0, 0, -5, 247.0):
        r = decide(client, sq["id"], tm=bad)
        assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_tm", bad
    r = decide(client, sq["id"], tm=305.0)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "tm_needs_confirm"
    assert (r.json()["detail"]["current_tm"], r.json()["detail"]["requested_tm"], r.json()["detail"]["max_deviation_pct"]) == (240.0, 305.0, 25)
    assert tms_in_force(client)["squat"] == 240.0 and len(get(client, "/tm-history", params={"lift": "squat"}).json()["history"]) == 1
    r = decide(client, sq["id"], tm=305.0, confirm=True)
    assert r.status_code == 200 and r.json()["tm_applied"] == 305.0
    assert tms_in_force(client)["squat"] == 305.0
    bench = pending(client)["bench"]
    r = decide(client, bench["id"], tm=225.0)
    assert r.status_code == 200 and r.json()["tm_applied"] == 225.0
    # NaN / Infinity literals are a plain 422, never a 500
    raw = '{"client_uuid": "%s", "decision": "accept", "tm": NaN}' % new_uuid()
    r = client.post(f"/api/v2/tm-proposals/{pending(client)['deadlift']['id']}/decision", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 422
