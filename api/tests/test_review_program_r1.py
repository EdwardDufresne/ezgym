"""Independent review r1 of chunk 1 (program engine).

Every expected value here is re-derived from docs/spec-v2.md with exact Fraction arithmetic and a hard-coded
copy of the spec tables (NOT read from the TOML or from the engine). Tests marked xfail document defects or
spec deviations found in review; strict=False so a fix shows up as XPASS rather than a red suite.
"""
import copy
import itertools
import math
import pathlib
import tomllib
from fractions import Fraction as F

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
PROGRAM_TOML = pathlib.Path(__file__).resolve().parents[1] / "programs" / "newborn_531.toml"
RAW = tomllib.loads(PROGRAM_TOML.read_text())
TMS = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
STEP = {"squat": F(5), "bench": F(5, 2), "deadlift": F(5), "press": F(5, 2)}
INC = {"squat": 10, "bench": 5, "deadlift": 10, "press": 5}
BAR = F(45)

# ---- spec tables, typed in by hand: (pct, reps, reps_max, amrap) --------------------------------------------
LEADER = [[(65, 5), (75, 5), (85, 5)], [(70, 5), (80, 5), (90, 5)], [(75, 5), (85, 5), (95, 5)]]
ANCHOR = [[(65, 5), (75, 5), (85, 5, True)], [(70, 3), (80, 3), (90, 3, True)], [(75, 5), (85, 3), (95, 1, True)]]
DELOAD = [[(70, 5), (80, 3, 5), (90, 1), (100, 1)]]
TMTEST = [[(70, 5), (80, 5), (90, 5), (100, 3, 5)]]
# macro sequence from the spec: (block key, scheme name, waves, supplemental (sets, reps) or None)
BLOCKS = [("leader_1", LEADER, (5, 5)), ("leader_2", LEADER, (5, 5)), ("deload", DELOAD, None),
          ("anchor", ANCHOR, (3, 5)), ("tm_test", TMTEST, None)]
KIND = {"leader_1": "leader", "leader_2": "leader", "deload": "deload", "anchor": "anchor", "tm_test": "tm_test"}


def rhu(value: F, step: F) -> F:
    """round half up to step"""
    return F(math.floor(value / step + F(1, 2))) * step


def w(tm, pct, lift):
    return float(max(BAR, rhu(F(str(tm)) * pct / 100, STEP[lift])))


def oracle_position(seq):
    """Walk the spec's sequence one session at a time (no divmod)."""
    s = 0
    cycle = 0
    while True:
        macro_wave = 0
        for bi, (key, waves, _) in enumerate(BLOCKS):
            for wave in range(len(waves)):
                for sess in "AB":
                    if s == seq:
                        return dict(session="A" if sess == "A" else "B", cycle=cycle, block=key, bi=bi, wave=wave,
                                    macro_wave=macro_wave, nwaves=len(waves), wave_end=sess == "B",
                                    block_end=sess == "B" and wave == len(waves) - 1)
                    s += 1
                macro_wave += 1
        cycle += 1


# ---- position ---------------------------------------------------------------------------------------------

@pytest.mark.parametrize("seq", range(0, 120))
def test_position_matches_walked_oracle(seq):
    o, p = oracle_position(seq), position_for(P, seq)
    assert (p.session_key, p.macro_cycle, p.block_key, p.block_index, p.wave, p.macro_wave, p.waves_in_block,
            p.is_wave_end, p.is_block_end) == (o["session"], o["cycle"], o["block"], o["bi"], o["wave"],
                                               o["macro_wave"], o["nwaves"], o["wave_end"], o["block_end"])
    assert p.scheme_kind == KIND[o["block"]]
    assert p.calibration_lifts == ({0: ("squat", "bench"), 1: ("deadlift", "press")}.get(seq, ()))


def test_position_after_is_order_independent_and_rejects_duplicates_and_gaps():
    assert position_after(P, [3, 0, 2, 1]) == position_for(P, 4)
    assert position_after(P, []) == position_for(P, 0)
    for bad in ([0, 0, 1], [1, 2], [0, 2], [-1, 0]):
        with pytest.raises(ValueError):
            position_after(P, bad)


def test_wave_needs_one_a_and_one_b():
    """A wave is complete only after B: after A alone the next session is B of the SAME wave."""
    after_a = position_after(P, [0])
    assert (after_a.session_key, after_a.wave, after_a.block_key) == ("B", 0, "leader_1")
    after_ab = position_after(P, [0, 1])
    assert (after_ab.session_key, after_ab.wave) == ("A", 1)


def test_bool_and_float_seq_rejected():
    for bad in (True, 1.0, "1", None, -1):
        with pytest.raises(ValueError):
            position_for(P, bad)


# ---- prescription: full independent oracle -------------------------------------------------------------

def tm_grid(lift):
    step = 5 if STEP[lift] == 5 else 2.5
    return [t * step for t in range(int(45 / step), int(620 / step) + 1, 7)]  # every 7th grid point, wide range


@pytest.mark.parametrize("seq", range(22))
def test_work_and_supplemental_weights_match_spec_for_many_tms(seq):
    pos = position_for(P, seq)
    key, waves, supp = BLOCKS[pos.block_index]
    spec_sets = waves[pos.wave]
    for lift in P.sessions[pos.session_key].lifts:
        for tm in tm_grid(lift):
            tms = dict(TMS, **{lift: tm})
            lp = {l.lift: l for l in prescribe_session(P, tms, pos).lifts}[lift]
            main = [s for s in lp.sets if s.kind in ("work", "amrap")]
            assert len(main) == len(spec_sets)
            for s, spec in zip(main, spec_sets):
                assert s.pct == spec[0] and s.reps == spec[1]
                assert s.reps_max == (spec[2] if len(spec) > 2 and isinstance(spec[2], int) and not isinstance(spec[2], bool) else None)
                assert s.amrap == (spec[-1] is True)
                assert s.weight == w(tm, spec[0], lift), (lift, tm, spec)
            sup = [s for s in lp.sets if s.kind == "supplemental"]
            if supp is None:
                assert sup == []
            else:
                assert len(sup) == supp[0] and all(s.reps == supp[1] for s in sup)
                assert {s.weight for s in sup} == {w(tm, spec_sets[0][0], lift)}  # FSL = first work set weight
            wu = [s for s in lp.sets if s.kind == "warmup"]
            assert [(s.pct, s.reps, s.weight) for s in wu] == [(p, r, w(tm, p, lift)) for p, r in ((40, 5), (50, 5), (60, 3))]
            bar = [s for s in lp.sets if s.kind == "bar"]
            assert len(bar) == (1 if lift in ("squat", "deadlift") else 0)
            if bar:
                assert (bar[0].weight, bar[0].reps) == (45.0, 5)
            assert all(s.weight >= 45 for s in lp.sets)


def test_set_order_is_bar_warmups_main_supplemental():
    order = {"bar": 0, "warmup": 1, "work": 2, "amrap": 2, "supplemental": 3}
    for seq in range(22):
        for lp in prescribe_session(P, TMS, position_for(P, seq)).lifts:
            ranks = [order[s.kind] for s in lp.sets]
            assert ranks == sorted(ranks)


def test_amrap_is_always_last_main_set_and_only_in_anchor():
    for seq in range(22):
        rx = prescribe_session(P, TMS, position_for(P, seq))
        for lp in rx.lifts:
            amraps = [s for s in lp.sets if s.amrap]
            assert (len(amraps) == 1) == (rx.position.scheme_kind == "anchor")
            main = [s for s in lp.sets if s.main]
            if amraps:
                assert main[-1] is amraps[0] and amraps[0].kind == "amrap"


def test_calibration_flag_is_exactly_the_85pct_5s_pro_set_of_sessions_0_and_1():
    for seq in range(22):
        rx = prescribe_session(P, TMS, position_for(P, seq))
        flagged = [(s.slot, s.pct) for lp in rx.lifts for s in lp.sets if s.calibration]
        if seq < 2:
            assert sorted(f[0] for f in flagged) == sorted(f"{l}:work:3" for l in P.sessions["AB"[seq]].lifts)
            assert {f[1] for f in flagged} == {85}
        else:
            assert flagged == []


def test_minimum_session_counts_only_main_sets_at_every_position():
    for seq in range(22):
        rx = prescribe_session(P, TMS, position_for(P, seq))
        mins = rx.expected_slots(minimum=True)
        assert mins == [s.slot for lp in rx.lifts for s in lp.sets if s.kind in ("work", "amrap")]
        assert not any(":warmup:" in s or ":bar:" in s or ":supplemental:" in s for s in mins)
        # accessories are not part of the minimum session
        assert not set(mins) & {s for a in rx.accessories for s in a.slots}
        assert set(mins) < set(rx.all_slots())


def test_slots_unique_across_a_session_and_sets_n_is_one_based_per_kind():
    for seq in range(22):
        rx = prescribe_session(P, TMS, position_for(P, seq))
        slots = rx.all_slots()
        assert len(slots) == len(set(slots))
        for lp in rx.lifts:
            for kind in {s.kind for s in lp.sets}:
                assert [s.n for s in lp.sets if s.kind == kind] == list(range(1, 1 + sum(s.kind == kind for s in lp.sets)))


def test_session_prescription_is_deterministic_and_does_not_mutate_tms():
    tms = dict(TMS)
    a = prescribe_session(P, tms, position_for(P, 7))
    b = prescribe_session(P, tms, position_for(P, 7))
    assert a == b and tms == TMS


def test_every_work_and_supplemental_weight_is_loadable_with_the_real_inventory():
    """Independent DP: per-side target reachable with plate PAIRS from the config inventory."""
    pairs = [(F(str(e["plate"])), e["count"] // 2) for e in RAW["plates"]["inventory"]]
    reach = {F(0)}
    for plate, n in pairs:
        reach = {r + plate * k for r in reach for k in range(n + 1)}
    for seq in range(22):
        for lift in P.sessions["AB"[seq % 2]].lifts:
            for tm in tm_grid(lift):
                lp = [l for l in prescribe_session(P, dict(TMS, **{lift: tm}), position_for(P, seq)).lifts if l.lift == lift][0]
                for s in lp.sets:
                    if s.kind in ("work", "amrap", "supplemental") and s.weight <= 557.5:  # plan 5.1 max loadable
                        assert (F(str(s.weight)) - 45) / 2 in reach, (lift, tm, s.slot, s.weight)


# ---- TM proposals -----------------------------------------------------------------------------------------

def test_cycle_end_every_block_end_in_three_macro_cycles():
    for seq in range(66):
        o = oracle_position(seq)
        out = propose_cycle_end(P, position_for(P, seq), TMS)
        expect_bump = o["block_end"] and o["block"] in ("leader_1", "leader_2", "anchor")
        if not expect_bump:
            assert out == [], seq
            continue
        assert [(p.lift, p.proposed_tm) for p in out] == [(l, TMS[l] + INC[l]) for l in TMS]
        assert all(p.reason == "cycle_end" and p.trigger_seq == seq and p.current_tm == TMS[p.lift] for p in out)


def test_cycle_end_five_lb_upper_ten_lb_lower_exact_values_from_spec():
    out = {p.lift: p.proposed_tm for p in propose_cycle_end(P, position_for(P, 5), TMS)}
    assert out == {"squat": 250.0, "bench": 185.0, "deadlift": 325.0, "press": 110.0}


def e1(weight, reps):
    return F(str(weight)) * (1 + F(reps, 30))


@pytest.mark.parametrize("lift,seq", [("squat", 0), ("bench", 0), ("deadlift", 1), ("press", 1)])
def test_calibration_matches_independent_oracle_over_a_grid(lift, seq):
    pos = position_for(P, seq)
    step = STEP[lift]
    for tm in tm_grid(lift)[:12]:
        for reps in range(0, 31):
            for pw in (w(tm, 85, lift), w(tm, 85, lift) + 10):
                got = propose_calibration(P, pos, lift, tm, TopSetResult(lift, pw, reps))
                if reps < 5:
                    exp = float(rhu(F(str(tm)) * F(90, 100), step))
                else:
                    raw = e1(pw, reps) * F(85, 100)
                    lo, hi = rhu(F(str(tm)) * F(90, 100), step), rhu(F(str(tm)) * F(110, 100), step)
                    exp = float(min(max(rhu(raw, step), lo), hi))
                assert (got.proposed_tm if got else tm) == exp, (lift, tm, pw, reps)


def test_epley_oracle():
    for wt, reps in itertools.product((45, 135, 205, 152.5, 315), range(0, 31)):
        assert epley_e1rm(wt, reps) == pytest.approx(float(e1(wt, reps)), abs=1e-9)


def test_spec_calibration_examples():
    # 205x8 at TM 240 -> e1RM 259.67 -> 85% = 220.72 -> 220
    assert propose_calibration(P, position_for(P, 0), "squat", 240.0, TopSetResult("squat", 205, 8)).proposed_tm == 220.0
    # exactly 5 reps is NOT a fail: goes through Epley (then clamps), reason stays calibration
    p = propose_calibration(P, position_for(P, 0), "squat", 240.0, TopSetResult("squat", 205, 5))
    assert p.reason == "calibration" and p.detail["clamped"] is True


def test_tm_test_boundaries_for_every_lift_and_tm():
    for lift, seq in (("squat", 20), ("bench", 20), ("deadlift", 21), ("press", 21)):
        pos = position_for(P, seq)
        for tm in tm_grid(lift)[:15]:
            for reps in range(0, 8):
                out = propose_tm_test(P, pos, dict(TMS, **{lift: tm}), {lift: TopSetResult(lift, tm, reps)})
                if reps >= 3:
                    assert out == []
                else:
                    assert len(out) == 1 and out[0].proposed_tm == float(rhu(F(str(tm)) * F(9, 10), STEP[lift]))
                    assert out[0].reason == "tm_test_fail"


def test_tm_test_applies_in_both_session_a_and_b_but_not_in_other_blocks():
    for seq in range(44):
        pos = position_for(P, seq)
        out = propose_tm_test(P, pos, TMS, {l: TopSetResult(l, 100, 0) for l in TMS})
        assert (len(out) > 0) == (pos.block_key == "tm_test")


def test_derive_is_pure_and_idempotent():
    pos = position_for(P, 21)
    res = {"deadlift": TopSetResult("deadlift", 315, 1), "press": TopSetResult("press", 105, 5)}
    a, b = derive_proposals(P, pos, TMS, res), derive_proposals(P, pos, TMS, res)
    assert a == b and [p.lift for p in a] == ["deadlift"]


def test_cycle_end_and_tm_test_do_not_collide_on_the_tm_test_block():
    out = derive_proposals(P, position_for(P, 21), TMS, {})
    assert out == []   # tm_bump is off in the tm_test scheme


# ---- defects / spec deviations found in review ------------------------------------------------------------

@pytest.mark.xfail(strict=False, reason=(
    "top_set_results falls back to an earlier main set when the final one is not logged. A calibration (or TM-test) "
    "decision is then made from the wrong set: 180x5 (the 75% set) -> e1RM 210 -> proposal 215 (-10%) although the "
    "85% set was never done. Calibration should require the flagged slot; TopSetResult carries no slot to check."))
def test_calibration_must_not_be_derived_from_a_non_calibration_set():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    res = top_set_results(rx, {"squat:work:1": (155, 5), "squat:work:2": (180, 5)})
    assert derive_proposals(P, rx.position, TMS, res) == []


@pytest.mark.xfail(strict=False, reason=(
    "cycle_end needs TMs for ALL four lifts but SessionPrescription.tms only holds the session's two lifts, so "
    "derive_proposals(program, pos, rx.tms, ...) raises ValueError at every block end. Chunk 3 must pass the full "
    "TM table; either document it in the signature or build the full table inside the engine."))
def test_derive_at_block_end_with_the_session_prescriptions_own_tms():
    rx = prescribe_session(P, TMS, position_for(P, 5))
    derive_proposals(P, rx.position, rx.tms, {})


@pytest.mark.xfail(strict=False, reason=(
    "propose_tm_test visits every program lift and trusts `results`, so a result for a lift that is not in this "
    "session (squat in session B) produces a proposal."))
def test_tm_test_ignores_results_for_lifts_not_in_the_session():
    out = propose_tm_test(P, position_for(P, 21), TMS, {"squat": TopSetResult("squat", 240, 0)})
    assert out == []


@pytest.mark.xfail(strict=False, reason=(
    "Calibration clamp window is rounded per step (squat 215-265) rather than strictly +/-10% (216-264), so a "
    "proposal can move 10.4% from the TM. Documented as interpretation 2 in the plan; confirm with Edward."))
def test_calibration_clamp_is_strictly_ten_percent():
    p = propose_calibration(P, position_for(P, 0), "squat", 240.0, TopSetResult("squat", 205, 20))
    assert p.proposed_tm <= 240 * 1.10
    p = propose_calibration(P, position_for(P, 0), "squat", 240.0, TopSetResult("squat", 205, 5))
    assert p.proposed_tm >= 240 * 0.90


def _mutated(fn):
    r = copy.deepcopy(RAW)
    fn(r)
    return r


@pytest.mark.xfail(strict=False, reason="duplicate lift in a session template is accepted; produces colliding slots (squat:work:1 twice)")
def test_config_rejects_duplicate_lifts_in_a_session():
    with pytest.raises(ConfigError):
        parse_program(_mutated(lambda r: r["sessions"]["A"].__setitem__("lifts", ["squat", "squat"])))


@pytest.mark.xfail(strict=False, reason="session_order = ['A','A'] accepted although the spec requires A/B alternation (a wave needs one A and one B)")
def test_config_rejects_duplicate_session_order_entries():
    with pytest.raises(ConfigError):
        parse_program(_mutated(lambda r: r["program"].__setitem__("session_order", ["A", "A"])))


@pytest.mark.xfail(strict=False, reason="nan step escapes as a bare ValueError from Fraction('nan'), not ConfigError")
def test_config_nan_step_is_a_config_error():
    with pytest.raises(ConfigError):
        parse_program(_mutated(lambda r: r["lifts"]["squat"].__setitem__("step", float("nan"))))


@pytest.mark.xfail(strict=False, reason="nan/inf starting TM or warm-up max_adjust is accepted (positive check passes for nan; inf unchecked)")
def test_config_rejects_non_finite_numbers():
    for mod in (lambda r: r["starting_tms"].__setitem__("squat", float("nan")),
                lambda r: r["warmups"].__setitem__("max_adjust", float("inf"))):
        with pytest.raises(ConfigError):
            parse_program(_mutated(mod))


@pytest.mark.xfail(strict=False, reason="the same plate weight listed twice in [plates].inventory is accepted silently")
def test_config_rejects_duplicate_plate_entries():
    with pytest.raises(ConfigError):
        parse_program(_mutated(lambda r: r["plates"].__setitem__("inventory", [{"plate": 45.0, "count": 4}, {"plate": 45.0, "count": 4}])))


@pytest.mark.xfail(strict=False, reason="non-table [equipment] raises AttributeError instead of ConfigError")
def test_config_non_table_equipment_is_a_config_error():
    with pytest.raises(ConfigError):
        parse_program(_mutated(lambda r: r.__setitem__("equipment", 5)))


def test_program_package_has_no_sql_or_io():
    src = "".join(p.read_text() for p in (pathlib.Path(__file__).resolve().parents[1] / "app" / "program").glob("*.py"))
    assert "sqlite3" not in src and "execute(" not in src
