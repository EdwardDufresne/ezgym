"""Independent review r2 of chunk 1 (program engine).

Oracles here are deliberately different from r1: Decimal ROUND_HALF_UP and integer arithmetic instead of
Fractions, hand-typed copies of the spec tables, a plan-section-7.1 literal check, sweeps over many TMs, and
a brute-force plate-loadability check. Tests marked xfail (strict=False) are defects or spec/plan gaps found
in review; if one is fixed it shows up as XPASS.
"""
import copy
import itertools
import pathlib
import tomllib
from decimal import ROUND_HALF_UP, Decimal as D

import pytest

from app.program.config import ConfigError, load_program
from app.program.config_parse import parse_program
from app.program.position import position_after, position_for
from app.program.prescription import prescribe_session
from app.program.progression import (
    TopSetResult, derive_proposals, epley_e1rm, propose_calibration, propose_cycle_end, propose_tm_test,
    top_set_results,
)

P = load_program()
TOML = pathlib.Path(__file__).resolve().parents[1] / "programs" / "newborn_531.toml"
RAW = tomllib.loads(TOML.read_text())
LIFTS = ("squat", "bench", "deadlift", "press")
STEP = {"squat": D(5), "bench": D("2.5"), "deadlift": D(5), "press": D("2.5")}
INC = {"squat": 10, "bench": 5, "deadlift": 10, "press": 5}
TMS = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
SESSION_LIFTS = {"A": ("squat", "bench"), "B": ("deadlift", "press")}

LEADER = [(65, 75, 85), (70, 80, 90), (75, 85, 95)]
ANCHOR = [(65, 75, 85), (70, 80, 90), (75, 85, 95)]       # same percentages, different reps
ANCHOR_REPS = [(5, 5, 5), (3, 3, 3), (5, 3, 1)]
DELOAD = [(70, 80, 90, 100)]
TMTEST = [(70, 80, 90, 100)]
# (block, work pcts per wave, supplemental (sets, reps) or None, wave count)
MACRO = [("leader_1", LEADER, (5, 5)), ("leader_2", LEADER, (5, 5)), ("deload", DELOAD, None),
         ("anchor", ANCHOR, (3, 5)), ("tm_test", TMTEST, None)]


def hu(x, step) -> D:
    """Round half up to a multiple of step with Decimal (independent of the engine's Fraction code)."""
    return (D(x) / step).quantize(D(1), rounding=ROUND_HALF_UP) * step


def wt(tm, pct, lift) -> float:
    return float(max(D(45), hu(D(str(tm)) * pct / 100, STEP[lift])))


def macro_walk(n):
    """Sessions 0..n-1 walked one at a time. yields (seq, session, macro, block, wave, pcts, supp)."""
    seq = 0
    macro = 0
    while seq < n:
        for block, waves, supp in MACRO:
            for wave, pcts in enumerate(waves):
                for session in "AB":
                    if seq >= n:
                        return
                    yield seq, session, macro, block, wave, pcts, supp
                    seq += 1
        macro += 1


# ------------------------------------------------------------------------------------------------ position

def test_wave_lengths_per_block_counted_in_sessions():
    counts = {}
    for seq, session, macro, block, wave, pcts, supp in macro_walk(22):
        counts[block] = counts.get(block, 0) + 1
    assert counts == {"leader_1": 6, "leader_2": 6, "deload": 2, "anchor": 6, "tm_test": 2}


@pytest.mark.parametrize("n", range(0, 90))
def test_position_after_range_equals_position_for_and_walk(n):
    pos = position_after(P, range(n))
    assert pos == position_for(P, n)
    walked = list(macro_walk(n + 1))[-1]
    seq, session, macro, block, wave, pcts, supp = walked
    assert (pos.seq, pos.session_key, pos.macro_cycle, pos.block_key, pos.wave) == (seq, session, macro, block, wave)


def test_wave_not_advanced_until_both_a_and_b_done():
    for n in range(0, 44, 2):                       # before an A: wave w; after A only: still wave w; after B: next
        a = position_for(P, n)
        b = position_for(P, n + 1)
        nxt = position_for(P, n + 2)
        assert b.macro_wave == a.macro_wave and not a.is_wave_end and b.is_wave_end
        assert a.session_key == "A" and b.session_key == "B"
        assert nxt.macro_wave == (a.macro_wave + 1) % 11 or (nxt.macro_wave == 0 and a.macro_wave == 10)


def test_block_end_exactly_at_spec_seqs_over_three_macros():
    ends = [s for s in range(66) if position_for(P, s).is_block_end]
    assert ends == [5, 11, 13, 19, 21, 27, 33, 35, 41, 43, 49, 55, 57, 63, 65]
    assert [s for s in range(66) if position_for(P, s).is_wave_end] == list(range(1, 66, 2))


def test_calibration_lifts_only_first_two_sessions_ever():
    flagged = {s: position_for(P, s).calibration_lifts for s in range(70)}
    assert flagged[0] == ("squat", "bench") and flagged[1] == ("deadlift", "press")
    assert all(v == () for s, v in flagged.items() if s >= 2)


def test_position_for_rejects_bad_seq():
    for bad in (-1, 1.0, "3", None, True):
        with pytest.raises(ValueError):
            position_for(P, bad)


def test_position_after_unordered_and_generator_inputs():
    assert position_after(P, iter([2, 0, 1])).seq == 3
    assert position_after(P, {3, 1, 0, 2}).seq == 4
    assert position_after(P, []).seq == 0
    for bad in ([1], [0, 2], [0, 0], [1, 2, 3], [-1, 0]):
        with pytest.raises(ValueError):
            position_after(P, bad)


def test_variant_program_position_follows_config_not_hardcoded_shipped_shape():
    raw = copy.deepcopy(RAW)
    raw["blocks"] = [b for b in raw["blocks"] if b["key"] in ("leader_1", "deload")]
    prog = parse_program(raw)
    assert prog.waves_per_macro == 4 and prog.sessions_per_macro == 8
    kinds = [position_for(prog, s).block_key for s in range(16)]
    assert kinds == (["leader_1"] * 6 + ["deload"] * 2) * 2
    assert position_for(prog, 8).macro_cycle == 1 and position_for(prog, 5).is_block_end


# ----------------------------------------------------------------------------------------- prescription

def expected_main(lift, tm, block, wave):
    for b, waves, supp in MACRO:
        if b == block:
            return waves[wave], supp
    raise KeyError(block)


@pytest.mark.parametrize("tm_scale", [D("1"), D("0.75"), D("1.0417"), D("1.25")])
def test_prescription_matches_decimal_oracle_for_every_position_and_scaled_tms(tm_scale):
    tms = {k: float((D(str(v)) * tm_scale).quantize(D("0.5"), rounding=ROUND_HALF_UP)) for k, v in TMS.items()}
    for seq, session, macro, block, wave, pcts, supp in macro_walk(22):
        rx = prescribe_session(P, tms, position_for(P, seq))
        assert [lp.lift for lp in rx.lifts] == list(SESSION_LIFTS[session])
        for lp in rx.lifts:
            tm = tms[lp.lift]
            got = {s.slot: s for s in lp.sets}
            for i, pct in enumerate(pcts, 1):
                kind = "amrap" if (block == "anchor" and i == 3) else "work"
                n = 1 if kind == "amrap" else i
                s = got[f"{lp.lift}:{kind}:{n}"]
                assert s.weight == wt(tm, pct, lp.lift), (seq, lp.lift, pct)
                assert s.pct == pct
            for i, pct in enumerate((40, 50, 60), 1):
                assert got[f"{lp.lift}:warmup:{i}"].weight == wt(tm, pct, lp.lift)
            if supp:
                sup = [s for s in lp.sets if s.kind == "supplemental"]
                assert len(sup) == supp[0] and all(x.reps == supp[1] for x in sup)
                assert all(x.weight == wt(tm, pcts[0], lp.lift) and x.pct == pcts[0] for x in sup)
            else:
                assert not [s for s in lp.sets if s.kind == "supplemental"]


def test_anchor_reps_and_amrap_marks_match_spec():
    for wave in range(3):
        pos = position_for(P, 14 + 2 * wave)
        assert pos.block_key == "anchor" and pos.wave == wave
        for lp in prescribe_session(P, TMS, pos).lifts:
            work = [s for s in lp.sets if s.main]
            assert tuple(s.reps for s in work) == ANCHOR_REPS[wave]
            assert [s.amrap for s in work] == [False, False, True]
            assert [s.kind for s in work] == ["work", "work", "amrap"]


def test_leader_has_no_amrap_and_five_reps():
    for seq in (0, 2, 4, 6, 8, 10):
        for lp in prescribe_session(P, TMS, position_for(P, seq)).lifts:
            assert all(not s.amrap and s.reps == 5 for s in lp.sets if s.main)


def test_deload_and_tm_test_rep_ranges():
    dl = prescribe_session(P, TMS, position_for(P, 12)).lifts[0]
    work = [(s.pct, s.reps, s.reps_max) for s in dl.sets if s.main]
    assert work == [(70, 5, None), (80, 3, 5), (90, 1, None), (100, 1, None)]
    tt = prescribe_session(P, TMS, position_for(P, 20)).lifts[0]
    work = [(s.pct, s.reps, s.reps_max) for s in tt.sets if s.main]
    assert work == [(70, 5, None), (80, 5, None), (90, 5, None), (100, 3, 5)]
    assert [s for s in dl.sets if s.kind == "supplemental"] == [] and not [s for s in tt.sets if s.kind == "supplemental"]


def test_plan_section_7_1_literals():
    def work(seq, lift, tms=TMS):
        rx = prescribe_session(P, tms, position_for(P, seq))
        lp = next(lp for lp in rx.lifts if lp.lift == lift)
        return [s.weight for s in lp.sets if s.main], [s.weight for s in lp.sets if s.kind == "supplemental"][:1]
    assert work(0, "squat") == ([155, 180, 205], [155])
    assert work(2, "squat") == ([170, 190, 215], [170])
    assert work(4, "squat") == ([180, 205, 230], [180])
    assert work(0, "bench") == ([117.5, 135, 152.5], [117.5])
    assert work(2, "bench") == ([125, 145, 162.5], [125])
    assert work(1, "deadlift") == ([205, 235, 270], [205])
    assert work(5, "deadlift") == ([235, 270, 300], [235])
    assert work(1, "press") == ([67.5, 80, 90], [67.5])
    assert work(3, "press") == ([72.5, 85, 95], [72.5])
    assert work(5, "press") == ([80, 90, 100], [80])
    assert work(16, "squat") == ([170, 190, 215], [170])      # anchor wave 2
    assert work(18, "squat") == ([180, 205, 230], [180])      # anchor wave 3
    assert work(13, "press") == ([72.5, 85, 95, 105], [])     # deload
    assert work(12, "bench") == ([125, 145, 162.5, 180], [])
    assert work(21, "deadlift") == ([220, 250, 285, 315], [])
    late = {"squat": 270.0, "bench": 200.0, "deadlift": 355.0, "press": 125.0}
    assert work(20, "squat", late)[0] == [190, 215, 245, 270]
    assert work(20, "bench", late)[0] == [140, 160, 180, 200]
    assert work(21, "deadlift", late)[0] == [250, 285, 320, 355]
    assert work(21, "press", late)[0] == [87.5, 100, 112.5, 125]


def test_warmup_literals_and_bar_sets():
    def wu(seq, lift):
        lp = next(lp for lp in prescribe_session(P, TMS, position_for(P, seq)).lifts if lp.lift == lift)
        return [(s.slot, s.weight, s.reps, s.exact) for s in lp.sets if s.kind in ("bar", "warmup")]
    assert wu(0, "squat") == [("squat:bar:1", 45.0, 5, 45.0), ("squat:warmup:1", 95.0, 5, 96.0),
                              ("squat:warmup:2", 120.0, 5, 120.0), ("squat:warmup:3", 145.0, 3, 144.0)]
    assert wu(0, "bench") == [("bench:warmup:1", 72.5, 5, 72.0), ("bench:warmup:2", 90.0, 5, 90.0),
                              ("bench:warmup:3", 107.5, 3, 108.0)]
    assert [w[1] for w in wu(1, "deadlift")] == [45, 125, 160, 190]
    assert [w[1] for w in wu(1, "press")] == [45, 52.5, 62.5]
    # same warm-ups in every block, including deload and TM test
    for seq in (12, 20):
        assert [w[1] for w in wu(seq, "squat")] == [45, 95, 120, 145]


def test_empty_bar_floor_for_tiny_tms_and_nothing_below_bar_ever():
    rx = prescribe_session(P, {"squat": 60.0, "bench": 60.0}, position_for(P, 0))
    for lp in rx.lifts:
        assert all(s.weight >= 45.0 for s in lp.sets)
    # 60 lb bench: 40% = 24 -> bar, 75% = 45 exact
    assert [s.weight for s in rx.lifts[1].sets if s.kind == "warmup"] == [45, 45, 45]


def test_slots_unique_ordered_and_stable_across_tm_changes():
    for seq in range(22):
        a = prescribe_session(P, TMS, position_for(P, seq))
        b = prescribe_session(P, {k: v + 10 for k, v in TMS.items()}, position_for(P, seq))
        assert a.all_slots() == b.all_slots()
        assert len(set(a.all_slots())) == len(a.all_slots())
        for lp in a.lifts:
            kinds = [s.kind for s in lp.sets]
            order = {"bar": 0, "warmup": 1, "work": 2, "amrap": 2, "supplemental": 3}
            assert [order[k] for k in kinds] == sorted(order[k] for k in kinds)


def test_minimum_session_expected_slots_exact():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    assert rx.expected_slots(minimum=True) == ["squat:work:1", "squat:work:2", "squat:work:3",
                                              "bench:work:1", "bench:work:2", "bench:work:3"]
    anchor = prescribe_session(P, TMS, position_for(P, 14))
    assert anchor.expected_slots(minimum=True)[:3] == ["squat:work:1", "squat:work:2", "squat:amrap:1"]
    dl = prescribe_session(P, TMS, position_for(P, 12))
    assert len(dl.expected_slots(minimum=True)) == 8
    full = rx.expected_slots()
    assert set(rx.expected_slots(minimum=True)) < set(full)
    # accessories appear only in the full list, never in the minimum one
    assert not any(s.startswith(("face_pull", "one_arm_row", "lateral_raise")) for s in rx.expected_slots(minimum=True))
    assert "face_pull:5" in full and "lateral_raise:3" in full and "lateral_raise:4" not in full


def test_calibration_flag_only_on_last_main_set_and_matches_85pct():
    for seq in (0, 1):
        for lp in prescribe_session(P, TMS, position_for(P, seq)).lifts:
            flagged = [s for s in lp.sets if s.calibration]
            assert [(s.slot, s.pct) for s in flagged] == [(f"{lp.lift}:work:3", 85)]
    for seq in range(2, 44):
        assert not any(s.calibration for lp in prescribe_session(P, TMS, position_for(P, seq)).lifts for s in lp.sets)


def test_prescribe_does_not_alias_or_mutate_caller_tms():
    tms = dict(TMS)
    rx = prescribe_session(P, tms, position_for(P, 0))
    rx.tms["squat"] = 1.0   # mutable dict inside a frozen dataclass: must at least not leak back
    assert tms == TMS
    rx2 = prescribe_session(P, tms, position_for(P, 0))
    assert rx2.tms["squat"] == 240.0


def test_missing_tm_for_a_session_lift_raises():
    with pytest.raises(ValueError):
        prescribe_session(P, {"squat": 240.0}, position_for(P, 0))
    # extra lifts are fine
    prescribe_session(P, TMS, position_for(P, 0))


# --- plate loadability: brute force subset-sum with the real inventory (pairs), independent of app.plates

PAIRS = {45.0: 3, 35.0: 1, 25.0: 2, 10.0: 2, 5.0: 2, 2.5: 2, 1.25: 1}


def loadable(total: float) -> bool:
    side = D(str(total)) - 45
    if side < 0 or side % D("0.001") != 0:
        return False
    side /= 2
    sums = {D(0)}
    for plate, pairs in PAIRS.items():
        sums = {s + D(str(plate)) * k for s in sums for k in range(pairs + 1)}
    return side in sums


@pytest.mark.parametrize("lift", LIFTS)
def test_every_prescribed_weight_is_loadable_across_a_tm_sweep(lift):
    step = STEP[lift]
    lo, hi = (D(100), D(400)) if step == 5 else (D(55), D(250))
    tm = lo
    bad = []
    while tm <= hi:
        for pos_seq in range(22):
            pos = position_for(P, pos_seq)
            if lift not in SESSION_LIFTS[pos.session_key]:
                continue
            tms = {k: float(tm) if k == lift else TMS[k] for k in TMS}
            lp = next(l for l in prescribe_session(P, tms, pos).lifts if l.lift == lift)
            bad += [(float(tm), s.slot, s.weight) for s in lp.sets if not loadable(s.weight)]
        tm += step
    assert not bad, bad[:5]


# ----------------------------------------------------------------------------------------------- progression

def e1rm_oracle(w, r) -> D:
    return D(str(w)) * (30 + r) / 30


def calib_oracle(lift, tm, w, r):
    step = STEP[lift]
    tm_d = D(str(tm))
    if r < 5:
        out = hu(tm_d * 90 / 100, step)
    else:
        raw = e1rm_oracle(w, r) * 85 / 100
        lo_pt = tm_d * D("0.9")
        hi_pt = tm_d * D("1.1")
        grid = [step * k for k in range(int(lo_pt / step) - 1, int(hi_pt / step) + 2)]
        inside = [g for g in grid if lo_pt <= g <= hi_pt]
        out = min(max(hu(raw, step), min(inside)), max(inside))
    return None if out == tm_d else float(out)


@pytest.mark.parametrize("lift", LIFTS)
def test_calibration_matches_integer_oracle_over_weight_rep_grid(lift):
    seq = 0 if lift in ("squat", "bench") else 1
    pos = position_for(P, seq)
    tm = TMS[lift]
    for w, r in itertools.product([x * 2.5 for x in range(20, 140, 5)], range(0, 31)):
        got = propose_calibration(P, pos, lift, tm, TopSetResult(lift, w, r))
        exp = calib_oracle(lift, tm, w, r)
        assert (got.proposed_tm if got else None) == exp, (lift, w, r)
        if got:
            assert got.reason == "calibration" and got.trigger_seq == seq and got.current_tm == tm


def test_calibration_spec_row_values_recomputed():
    pos0 = position_for(P, 0)
    cases = [("squat", 240, 205, 8, 220), ("squat", 240, 205, 10, 230), ("squat", 240, 205, 12, 245),
             ("squat", 240, 205, 5, 220), ("squat", 240, 205, 20, 260), ("squat", 240, 205, 4, 215),
             ("bench", 180, 152.5, 8, 165), ("bench", 180, 152.5, 5, 162.5), ("bench", 180, 152.5, 4, 162.5)]
    for lift, tm, w, r, exp in cases:
        assert propose_calibration(P, pos0, lift, tm, TopSetResult(lift, w, r)).proposed_tm == exp
    pos1 = position_for(P, 1)
    assert propose_calibration(P, pos1, "deadlift", 315, TopSetResult("deadlift", 270, 6)).proposed_tm == 285
    assert propose_calibration(P, pos1, "deadlift", 315, TopSetResult("deadlift", 270, 10)).proposed_tm == 305
    assert propose_calibration(P, pos1, "press", 105, TopSetResult("press", 90, 9)).proposed_tm == 100
    assert epley_e1rm(205, 8) == pytest.approx(259.6667, abs=1e-3)


def test_calibration_none_outside_calibration_sessions_and_for_other_session_lifts():
    assert propose_calibration(P, position_for(P, 2), "squat", 240, TopSetResult("squat", 205, 10)) is None
    assert propose_calibration(P, position_for(P, 0), "deadlift", 315, TopSetResult("deadlift", 270, 10)) is None
    with pytest.raises(ValueError):
        propose_calibration(P, position_for(P, 0), "squat", 240, TopSetResult("bench", 150, 10))


def test_calibration_rounds_half_up_not_bankers():
    # raw exactly on a tie for squat: tm=240, want raw = 227.5 -> half up 230. e1rm = 227.5/.85 = 267.647 (not exact),
    # so use a TM where the tie is hit exactly: weight 200, reps 15 -> e1rm 300, raw 255 -> grid point, no tie.
    # weight 190 reps 15 -> e1rm 285 -> raw 242.25 -> 240; weight 210 reps 15 -> 315 -> 267.75 -> clamp 260.
    # tie construction: e1rm*0.85 = 222.5 -> e1rm = 261.7647..., not rational-friendly; check the bench 2.5 tie instead:
    # raw = 163.75 (tie between 162.5 and 165) needs e1rm 192.647. Not constructible; assert the rounding helper path.
    from app.program.rounding import round_to_step
    assert round_to_step(222.5, 5) == 225 and round_to_step(227.5, 5) == 230 and round_to_step(163.75, 2.5) == 165


def test_cycle_end_values_and_positions_over_five_macros():
    for seq in range(110):
        pos = position_for(P, seq)
        out = propose_cycle_end(P, pos, TMS)
        should = seq % 22 in (5, 11, 19)
        assert bool(out) is should, seq
        if should:
            assert [(p.lift, p.proposed_tm - p.current_tm) for p in out] == [(l, INC[l]) for l in LIFTS]
            assert all(p.reason == "cycle_end" and p.trigger_seq == seq for p in out)
    out = propose_cycle_end(P, position_for(P, 5), TMS)
    assert [p.proposed_tm for p in out] == [250, 185, 325, 110]


def test_cycle_end_uses_given_tms_not_starting_tms():
    tms = {"squat": 300.0, "bench": 200.0, "deadlift": 400.0, "press": 130.0}
    assert [p.proposed_tm for p in propose_cycle_end(P, position_for(P, 19), tms)] == [310, 205, 410, 135]


def test_tm_test_fail_threshold_and_rounding_for_every_lift():
    tms = {"squat": 250.0, "bench": 185.0, "deadlift": 325.0, "press": 110.0}
    exp = {"squat": 225.0, "bench": 167.5, "deadlift": 295.0, "press": 100.0}   # 292.5 -> 295 (tie up)
    for seq in (20, 21):
        pos = position_for(P, seq)
        for lift in SESSION_LIFTS[pos.session_key]:
            for reps in range(0, 8):
                got = propose_tm_test(P, pos, tms, {lift: TopSetResult(lift, tms[lift], reps)})
                if reps < 3:
                    assert [(p.lift, p.proposed_tm, p.reason) for p in got] == [(lift, exp[lift], "tm_test_fail")]
                else:
                    assert got == []
    for seq in range(0, 20):    # never outside the TM-test block
        assert propose_tm_test(P, position_for(P, seq), tms, {l: TopSetResult(l, 1, 0) for l in LIFTS}) == []


def test_tm_test_is_driven_by_last_main_set_only():
    pos = position_for(P, 20)
    rx = prescribe_session(P, TMS, pos)
    logged = {"squat:work:1": (170, 5), "squat:work:2": (190, 5), "squat:work:3": (215, 5), "squat:work:4": (240, 2),
              "bench:work:1": (125, 5)}      # bench stopped early: no top set logged
    res = top_set_results(rx, logged)
    assert set(res) == {"squat"} and res["squat"].slot == "squat:work:4"
    out = derive_proposals(P, pos, TMS, res)
    assert [(p.lift, p.proposed_tm) for p in out] == [("squat", 215.0)]       # 216 -> 215


def test_top_set_results_ignores_warmups_and_supplementals_and_uses_logged_weight():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    logged = {"squat:warmup:3": (145, 3), "squat:supplemental:5": (155, 5), "squat:work:3": (200, 9),
              "bench:supplemental:1": (117.5, 5)}
    res = top_set_results(rx, logged)
    assert set(res) == {"squat"} and (res["squat"].weight, res["squat"].reps) == (200.0, 9)


def test_derive_proposals_order_idempotent_and_no_input_mutation():
    tms = dict(TMS)
    pos = position_for(P, 5)
    a = derive_proposals(P, pos, tms, {})
    b = derive_proposals(P, pos, tms, {})
    assert a == b and tms == TMS
    # calibration at seq 0/1 never also yields cycle_end
    for seq in (0, 1):
        res = {l: TopSetResult(l, 100.0, 12) for l in SESSION_LIFTS["AB"[seq]]}
        assert all(p.reason == "calibration" for p in derive_proposals(P, position_for(P, seq), TMS, res))


def test_block_end_session_that_is_also_calibration_would_emit_both_in_order():
    # one-session-per-wave variant where seq 0 is a block end: calibration must come before cycle_end
    raw = copy.deepcopy(RAW)
    raw["program"]["session_order"] = ["A"]
    raw["calibration"]["sessions"] = 1
    for s in raw["schemes"].values():
        s["waves"] = s["waves"][:1]
    prog = parse_program(raw)
    pos = position_for(prog, 0)
    assert pos.is_block_end is True and pos.calibration_lifts == ("squat", "bench")
    out = derive_proposals(prog, pos, TMS, {"squat": TopSetResult("squat", 205, 12)})
    assert [p.reason for p in out] == ["calibration"] + ["cycle_end"] * 4


# ------------------------------------------------------------------------------------------ package hygiene

def test_program_package_is_pure():
    src = "\n".join(p.read_text() for p in (pathlib.Path(__file__).resolve().parents[1] / "app" / "program").glob("*.py"))
    for needle in ("sqlite3", "execute(", "import requests", "subprocess", "random", "datetime", "time.time"):
        assert needle not in src, needle


def test_config_error_paths_for_common_mistakes():
    def bad(fn):
        r = copy.deepcopy(RAW)
        fn(r)
        with pytest.raises(ConfigError):
            parse_program(r)
    bad(lambda r: r["blocks"][0].__setitem__("scheme", "nope"))
    bad(lambda r: r["sessions"]["A"].__setitem__("lifts", ["squat", "curl"]))
    bad(lambda r: r["lifts"]["squat"].__setitem__("step", 2.0))
    bad(lambda r: r["schemes"]["tm_test"].pop("test"))
    bad(lambda r: r["schemes"]["leader"]["waves"][0]["sets"][0].__setitem__("pct", 0))
    bad(lambda r: r["schemes"]["leader"]["waves"][0]["sets"][0].__setitem__("pct", 65.5))
    bad(lambda r: r["calibration"].__setitem__("sessions", 3))
    bad(lambda r: r["starting_tms"].pop("press"))
    bad(lambda r: r.__setitem__("blocks", []))
    bad(lambda r: r["warmups"].__setitem__("reps", [5, 5]))
    bad(lambda r: r["blocks"].append(copy.deepcopy(r["blocks"][0])))


# ================================================================================ defects / gaps found in r2

DEFECT = dict(strict=False)


def _mut(fn):
    r = copy.deepcopy(RAW)
    fn(r)
    return r


@pytest.mark.xfail(reason="DEFECT: unhashable equipment value raises TypeError, not ConfigError", **DEFECT)
def test_unhashable_accessory_equipment_is_config_error():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r["sessions"]["A"]["accessories"][0].__setitem__("equipment", ["pulley"])))


@pytest.mark.xfail(reason="DEFECT: unhashable pairs_with.lift raises TypeError, not ConfigError", **DEFECT)
def test_unhashable_pairs_with_lift_is_config_error():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r["sessions"]["A"]["accessories"][0].__setitem__(
            "pairs_with", {"lift": ["x"], "kind": "supplemental"})))


@pytest.mark.xfail(reason="DEFECT: non-UTF-8 program file raises UnicodeDecodeError, not ConfigError", **DEFECT)
def test_invalid_utf8_file_is_config_error(tmp_path):
    f = tmp_path / "bad.toml"
    f.write_bytes(b'schema = "\xff\xfe"\n')
    with pytest.raises(ConfigError):
        load_program(f)


@pytest.mark.xfail(reason="DEFECT: tm_increment off the lift's step grid is accepted; the proposal "
                          "(e.g. bench 183) can then never be accepted (chunk 3 requires a multiple of step)", **DEFECT)
def test_tm_increment_must_be_a_multiple_of_the_lift_step():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r["lifts"]["bench"].__setitem__("tm_increment", 3.0)))


@pytest.mark.xfail(reason="DEFECT: starting TM off the step grid is accepted (181 bench is not a multiple of 2.5)", **DEFECT)
def test_starting_tm_must_be_on_the_step_grid():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r["starting_tms"].__setitem__("bench", 181.0)))


@pytest.mark.xfail(reason="GAP: accessory key containing ':' can collide with a lift slot (squat:work -> squat:work:1)", **DEFECT)
def test_accessory_key_cannot_collide_with_lift_slots():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r["sessions"]["A"]["accessories"][0].__setitem__("key", "squat:work")))


@pytest.mark.xfail(reason="GAP: pairs_with may name a lift that is not in the session (A: pairs with deadlift)", **DEFECT)
def test_accessory_pairs_with_must_name_a_lift_of_the_same_session():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r["sessions"]["A"]["accessories"][0].__setitem__(
            "pairs_with", {"lift": "deadlift", "kind": "supplemental"})))


@pytest.mark.xfail(reason="GAP: schema = true passes the version check (True == 1)", **DEFECT)
def test_schema_true_rejected():
    with pytest.raises(ConfigError):
        parse_program(_mut(lambda r: r.__setitem__("schema", True)))


@pytest.mark.xfail(reason="DEFECT: propose_calibration trusts any TopSetResult; a non-calibration slot (or the default "
                          "empty slot) from plan 6.3 step 7's 'highest-ord logged main set' yields a bogus TM drop", **DEFECT)
def test_propose_calibration_rejects_top_result_from_a_non_calibration_slot():
    pos = position_for(P, 0)
    early = TopSetResult("squat", 155.0, 5, slot="squat:work:1")      # 65% set, user stopped early
    assert propose_calibration(P, pos, "squat", 240.0, early) is None


@pytest.mark.xfail(reason="DEFECT: derive_proposals(tm_test) fires on a result whose slot is not the 100% set", **DEFECT)
def test_tm_test_rejects_top_result_from_a_non_top_slot():
    pos = position_for(P, 20)
    early = TopSetResult("squat", 170.0, 1, slot="squat:work:1")
    assert propose_tm_test(P, pos, TMS, {"squat": early}) == []


@pytest.mark.xfail(reason="GAP: prescribe_session accepts TM <= 0 (every weight silently becomes the bar)", **DEFECT)
def test_prescribe_rejects_non_positive_tm():
    for bad in (0.0, -240.0):
        with pytest.raises(ValueError):
            prescribe_session(P, {**TMS, "squat": bad}, position_for(P, 0))


@pytest.mark.xfail(reason="GAP: calibration accepts weight 0 / negative reps / non-int reps without ValueError", **DEFECT)
def test_calibration_rejects_garbage_top_sets():
    pos = position_for(P, 0)
    for top in (TopSetResult("squat", 0.0, 8), TopSetResult("squat", 205.0, 8.5), TopSetResult("squat", -205.0, 8)):
        with pytest.raises(ValueError):
            propose_calibration(P, pos, "squat", 240.0, top)


@pytest.mark.xfail(reason="GAP: position_after accepts bools/floats and raises TypeError (not ValueError) on mixed types", **DEFECT)
def test_position_after_type_hygiene():
    for bad in ([True, False], [0.0, 1.0], ["a", 1]):
        with pytest.raises(ValueError):
            position_after(P, bad)


@pytest.mark.xfail(reason="GAP: a position that does not belong to the program raises IndexError, not ValueError", **DEFECT)
def test_prescribe_with_foreign_position_is_value_error():
    import dataclasses
    with pytest.raises(ValueError):
        prescribe_session(P, TMS, dataclasses.replace(position_for(P, 0), wave=7))
