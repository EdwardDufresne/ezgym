"""Session prescription: hand-computed weights from docs/plan-sprint1.md section 7.1."""
import pytest

from app.program.config import load_program
from app.program.position import position_for
from app.program.prescription import prescribe_session

P = load_program()
TMS = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
BLOCK_START = {"leader_1": 0, "leader_2": 6, "deload": 12, "anchor": 14, "tm_test": 20}
SESSION_OF = {"squat": 0, "bench": 0, "deadlift": 1, "press": 1}      # offset of the lift's session within a wave


def seq_of(block, wave, lift):
    return BLOCK_START[block] + 2 * wave + SESSION_OF[lift]


def lift_sets(lift, block="leader_1", wave=0, tms=TMS, seq=None):
    seq = seq_of(block, wave, lift) if seq is None else seq
    rx = prescribe_session(P, tms, position_for(P, seq))
    return next(lp for lp in rx.lifts if lp.lift == lift)


def kinds(lp, *kind):
    return [s for s in lp.sets if s.kind in kind]


def work_view(lp):
    return [(s.weight, s.reps) for s in kinds(lp, "work", "amrap")]


def supp_view(lp):
    sup = kinds(lp, "supplemental")
    return (len(sup), sup[0].reps, sup[0].weight) if sup else None


LEADER = [
    ("squat", 0, [155, 180, 205], 155), ("squat", 1, [170, 190, 215], 170), ("squat", 2, [180, 205, 230], 180),
    ("bench", 0, [117.5, 135, 152.5], 117.5), ("bench", 1, [125, 145, 162.5], 125), ("bench", 2, [135, 152.5, 170], 135),
    ("deadlift", 0, [205, 235, 270], 205), ("deadlift", 1, [220, 250, 285], 220), ("deadlift", 2, [235, 270, 300], 235),
    ("press", 0, [67.5, 80, 90], 67.5), ("press", 1, [72.5, 85, 95], 72.5), ("press", 2, [80, 90, 100], 80),
]


@pytest.mark.parametrize("lift, wave, weights, supp", LEADER)
@pytest.mark.parametrize("block", ["leader_1", "leader_2"])
def test_leader_work_weights(lift, wave, weights, supp, block):
    lp = lift_sets(lift, block, wave)
    assert work_view(lp) == [(float(w), 5) for w in weights]
    assert supp_view(lp) == (5, 5, float(supp))
    assert not any(s.amrap for s in lp.sets)


ANCHOR = [
    ("squat", 0, [(155, 5), (180, 5), (205, 5)], 155),
    ("squat", 1, [(170, 3), (190, 3), (215, 3)], 170),
    ("squat", 2, [(180, 5), (205, 3), (230, 1)], 180),
    ("bench", 1, [(125, 3), (145, 3), (162.5, 3)], 125),
    ("deadlift", 2, [(235, 5), (270, 3), (300, 1)], 235),
]


@pytest.mark.parametrize("lift, wave, work, supp", ANCHOR)
def test_anchor_work_weights_and_amrap(lift, wave, work, supp):
    lp = lift_sets(lift, "anchor", wave)
    assert work_view(lp) == [(float(w), r) for w, r in work]
    assert supp_view(lp) == (3, 5, float(supp))
    assert [s.slot for s in lp.sets if s.main] == [f"{lift}:work:1", f"{lift}:work:2", f"{lift}:amrap:1"]
    amraps = [s for s in lp.sets if s.amrap]
    assert [s.slot for s in amraps] == [f"{lift}:amrap:1"]
    assert amraps[0].kind == "amrap" and amraps[0] is kinds(lp, "work", "amrap")[-1]


DELOAD = [
    ("squat", [(170, 5, None), (190, 3, 5), (215, 1, None), (240, 1, None)]),
    ("bench", [(125, 5, None), (145, 3, 5), (162.5, 1, None), (180, 1, None)]),
    ("press", [(72.5, 5, None), (85, 3, 5), (95, 1, None), (105, 1, None)]),
]


@pytest.mark.parametrize("lift, expected", DELOAD)
def test_deload(lift, expected):
    lp = lift_sets(lift, "deload", 0)
    assert [(s.weight, s.reps, s.reps_max) for s in kinds(lp, "work")] == [(float(w), r, m) for w, r, m in expected]
    assert supp_view(lp) is None
    assert not kinds(lp, "supplemental")


TM_TEST = [
    ("squat", [170, 190, 215, 240]),
    ("deadlift", [220, 250, 285, 315]),
]


@pytest.mark.parametrize("lift, weights", TM_TEST)
def test_tm_test(lift, weights):
    lp = lift_sets(lift, "tm_test", 0)
    work = kinds(lp, "work")
    assert [s.weight for s in work] == [float(w) for w in weights]
    assert [(s.reps, s.reps_max) for s in work] == [(5, None), (5, None), (5, None), (3, 5)]
    assert work[-1].pct == 100 and work[-1].weight == TMS[lift]
    assert supp_view(lp) is None


WARMUPS = {
    "squat": ([45, 95, 120, 145], [96, 120, 144]),
    "bench": ([72.5, 90, 107.5], [72, 90, 108]),
    "deadlift": ([45, 125, 160, 190], [126, 157.5, 189]),
    "press": ([45, 52.5, 62.5], [42, 52.5, 63]),
}


@pytest.mark.parametrize("lift", list(WARMUPS))
@pytest.mark.parametrize("block, wave", [("leader_1", 0), ("leader_2", 2), ("deload", 0), ("anchor", 1), ("tm_test", 0)])
def test_warmups_are_identical_in_every_block(lift, block, wave):
    weights, exacts = WARMUPS[lift]
    lp = lift_sets(lift, block, wave)
    pre = [s for s in lp.sets if s.kind in ("bar", "warmup")]
    assert [s.weight for s in pre] == [float(w) for w in weights]
    wu = kinds(lp, "warmup")
    assert [s.exact for s in wu] == exacts
    assert [s.reps for s in wu] == [5, 5, 3]
    assert [s.pct for s in wu] == [40, 50, 60]
    if lift in ("squat", "deadlift"):
        bar = lp.sets[0]
        assert (bar.slot, bar.kind, bar.reps, bar.pct, bar.weight, bar.exact) == (f"{lift}:bar:1", "bar", 5, None, 45.0, 45.0)
    else:
        assert not kinds(lp, "bar")


def test_slot_structure_squat_leader_wave_1():
    lp = lift_sets("squat")
    assert [s.slot for s in lp.sets] == (
        ["squat:bar:1"] + [f"squat:warmup:{i}" for i in (1, 2, 3)] + [f"squat:work:{i}" for i in (1, 2, 3)]
        + [f"squat:supplemental:{i}" for i in range(1, 6)])
    assert len(lp.sets) == 12
    assert [s.n for s in lp.sets] == [1, 1, 2, 3, 1, 2, 3, 1, 2, 3, 4, 5]


def test_slot_structure_squat_anchor_wave_1():
    lp = lift_sets("squat", "anchor", 0)
    assert [s.slot for s in lp.sets][4:] == ["squat:work:1", "squat:work:2", "squat:amrap:1",
                                              "squat:supplemental:1", "squat:supplemental:2", "squat:supplemental:3"]
    assert next(s for s in lp.sets if s.slot == "squat:amrap:1").amrap is True
    assert not any(s.amrap for s in lp.sets if s.kind != "amrap")


def test_slots_are_unique_and_lift_prefixed():
    for seq in range(22):
        rx = prescribe_session(P, TMS, position_for(P, seq))
        slots = rx.all_slots()
        assert len(slots) == len(set(slots))
        for lp in rx.lifts:
            assert all(s.slot == f"{s.lift}:{s.kind}:{s.n}" and s.lift == lp.lift for s in lp.sets)


def test_calibration_flag_only_on_first_two_sessions():
    flagged = {}
    for seq in (0, 1, 2, 3, 22):
        rx = prescribe_session(P, TMS, position_for(P, seq))
        flagged[seq] = sorted(s.slot for lp in rx.lifts for s in lp.sets if s.calibration)
    assert flagged[0] == ["bench:work:3", "squat:work:3"]
    assert flagged[1] == ["deadlift:work:3", "press:work:3"]
    assert flagged[2] == flagged[3] == flagged[22] == []


def test_session_lifts_and_accessories():
    a = prescribe_session(P, TMS, position_for(P, 0))
    b = prescribe_session(P, TMS, position_for(P, 1))
    assert [lp.lift for lp in a.lifts] == ["squat", "bench"]
    assert [lp.lift for lp in b.lifts] == ["deadlift", "press"]
    assert (a.seq, a.session_key, b.seq, b.session_key) == (0, "A", 1, "B")
    assert a.position == position_for(P, 0)
    assert [(x.key, x.sets, x.reps, x.reps_max, x.per_side) for x in a.accessories] == [
        ("face_pull", 5, 12, 15, False), ("one_arm_row", 5, 10, 12, True), ("lateral_raise", 3, 15, 20, False)]
    assert [(x.key, x.sets, x.reps, x.reps_max) for x in b.accessories] == [
        ("curl", 5, 10, 12), ("chin_up", 5, 5, 10), ("triceps_pushdown", 3, 15, 20)]
    chin = b.accessories[1]
    assert chin.alternatives == ("One-arm pulley pulldown",)
    assert chin.slots == [f"chin_up:{i}" for i in range(1, 6)]
    # the pulley shares the rack with squat and press (Edward, 2026-11-26): the squat FSL pairs with the row, the bench FSL with the face pull
    assert a.accessories[0].pairs_with.lift == "bench" and a.accessories[1].pairs_with.lift == "squat"
    row = a.accessories[1]
    assert row.equipment == "powerblock" and "5-50 lb" in row.equipment_note
    assert a.accessories[0].equipment_note == ""


def test_accessories_carry_no_weight():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    for acc in rx.accessories:
        assert not any("weight" in f for f in acc.__dataclass_fields__)


def test_all_slots_order_and_count():
    rx = prescribe_session(P, TMS, position_for(P, 0))
    slots = rx.all_slots()
    assert slots[0] == "squat:bar:1"
    assert slots[11] == "squat:supplemental:5"
    assert slots[12] == "bench:warmup:1"
    assert slots[-3:] == ["lateral_raise:1", "lateral_raise:2", "lateral_raise:3"]
    assert len(slots) == 12 + 11 + 5 + 5 + 3
    assert slots.index("face_pull:1") == 23


def test_main_slots_and_minimum_session():
    rx = prescribe_session(P, TMS, position_for(P, 14))      # anchor wave 1, session A
    assert rx.main_slots() == ["squat:work:1", "squat:work:2", "squat:amrap:1",
                               "bench:work:1", "bench:work:2", "bench:amrap:1"]
    assert rx.expected_slots(minimum=True) == rx.main_slots()
    assert rx.expected_slots() == rx.all_slots()
    assert set(rx.main_slots()) < set(rx.all_slots())
    assert all(s.main for lp in rx.lifts for s in lp.sets if s.slot in rx.main_slots())
    assert not any(s.main for lp in rx.lifts for s in lp.sets if s.kind in ("bar", "warmup", "supplemental"))


def test_minimum_session_slots_are_the_deload_main_sets():
    rx = prescribe_session(P, TMS, position_for(P, 12))
    assert rx.main_slots() == [f"{l}:work:{i}" for l in ("squat", "bench") for i in range(1, 5)]


def test_tms_recorded_and_after_bump():
    bumped = {**TMS, "squat": 250.0}
    lp = lift_sets("squat", tms=bumped)
    assert work_view(lp) == [(165.0, 5), (190.0, 5), (215.0, 5)]
    assert [s.weight for s in kinds(lp, "warmup")] == [100.0, 125.0, 150.0]
    assert supp_view(lp) == (5, 5, 165.0)
    rx = prescribe_session(P, bumped, position_for(P, 0))
    assert rx.tms == {"squat": 250.0, "bench": 180.0}
    assert next(l for l in rx.lifts if l.lift == "squat").tm == 250.0


def test_later_macro_tm_test():
    tms = {"squat": 270.0, "bench": 200.0, "deadlift": 355.0, "press": 125.0}
    expect = {"squat": [190, 215, 245, 270], "bench": [140, 160, 180, 200],
              "deadlift": [250, 285, 320, 355], "press": [87.5, 100, 112.5, 125]}
    for lift, weights in expect.items():
        lp = lift_sets(lift, "tm_test", 0, tms=tms)
        assert [s.weight for s in kinds(lp, "work")] == [float(w) for w in weights]


def test_macro_cycle_does_not_change_weights():
    assert [s.weight for s in lift_sets("squat", seq=2 + 22).sets] == [s.weight for s in lift_sets("squat", seq=2).sets]


def test_missing_tm_raises():
    with pytest.raises(ValueError):
        prescribe_session(P, {"squat": 240.0}, position_for(P, 0))            # bench missing
    # TMs for the other session's lifts are not needed
    prescribe_session(P, {"squat": 240.0, "bench": 180.0}, position_for(P, 0))


def test_exact_is_unrounded_and_weight_is_rounded():
    lp = lift_sets("deadlift")
    work1 = kinds(lp, "work")[0]
    assert work1.exact == 204.75 and work1.weight == 205.0
    assert work1.step == 5.0
    assert lift_sets("bench").sets[0].step == 2.5


def test_integer_tms_accepted():
    lp = lift_sets("squat", tms={"squat": 240, "bench": 180})
    assert work_view(lp)[0] == (155.0, 5)


def test_sets_are_hashable_and_frozen():
    s = lift_sets("squat").sets[0]
    assert hash(s) == hash(s)
    with pytest.raises(Exception):
        s.weight = 1.0


def test_property_weights_on_the_grid_above_bar_and_monotone():
    """Across many TMs and every position: weights are multiples of the step, never below the bar,
    nondecreasing across work sets, and the supplemental weight equals the first work set."""
    import random
    from fractions import Fraction
    rng = random.Random(1234)
    for _ in range(60):
        tms = {"squat": 5.0 * rng.randint(20, 120), "bench": 2.5 * rng.randint(30, 160),
               "deadlift": 5.0 * rng.randint(30, 140), "press": 2.5 * rng.randint(20, 80)}
        for seq in range(22):
            rx = prescribe_session(P, tms, position_for(P, seq))
            for lp in rx.lifts:
                for s in lp.sets:
                    assert Fraction(str(s.weight)) % Fraction(str(lp.step)) == 0 or s.kind == "bar"
                    assert s.weight >= 45.0
                    assert abs(s.weight - s.exact) <= max(lp.step / 2, 45.0 - s.exact)
                work = [s.weight for s in lp.sets if s.main]
                assert work == sorted(work)
                supp = [s for s in lp.sets if s.kind == "supplemental"]
                if supp:
                    assert {s.weight for s in supp} == {work[0]}
                warm = [s.weight for s in lp.sets if s.kind in ("bar", "warmup")]
                assert warm == sorted(warm)
