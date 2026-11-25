"""TM progression: Epley, calibration, cycle-end and TM-test proposals (docs/plan-sprint1.md 4.5 and 7.1)."""
import pytest

from app.program.config import load_program
from app.program.position import position_for
from app.program.prescription import prescribe_session
from app.program.progression import (
    TopSetResult, adjust_tm, derive_proposals, epley_e1rm, propose_calibration, propose_cycle_end,
    propose_tm_test, top_set_results,
)

P = load_program()
TMS = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
CAL_POS = {"squat": 0, "bench": 0, "deadlift": 1, "press": 1}


def calibrate(lift, weight, reps, tm=None):
    pos = position_for(P, CAL_POS[lift])
    return propose_calibration(P, pos, lift, TMS[lift] if tm is None else tm, TopSetResult(lift, weight, reps))


# lift, weight, reps, e1rm, raw TM, proposed. The e1RM counts reps + 2 (RIR-adjusted Epley).
CAL_TABLE = [
    ("squat", 205, 8, 273.33, 232.33, 230),
    ("squat", 205, 10, 287.00, 243.95, 245),
    ("squat", 205, 12, 300.67, 255.57, 255),
    ("squat", 205, 5, 252.83, 214.91, 215),       # lowest window value (-10% = 216 rounds to 215), not clamped
    ("squat", 205, 20, 355.33, 302.03, 260),      # clamped down (+10% = 264, grid 260)
    ("bench", 152.5, 8, 203.33, 172.83, 172.5),
    ("bench", 152.5, 5, 188.08, 159.87, 162.5),   # clamped up (162 -> 162.5)
    ("deadlift", 270, 6, 342.00, 290.70, 290),
    ("deadlift", 270, 10, 378.00, 321.30, 320),
    ("press", 90, 10, 126.00, 107.10, 107.5),
]


@pytest.mark.parametrize("lift, weight, reps, e1rm, raw, proposed", CAL_TABLE)
def test_calibration_table(lift, weight, reps, e1rm, raw, proposed):
    p = calibrate(lift, weight, reps)
    assert p is not None
    assert p.proposed_tm == proposed
    assert p.current_tm == TMS[lift]
    assert (p.lift, p.reason, p.trigger_seq) == (lift, "calibration", CAL_POS[lift])
    assert p.detail["e1rm"] == e1rm
    assert p.detail["raw_tm"] == raw
    assert p.detail["weight"] == weight and p.detail["reps"] == reps


@pytest.mark.parametrize("lift, weight, expected_window", [
    ("squat", 205, (215, 260)), ("bench", 152.5, (162.5, 197.5)), ("deadlift", 270, (285, 345)), ("press", 90, (95, 115)),
])
def test_clamp_window_is_minus_ten_rounded_to_nearest_and_plus_ten_rounded_down(lift, weight, expected_window):
    d = calibrate(lift, weight, 8).detail
    assert (d["lo"], d["hi"]) == expected_window


def test_clamped_flag():
    assert calibrate("bench", 152.5, 5).detail["clamped"] is True
    assert calibrate("squat", 205, 20).detail["clamped"] is True
    assert calibrate("squat", 205, 8).detail["clamped"] is False
    assert calibrate("squat", 205, 5).detail["clamped"] is False


@pytest.mark.parametrize("lift, weight, proposed", [("squat", 205, 215), ("bench", 152.5, 162.5)])
def test_fewer_than_five_reps_proposes_minus_ten_percent(lift, weight, proposed):
    for reps in (0, 1, 4):
        p = calibrate(lift, weight, reps)
        assert p.proposed_tm == proposed
        assert p.reason == "calibration"
        assert p.detail["reps"] == reps


def test_five_reps_is_not_a_fail():
    assert "min_reps" not in calibrate("squat", 205, 5).detail      # went through the e1RM path
    assert "min_reps" in calibrate("squat", 205, 4).detail


def test_calibration_not_proposed_outside_calibration_lifts():
    assert propose_calibration(P, position_for(P, 2), "squat", 240, TopSetResult("squat", 205, 8)) is None
    assert propose_calibration(P, position_for(P, 22), "squat", 240, TopSetResult("squat", 205, 8)) is None
    # deadlift is not a calibration lift in session A
    assert propose_calibration(P, position_for(P, 0), "deadlift", 315, TopSetResult("deadlift", 270, 6)) is None


def test_calibration_none_when_proposal_equals_current_tm():
    # squat TM 230, 205 x 8 -> raw 232.33 -> 230 == TM
    assert calibrate("squat", 205, 8, tm=230.0) is None
    # a fail that rounds back to the TM: -10% of 50 is 45
    assert calibrate("squat", 205, 4, tm=215.0) is not None
    pos = position_for(P, 0)
    assert propose_calibration(P, pos, "bench", 162.5, TopSetResult("bench", 152.5, 4)) is not None  # 146.25 -> 147.5


def test_calibration_lift_mismatch_raises():
    with pytest.raises(ValueError):
        propose_calibration(P, position_for(P, 0), "squat", 240, TopSetResult("bench", 205, 8))


def test_current_tm_is_float_even_for_int_input():
    p = calibrate("squat", 205, 8, tm=240)
    assert isinstance(p.current_tm, float)


def test_epley():
    assert epley_e1rm(205, 8) == pytest.approx(259.6666666667)
    assert epley_e1rm(100, 0) == 100
    assert epley_e1rm(100, 30) == 200
    assert epley_e1rm(152.5, 8) == pytest.approx(193.1666667)
    assert epley_e1rm(205, 8, rir=2) == pytest.approx(273.3333333)       # reps + rir


@pytest.mark.parametrize("lift, tm, pct, expected", [
    ("squat", 250, -10, 225), ("bench", 185, -10, 167.5), ("deadlift", 325, -10, 295), ("press", 110, -10, 100),
    ("squat", 240, -10, 215), ("bench", 180, -10, 162.5), ("squat", 240, 10, 265),
])
def test_adjust_tm(lift, tm, pct, expected):
    assert adjust_tm(P, lift, tm, pct) == expected


# ---- cycle end ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("seq", [5, 11, 19])
def test_cycle_end_proposals(seq):
    out = propose_cycle_end(P, position_for(P, seq), TMS)
    assert [(p.lift, p.proposed_tm) for p in out] == [("squat", 250.0), ("bench", 185.0), ("deadlift", 325.0), ("press", 110.0)]
    assert all(p.reason == "cycle_end" and p.trigger_seq == seq for p in out)
    assert [p.current_tm for p in out] == [240.0, 180.0, 315.0, 105.0]
    assert [p.detail["increment"] for p in out] == [10.0, 5.0, 10.0, 5.0]
    assert out[0].detail["block_key"] == position_for(P, seq).block_key


@pytest.mark.parametrize("seq", [12, 13, 21, 20, 4, 0, 1, 2, 3, 10, 14, 18, 22, 26, 34])
def test_no_cycle_end_proposals_elsewhere(seq):
    # 12/13 deload, 20/21 tm_test, everything else is not a block end
    assert propose_cycle_end(P, position_for(P, seq), TMS) == []


def test_cycle_end_in_second_macro_cycle():
    assert [p.trigger_seq for p in propose_cycle_end(P, position_for(P, 27), TMS)] == [27] * 4
    assert propose_cycle_end(P, position_for(P, 35), TMS) == []       # deload again


def test_cycle_end_uses_the_tms_in_force():
    tms = {**TMS, "squat": 215.0, "bench": 162.5}
    out = propose_cycle_end(P, position_for(P, 5), tms)
    assert [p.proposed_tm for p in out] == [225.0, 167.5, 325.0, 110.0]


def test_cycle_end_missing_tm_raises():
    with pytest.raises(ValueError):
        propose_cycle_end(P, position_for(P, 5), {"squat": 240.0})


# ---- TM test ------------------------------------------------------------------------------------------

def tm_results(reps_by_lift):
    return {l: TopSetResult(l, TMS_AT_TEST[l], r) for l, r in reps_by_lift.items()}


TMS_AT_TEST = {"squat": 250.0, "bench": 185.0, "deadlift": 325.0, "press": 110.0}


def test_tm_test_fails_at_two_reps():
    all_fail = tm_results(dict.fromkeys(TMS_AT_TEST, 2))
    out = propose_tm_test(P, position_for(P, 20), TMS_AT_TEST, all_fail)      # session A: squat, bench
    assert [(p.lift, p.current_tm, p.proposed_tm) for p in out] == [("squat", 250.0, 225.0), ("bench", 185.0, 167.5)]
    assert all(p.reason == "tm_test_fail" and p.trigger_seq == 20 for p in out)
    assert out[0].detail == {"weight": 250.0, "reps": 2, "min_reps": 3, "prescribed_weight": None,
                             "lighter_than_prescribed": False}
    out = propose_tm_test(P, position_for(P, 21), TMS_AT_TEST, all_fail)      # session B: deadlift, press
    assert [(p.lift, p.current_tm, p.proposed_tm) for p in out] == [("deadlift", 325.0, 295.0), ("press", 110.0, 100.0)]
    assert all(p.trigger_seq == 21 for p in out)


@pytest.mark.parametrize("reps", [3, 4, 5, 8])
def test_tm_test_enough_reps_gives_nothing(reps):
    assert propose_tm_test(P, position_for(P, 21), TMS_AT_TEST, tm_results(dict.fromkeys(TMS_AT_TEST, reps))) == []


def test_tm_test_is_per_lift_and_ignores_missing_results():
    out = propose_tm_test(P, position_for(P, 21), TMS_AT_TEST, tm_results({"squat": 2, "deadlift": 3, "press": 0}))
    assert [(p.lift, p.proposed_tm) for p in out] == [("press", 100.0)]
    assert propose_tm_test(P, position_for(P, 21), TMS_AT_TEST, {}) == []


def test_tm_test_session_a_squat_fail():
    out = propose_tm_test(P, position_for(P, 20), TMS_AT_TEST, tm_results({"squat": 1}))
    assert [(p.lift, p.proposed_tm, p.trigger_seq) for p in out] == [("squat", 225.0, 20)]


@pytest.mark.parametrize("seq", [0, 5, 12, 13, 14, 19, 22])
def test_tm_test_nothing_outside_a_test_block(seq):
    assert propose_tm_test(P, position_for(P, seq), TMS_AT_TEST, tm_results(dict.fromkeys(TMS_AT_TEST, 0))) == []


# ---- derive_proposals ---------------------------------------------------------------------------------

def test_derive_calibration_session_a():
    res = {"squat": TopSetResult("squat", 205, 8), "bench": TopSetResult("bench", 152.5, 8)}
    out = derive_proposals(P, position_for(P, 0), TMS, res)
    assert [(p.lift, p.current_tm, p.proposed_tm, p.reason) for p in out] == [
        ("squat", 240.0, 230.0, "calibration"), ("bench", 180.0, 172.5, "calibration")]


def test_derive_calibration_session_b():
    res = {"deadlift": TopSetResult("deadlift", 270, 6), "press": TopSetResult("press", 90, 7)}
    out = derive_proposals(P, position_for(P, 1), TMS, res)
    assert [(p.lift, p.proposed_tm) for p in out] == [("deadlift", 290.0), ("press", 100.0)]
    assert all(p.trigger_seq == 1 for p in out)


def test_derive_skips_lifts_without_results_and_unchanged_tms():
    assert derive_proposals(P, position_for(P, 0), TMS, {}) == []
    out = derive_proposals(P, position_for(P, 0), {**TMS, "squat": 230.0}, {
        "squat": TopSetResult("squat", 205, 8), "bench": TopSetResult("bench", 152.5, 8)})
    assert [p.lift for p in out] == ["bench"]


def test_derive_ordinary_sessions_produce_nothing():
    res = {l: TopSetResult(l, 100, 5) for l in TMS}
    for seq in (2, 3, 4, 6, 7, 12, 14, 15, 18):
        assert derive_proposals(P, position_for(P, seq), TMS, res) == []


def test_derive_cycle_end_and_deload_end():
    assert [p.reason for p in derive_proposals(P, position_for(P, 5), TMS, {})] == ["cycle_end"] * 4
    assert derive_proposals(P, position_for(P, 13), TMS, {}) == []


def test_derive_tm_test_end_includes_only_fails():
    res = {"deadlift": TopSetResult("deadlift", 325, 2), "press": TopSetResult("press", 110, 3)}
    out = derive_proposals(P, position_for(P, 21), TMS_AT_TEST, res)
    assert [(p.lift, p.proposed_tm, p.reason) for p in out] == [("deadlift", 295.0, "tm_test_fail")]


def test_derive_order_is_calibration_then_cycle_end_then_tm_test():
    # Synthetic program where the first wave is also a block end and a calibration wave: one-session wave.
    import copy
    import tomllib
    from app.program.config import default_program_path
    from app.program.config_parse import parse_program
    with open(default_program_path(), "rb") as fh:
        raw = tomllib.load(fh)
    raw = copy.deepcopy(raw)
    raw["program"]["session_order"] = ["A"]
    raw["calibration"]["sessions"] = 1
    raw["schemes"]["leader"]["waves"] = raw["schemes"]["leader"]["waves"][:1]
    prog = parse_program(raw)
    pos = position_for(prog, 0)
    assert pos.is_block_end and pos.calibration_lifts == ("squat", "bench")
    out = derive_proposals(prog, pos, TMS, {"squat": TopSetResult("squat", 205, 8), "bench": TopSetResult("bench", 152.5, 8)})
    assert [p.reason for p in out] == ["calibration", "calibration"] + ["cycle_end"] * 4


def test_derive_missing_tm_raises():
    with pytest.raises(ValueError):
        derive_proposals(P, position_for(P, 0), {"bench": 180.0}, {"squat": TopSetResult("squat", 205, 8)})


def test_proposals_are_frozen():
    p = calibrate("squat", 205, 8)
    with pytest.raises(Exception):
        p.proposed_tm = 1.0


def test_proposed_tms_always_on_the_lift_grid():
    import random
    from fractions import Fraction
    rng = random.Random(99)
    for _ in range(300):
        lift = rng.choice(list(CAL_POS))
        tm = P.lifts[lift].step * rng.randint(20, 120)
        weight = P.lifts[lift].step * rng.randint(10, 100)
        reps = rng.randint(0, 25)
        p = calibrate(lift, weight, reps, tm=tm)
        if p is None:
            continue
        step = Fraction(str(P.lifts[lift].step))
        assert Fraction(str(p.proposed_tm)) % step == 0
        assert p.proposed_tm != p.current_tm
        if reps >= 5:
            assert p.detail["lo"] <= p.proposed_tm <= p.detail["hi"]
        else:
            assert p.proposed_tm < tm                       # a fail always lowers the TM


# ---- top_set_results (minimum sessions) ---------------------------------------------------------------

def test_top_set_results_picks_the_last_main_set():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    logged = {"squat:work:1": (155, 5), "squat:work:2": (180, 5), "squat:work:3": (205, 8),
              "bench:work:1": (117.5, 5), "bench:work:2": (135, 5), "bench:work:3": (152.5, 9),
              "squat:supplemental:1": (155, 5)}
    res = top_set_results(rx, logged)
    assert res == {"squat": TopSetResult("squat", 205.0, 8, "squat:work:3"),
                   "bench": TopSetResult("bench", 152.5, 9, "bench:work:3")}


def test_minimum_session_logging_only_main_sets_gives_the_same_proposals():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    full = {s.slot: (s.weight, 8 if s.calibration else s.reps) for lp in rx.lifts for s in lp.sets}
    minimum = {slot: full[slot] for slot in rx.expected_slots(minimum=True)}
    a = derive_proposals(P, rx.position, TMS, top_set_results(rx, full))
    b = derive_proposals(P, rx.position, TMS, top_set_results(rx, minimum))
    assert a == b and len(a) == 2


def test_top_set_results_requires_the_last_main_set_and_never_falls_back():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    # stopped early: only the 65% and 75% sets logged -> no top set, so no calibration proposal
    partial = {"squat:work:1": (155, 5), "squat:work:2": (180, 5), "squat:warmup:1": (95, 5)}
    assert top_set_results(rx, partial) == {}
    assert derive_proposals(P, rx.position, TMS, top_set_results(rx, partial)) == []
    assert top_set_results(rx, {}) == {}
    assert top_set_results(rx, {"face_pull:1": (50, 12)}) == {}
    # one lift complete, the other partial: only the complete one is reported
    res = top_set_results(rx, {**partial, "bench:work:3": (152.5, 8)})
    assert list(res) == ["bench"]


def test_tm_test_top_set_is_the_100_percent_slot():
    rx = prescribe_session(P, TMS_AT_TEST, position_for(P, 20))
    res = top_set_results(rx, {"squat:work:3": (225, 5), "squat:work:4": (250, 2)})
    assert res["squat"] == TopSetResult("squat", 250.0, 2, "squat:work:4")
    assert top_set_results(rx, {"squat:work:3": (225, 5)}) == {}      # the 100% set was not done


def test_top_set_results_uses_the_logged_weight_and_the_amrap_set():
    rx = prescribe_session(P, TMS, position_for(P, 14))
    res = top_set_results(rx, {"squat:amrap:1": (200, 7), "squat:work:2": (180, 5)})
    assert res["squat"] == TopSetResult("squat", 200.0, 7, "squat:amrap:1")


# --- review r2 fixes: slot guard, input validation -------------------------------------------------

def test_top_slot_matches_the_last_main_set_of_every_position():
    from app.program.prescription import top_slot
    for seq in range(P.sessions_per_macro * 2):
        pos = position_for(P, seq)
        rx = prescribe_session(P, TMS, pos)
        for lp in rx.lifts:
            assert top_slot(P, pos, lp.lift) == [s for s in lp.sets if s.main][-1].slot


def test_proposals_ignore_a_result_whose_slot_is_not_the_top_slot():
    pos = position_for(P, 0)
    early = TopSetResult("squat", 155, 5, "squat:work:1")
    assert propose_calibration(P, pos, "squat", 240, early) is None
    assert propose_calibration(P, pos, "squat", 240, TopSetResult("squat", 205, 8, "squat:work:3")).proposed_tm == 230.0
    assert derive_proposals(P, pos, TMS, {"squat": early}) == []
    test_pos = position_for(P, 20)
    assert propose_tm_test(P, test_pos, TMS_AT_TEST, {"squat": TopSetResult("squat", 170, 0, "squat:work:3")}) == []
    assert len(propose_tm_test(P, test_pos, TMS_AT_TEST, {"squat": TopSetResult("squat", 250, 0, "squat:work:4")})) == 1


def test_garbage_top_sets_raise_value_error():
    for bad in (TopSetResult("squat", 0, 8), TopSetResult("squat", -5, 8), TopSetResult("squat", float("nan"), 8),
                TopSetResult("squat", 205, -1), TopSetResult("squat", 205, 8.5), TopSetResult("squat", True, 8),
                TopSetResult("squat", 205, True)):
        with pytest.raises(ValueError):
            propose_calibration(P, position_for(P, 0), "squat", 240, bad)
        with pytest.raises(ValueError):
            propose_tm_test(P, position_for(P, 20), TMS_AT_TEST, {"squat": bad})


# ---- RIR-adjusted calibration boundaries (spec: reps + 2) ------------------------------------------------

@pytest.mark.parametrize("lift, weight, tm, reps, expected", [
    # Squat TM 240, 85% set 205: 9 reps holds the TM (no proposal), 10 gives 245, 14 is capped at +10% (264 -> 260)
    ("squat", 205, 240, 5, 215), ("squat", 205, 240, 9, None), ("squat", 205, 240, 10, 245), ("squat", 205, 240, 14, 260),
    # Bench TM 180, 85% set 152.5
    ("bench", 152.5, 180, 9, 177.5), ("bench", 152.5, 180, 10, 182.5),
])
def test_calibration_rir_boundaries(lift, weight, tm, reps, expected):
    p = calibrate(lift, weight, reps, tm=tm)
    assert (p.proposed_tm if p else None) == expected


def test_calibration_detail_records_the_rir_and_counts_reps_plus_two():
    d = calibrate("squat", 205, 10).detail
    assert d["rir"] == 2 and d["reps"] == 10                         # the logged reps stay as logged
    assert d["e1rm"] == pytest.approx(205 * (1 + 12 / 30), abs=0.01)


def test_upper_clamp_never_exceeds_the_cap_after_rounding():
    for reps in range(5, 40):
        p = calibrate("squat", 205, reps)
        if p:
            assert p.proposed_tm <= 240 * 1.1


def test_fewer_than_five_actual_reps_still_fails_even_though_rir_adds_two():
    assert calibrate("squat", 205, 4).proposed_tm == 215.0 and "min_reps" in calibrate("squat", 205, 4).detail


# ---- TM test: a lighter top set never passes -----------------------------------------------------------------

def test_tm_test_lighter_than_prescribed_fails_even_with_enough_reps():
    res = {"squat": TopSetResult("squat", 245.0, 5, "squat:work:4", prescribed_weight=250.0)}
    out = propose_tm_test(P, position_for(P, 20), TMS_AT_TEST, res)
    assert [(p.lift, p.proposed_tm) for p in out] == [("squat", 225.0)]
    assert out[0].detail["lighter_than_prescribed"] is True and out[0].detail["prescribed_weight"] == 250.0


@pytest.mark.parametrize("weight", [250.0, 252.5, 300.0])
def test_tm_test_at_or_above_prescribed_with_three_reps_passes(weight):
    res = {"squat": TopSetResult("squat", weight, 3, "squat:work:4", prescribed_weight=250.0)}
    assert propose_tm_test(P, position_for(P, 20), TMS_AT_TEST, res) == []


def test_tm_test_at_prescribed_but_two_reps_still_fails():
    res = {"squat": TopSetResult("squat", 250.0, 2, "squat:work:4", prescribed_weight=250.0)}
    out = propose_tm_test(P, position_for(P, 20), TMS_AT_TEST, res)
    assert out[0].detail["lighter_than_prescribed"] is False


def test_top_set_results_carries_the_prescribed_weight_and_fills_a_missing_weight():
    rx = prescribe_session(P, TMS_AT_TEST, position_for(P, 20))
    res = top_set_results(rx, {"squat:work:4": (None, 4)})
    assert res["squat"].weight == 250.0 and res["squat"].prescribed_weight == 250.0 and res["squat"].reps == 4
    assert top_set_results(rx, {"squat:work:4": (0, 4)})["squat"].weight == 250.0
    # the loaded weight (plate plan) wins over the nominal one as the prescribed weight
    res = top_set_results(rx, {"squat:work:4": (None, 4)}, {"squat:work:4": 247.5})
    assert res["squat"].weight == 247.5 and res["squat"].prescribed_weight == 247.5
