"""Chunk 3: a whole macro cycle through the API (plan 7.3, "End-of-cycle flow")."""
from decimal import ROUND_HALF_UP, Decimal

from app.program.position import position_for
from app.program.prescription import prescribe_session
from tests.api_helpers import (
    accept_all_pending, assert_payload_invariants, build_body, decide, get, lift_sets, log_next, next_payload, post,
    top_slot, work_weights,
)

CAL_A = {"squat:work:3": (205.0, 6), "bench:work:3": (152.5, 6)}
CAL_B = {"deadlift:work:3": (270.0, 5), "press:work:3": (90.0, 7)}


def half_up(value: Decimal, step: str) -> float:
    """Independent oracle: round half up to a step grid with Decimal."""
    s = Decimal(step)
    return float((value / s).to_integral_value(ROUND_HALF_UP) * s)


def pending(client):
    return get(client, "/tm-proposals").json()["proposals"]


def tms_in_force(client) -> dict[str, float]:
    return {k: v["tm"] for k, v in get(client, "/program").json()["tms"].items()}


def check_payload_against_engines(client, program, seq):
    """The payload's sets are exactly the engine prescription for the TMs in force, loaded by the plate engine."""
    p = next_payload(client)
    assert p["seq"] == seq and p["session_key"] == "AB"[seq % 2]
    assert_payload_invariants(p, program)
    rx = prescribe_session(program, tms_in_force(client), position_for(program, seq))
    assert [l["lift"] for l in p["lifts"]] == [lp.lift for lp in rx.lifts]
    for lp, lift in zip(rx.lifts, p["lifts"]):
        assert [s["slot"] for s in lift["sets"]] == [s.slot for s in lp.sets]
        for s, got in zip(lp.sets, lift["sets"]):
            assert got["nominal_weight"] == s.weight and got["exact_weight"] == s.exact
            assert got["calibration"] is s.calibration and got["amrap"] is s.amrap and got["main"] is s.main
            if s.kind == "warmup":
                assert got["weight"] == s.weight or abs(got["weight"] - s.exact) <= program.warmups.max_adjust
            else:
                assert got["weight"] == s.weight          # work and supplemental weights are never moved (all loadable)
    assert [a["key"] for a in p["accessories"]] == [a.key for a in rx.accessories]
    return p


def test_full_macro_cycle(client, program):
    # ---- sessions 0-5: leader 1, calibration decisions left pending
    for seq in range(6):
        check_payload_against_engines(client, program, seq)
        out = log_next(client, overrides=CAL_A if seq == 0 else CAL_B if seq == 1 else None)
        assert out["session"]["seq"] == seq
        if seq < 2:
            assert len(out["new_proposals"]) == 2
        elif seq < 5:
            assert out["new_proposals"] == []
    assert out["session"]["session_key"] == "B"
    cycle_end = out["new_proposals"]
    assert [(p["lift"], p["current_tm"], p["proposed_tm"], p["reason"], p["trigger_seq"], p["status"]) for p in cycle_end] == [
        ("squat", 240.0, 250.0, "cycle_end", 5, "pending"), ("bench", 180.0, 185.0, "cycle_end", 5, "pending"),
        ("deadlift", 315.0, 325.0, "cycle_end", 5, "pending"), ("press", 105.0, 110.0, "cycle_end", 5, "pending")]
    assert cycle_end[0]["detail"] == {"block_key": "leader_1", "increment": 10.0}
    # the undecided calibration proposals were superseded, one pending proposal per lift
    sup = get(client, "/tm-proposals", params={"status": "superseded"}).json()["proposals"]
    assert [(p["lift"], p["reason"]) for p in sup] == [(l, "calibration") for l in ("squat", "bench", "deadlift", "press")]
    assert [p["lift"] for p in pending(client)] == ["squat", "bench", "deadlift", "press"]
    assert next_payload(client)["pending_proposal_count"] == 4

    # ---- accept the bumps: leader 1 repeats at the new TMs from seq 6
    accept_all_pending(client)
    assert tms_in_force(client) == {"squat": 250.0, "bench": 185.0, "deadlift": 325.0, "press": 110.0}
    p6 = check_payload_against_engines(client, program, 6)
    assert (p6["block"]["key"], p6["block"]["wave_number"]) == ("leader_2", 1)
    assert work_weights(p6, "squat") == [165, 190, 215]
    assert work_weights(p6, "bench") == [120, 140, 157.5]
    log_next(client)
    p7 = check_payload_against_engines(client, program, 7)
    assert work_weights(p7, "deadlift") == [210, 245, 275]
    assert work_weights(p7, "press") == [72.5, 82.5, 92.5]
    log_next(client)

    # ---- leader 2 (seq 8-11): another bump at 11
    for seq in range(8, 12):
        check_payload_against_engines(client, program, seq)
        out = log_next(client)
    assert [(p["lift"], p["proposed_tm"], p["trigger_seq"]) for p in out["new_proposals"]] == [
        ("squat", 260.0, 11), ("bench", 190.0, 11), ("deadlift", 335.0, 11), ("press", 115.0, 11)]
    accept_all_pending(client)

    # ---- deload (seq 12-13): 70/80/90/100, no supplemental, no proposals
    p12 = check_payload_against_engines(client, program, 12)
    assert p12["block"]["kind"] == "deload" and p12["block"]["waves_in_block"] == 1
    assert work_weights(p12, "squat") == [half_up(Decimal(260) * pct / 100, "5") for pct in (70, 80, 90, 100)] == [180, 210, 235, 260]
    assert not any(s["kind"] == "supplemental" for s in lift_sets(p12, "squat"))
    assert log_next(client)["new_proposals"] == []
    check_payload_against_engines(client, program, 13)
    out = log_next(client)
    assert out["new_proposals"] == [] and out["next"] == {"seq": 14, "session_key": "A"}

    # ---- anchor (seq 14-19): + sets, bump at the end
    p14 = check_payload_against_engines(client, program, 14)
    assert p14["block"]["kind"] == "anchor"
    amrap = [s for s in lift_sets(p14, "squat") if s["amrap"]]
    assert [s["slot"] for s in amrap] == ["squat:amrap:1"] and amrap[0]["main"] and amrap[0]["calibration"] is False
    for seq in range(14, 20):
        if seq > 14:
            check_payload_against_engines(client, program, seq)
        out = log_next(client, overrides={"squat:amrap:1": 9} if seq == 14 else None)
        assert (out["new_proposals"] == []) == (seq != 19)
    assert [(p["lift"], p["proposed_tm"]) for p in out["new_proposals"]] == [
        ("squat", 270.0), ("bench", 195.0), ("deadlift", 345.0), ("press", 120.0)]
    accept_all_pending(client)

    # ---- TM test (seq 20-21): squat gets 2 reps at 100%, bench exactly 3 (enough)
    p20 = check_payload_against_engines(client, program, 20)
    assert p20["block"]["kind"] == "tm_test"
    top = top_slot(p20, "squat")
    assert top == "squat:work:4" and lift_sets(p20, "squat")[-1]["weight"] == 270.0 and lift_sets(p20, "squat")[-1]["pct"] == 100
    out = post(client, "/sessions", build_body(p20, overrides={top: 2, top_slot(p20, "bench"): 3})).json()
    assert [(p["lift"], p["current_tm"], p["proposed_tm"], p["reason"]) for p in out["new_proposals"]] == [
        ("squat", 270.0, half_up(Decimal(270) * Decimal("0.9"), "5"), "tm_test_fail")]
    assert out["new_proposals"][0]["proposed_tm"] == 245.0
    assert out["new_proposals"][0]["detail"] == {"weight": 270.0, "reps": 2, "min_reps": 3, "prescribed_weight": 270.0,
                                                       "lighter_than_prescribed": False}
    p21 = check_payload_against_engines(client, program, 21)
    out = post(client, "/sessions", build_body(p21, overrides={top_slot(p21, "deadlift"): 5, top_slot(p21, "press"): 2})).json()
    assert [(p["lift"], p["proposed_tm"]) for p in out["new_proposals"]] == [("press", half_up(Decimal(120) * Decimal("0.9"), "2.5"))]
    assert out["new_proposals"][0]["proposed_tm"] == 107.5
    assert out["next"] == {"seq": 22, "session_key": "A"}

    # ---- decisions: accept the squat drop, hold the press drop
    squat_fail, press_fail = pending(client)
    assert (squat_fail["lift"], press_fail["lift"]) == ("squat", "press")
    decide(client, squat_fail["id"])
    decide(client, press_fail["id"], "hold")

    # ---- the next macro cycle starts over at Leader 1
    prog = get(client, "/program").json()
    pos = prog["position"]
    assert (pos["seq"], pos["session_key"], pos["macro_cycle"], pos["block_key"], pos["wave_number"]) == (22, "A", 1, "leader_1", 1)
    assert pos["calibration_lifts"] == [] and pos["is_block_end"] is False
    assert [(b["key"], b["first_seq"], b["last_seq"]) for b in prog["blocks"]][:2] == [("leader_1", 22, 27), ("leader_2", 28, 33)]
    p22 = check_payload_against_engines(client, program, 22)
    assert p22["block"]["macro_cycle"] == 1 and not any(s["calibration"] for l in p22["lifts"] for s in l["sets"])
    assert p22["tms"] == {"squat": 245.0, "bench": 195.0}
    assert work_weights(p22, "squat") == [half_up(Decimal(245) * pct / 100, "5") for pct in (65, 75, 85)] == [160, 185, 210]
    assert tms_in_force(client)["press"] == 120.0
    assert get(client, "/program").json()["completed_sessions"] == 22
    # every session left exactly one stored row
    assert [s["seq"] for s in prog["recent_sessions"]] == list(range(21, 11, -1))


def test_calibration_proposals_decided_before_cycle_end_are_kept_in_history(client):
    log_next(client, overrides=CAL_A)
    log_next(client, overrides=CAL_B)
    accept_all_pending(client)                     # 220 / 165 / 285 / 100 from seq 2
    for _ in range(4):
        out = log_next(client)
    assert [(p["lift"], p["current_tm"], p["proposed_tm"]) for p in out["new_proposals"]] == [
        ("squat", 220.0, 230.0), ("bench", 165.0, 170.0), ("deadlift", 285.0, 295.0), ("press", 100.0, 105.0)]
    assert get(client, "/tm-proposals", params={"status": "superseded"}).json()["proposals"] == []
    accepted = get(client, "/tm-proposals", params={"status": "accepted"}).json()["proposals"]
    assert len(accepted) == 4 and {p["reason"] for p in accepted} == {"calibration"}


def test_deload_and_non_final_sessions_produce_no_proposals(client):
    seen = []
    for seq in range(14):
        out = log_next(client)
        seen.append((seq, len(out["new_proposals"])))
    assert [n for s, n in seen if s in (2, 3, 4, 6, 7, 8, 9, 10, 12, 13)] == [0] * 10
    assert [n for s, n in seen if s in (0, 1)] == [2, 2]          # default 5-rep calibration drops the TMs
    assert [n for s, n in seen if s in (5, 11)] == [4, 4]


def test_minimum_sessions_throughout_do_not_break_progression(client):
    """A session of main sets only counts for position and for proposals at block ends."""
    for seq in range(6):
        p = next_payload(client)
        main = {s["slot"] for l in p["lifts"] for s in l["sets"] if s["main"]}
        out = post(client, "/sessions", build_body(p, only=main, minimum=True)).json()
        assert out["session"]["seq"] == seq
    assert len(out["new_proposals"]) == 4 and out["new_proposals"][0]["reason"] == "cycle_end"
