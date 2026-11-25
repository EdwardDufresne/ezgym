"""Chunk 2: plate engine tests. Expected values are the hand-computed ones in plan section 7.2."""
import random
from fractions import Fraction

import pytest

from app.plates import (PlateInventory, PlateSet, format_stack, is_loadable, nearest_loadable,
                        plan_plates, stack_for)

INV = PlateInventory.from_pairs(
    45, {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35])
S = lambda *xs: tuple((float(p), n) for p, n in xs)  # noqa: E731


def rhu(x, step):
    """Round half up to a multiple of step, floored at the bar (exact arithmetic)."""
    q = Fraction(str(x)) / Fraction(str(step))
    return float(max(45, (q + Fraction(1, 2)) // 1 * Fraction(str(step))))


# --------------------------------------------------------------------- stack_for
@pytest.mark.parametrize("weight,default,with35", [
    (45, (), ()),
    (135, S((45, 1)), S((45, 1))),
    (155, S((45, 1), (10, 1)), S((45, 1), (10, 1))),
    (180, S((45, 1), (10, 2), (2.5, 1)), S((45, 1), (10, 2), (2.5, 1))),
    (205, S((45, 1), (25, 1), (10, 1)), S((45, 1), (35, 1))),
    (225, S((45, 2)), S((45, 2))),
    (315, S((45, 3)), S((45, 3))),
    (125, S((25, 1), (10, 1), (5, 1)), S((35, 1), (5, 1))),
    (117.5, S((25, 1), (10, 1), (1.25, 1)), S((35, 1), (1.25, 1))),
    (62.5, S((5, 1), (2.5, 1), (1.25, 1)), S((5, 1), (2.5, 1), (1.25, 1))),
    (557.5, None, S((45, 3), (35, 1), (25, 2), (10, 2), (5, 2), (2.5, 2), (1.25, 1))),
])
def test_canonical_stacks(weight, default, with35):
    assert stack_for(weight, INV, allow_avoided=False) == default
    assert stack_for(weight, INV, allow_avoided=True) == with35


def test_stack_for_unloadable_returns_none():
    assert stack_for(46, INV, allow_avoided=True) is None
    assert stack_for(40, INV, allow_avoided=True) is None  # below the bar
    assert stack_for(560, INV, allow_avoided=True) is None  # above max


# --------------------------------------------------------------------- loadability
def test_loadability():
    assert is_loadable(47.5, INV) and is_loadable(45, INV) and is_loadable(557.5, INV)
    assert not is_loadable(46, INV) and not is_loadable(40, INV) and not is_loadable(560, INV)
    # every multiple of 2.5 from 45 to 557.5 loads with the real inventory
    w = 45.0
    while w <= 557.5:
        assert is_loadable(w, INV), w
        w += 2.5


def test_nearest_loadable():
    assert nearest_loadable(46, INV) == 45
    assert nearest_loadable(101.25, INV) == 100  # tie -> lower
    assert nearest_loadable(40, INV) == 45
    assert nearest_loadable(560, INV) == 557.5
    assert nearest_loadable(155, INV) == 155


def test_custom_inventory_nearest():
    inv = PlateInventory.from_pairs(45, {45: 2})  # loadable: 45 and 135
    assert nearest_loadable(100, inv) == 135
    assert nearest_loadable(90, inv) == 45  # tie -> lower
    plan = plan_plates([PlateSet(100), PlateSet(90)], inv, step=5)
    assert [l.weight for l in plan.loads] == [135, 45]
    assert all("unloadable" in l.flags for l in plan.loads)


def test_inventory_normalisation_and_pairs():
    a = PlateInventory(45, ((10, 2), (45, 2), (10, 2), (5, 0)))
    assert a.counts == ((45.0, 2), (10.0, 4))
    assert a == PlateInventory.from_pairs(45, {10: 4, 45: 2})
    assert INV.pairs(45) == 3 and INV.pairs(35) == 1 and INV.pairs(1.25) == 1 and INV.pairs(99) == 0
    assert INV.avoid == frozenset({35.0})
    with pytest.raises(ValueError):
        PlateInventory(45, ((-5, 2),))


def test_odd_plate_count_gives_floor_pairs():
    inv = PlateInventory.from_pairs(45, {45: 5})
    assert inv.pairs(45) == 2
    assert not is_loadable(45 + 2 * 135, inv)


# --------------------------------------------------------------------- format_stack
def test_format_stack():
    assert format_stack(((45.0, 1), (10.0, 2))) == "45 + 10 + 10"
    assert format_stack(()) == "bar"
    assert format_stack(((2.5, 1), (1.25, 1))) == "2.5 + 1.25"


# --------------------------------------------------------------------- fixed sequences
def plan(ws, **kw):
    return plan_plates([PlateSet(w) for w in ws], INV, step=5, **kw)


def test_sequence_155_180_205():
    p = plan([155, 180, 205])
    assert [l.per_side for l in p.loads] == [
        S((45, 1), (10, 1)), S((45, 1), (10, 2), (2.5, 1)), S((45, 1), (25, 1), (10, 1))]
    assert [l.delta for l in p.loads] == [
        S((45, 1), (10, 1)), S((10, 1), (2.5, 1)), S((25, 1), (10, -1), (2.5, -1))]
    assert [l.changes for l in p.loads] == [2, 2, 3]
    assert p.total_changes == 7 and p.avoided_sets == 0
    assert all(l.flags == () for l in p.loads)


def test_single_117_5_uses_35():
    p = plan([117.5])
    (l,) = p.loads
    assert l.per_side == S((35, 1), (1.25, 1)) and l.changes == 2
    assert l.flags == ("avoided_plate",) and p.avoided_sets == 1 and p.total_changes == 2


def test_135_then_117_5():
    p = plan([135, 117.5])
    assert [l.per_side for l in p.loads] == [S((45, 1)), S((35, 1), (1.25, 1))]
    assert [l.delta for l in p.loads] == [S((45, 1)), S((45, -1), (35, 1), (1.25, 1))]
    assert [l.changes for l in p.loads] == [1, 3]
    assert p.total_changes == 4 and p.avoided_sets == 1


def test_95_then_117_5_does_not_use_35():
    p = plan([95, 117.5])
    assert [l.per_side for l in p.loads] == [S((25, 1)), S((25, 1), (10, 1), (1.25, 1))]
    assert [l.delta for l in p.loads] == [S((25, 1)), S((10, 1), (1.25, 1))]
    assert p.total_changes == 3 and p.avoided_sets == 0


def test_repeated_weights():
    p = plan([155, 155, 155])
    assert [l.delta for l in p.loads] == [S((45, 1), (10, 1)), (), ()]
    assert p.total_changes == 2 and [l.changes for l in p.loads] == [2, 0, 0]


def test_descending_and_clamped_equal_weights_allowed():
    p = plan([205, 155, 45, 45])
    assert [l.weight for l in p.loads] == [205, 155, 45, 45]
    assert p.loads[2].per_side == () and p.loads[2].delta == S((45, -1), (10, -1))
    assert p.loads[3].delta == ()


def test_empty_bar_first_set():
    p = plan([45])
    assert p.loads[0].per_side == () and p.loads[0].delta == () and p.total_changes == 0
    assert p.total_plates == 0


def test_empty_sets():
    p = plan_plates([], INV, step=5)
    assert p.loads == () and p.cost == (0, 0, 0.0, 0)


def test_fixed_unloadable_in_middle():
    p = plan([155, 46, 205])
    assert [l.weight for l in p.loads] == [155, 45, 205]
    assert p.loads[1].requested == 46 and p.loads[1].flags == ("unloadable",)
    assert p.loads[0].flags == () and "unloadable" not in p.loads[2].flags
    assert p.total_deviation == 1
    assert p.loads[1].delta == S((45, -1), (10, -1))  # 155 -> empty bar


def test_fixed_unloadable_below_bar_and_above_max():
    p = plan([40, 560])
    assert [l.weight for l in p.loads] == [45, 557.5]
    assert all(l.flags[0] == "unloadable" for l in p.loads)
    assert "avoided_plate" in p.loads[1].flags  # 557.5 needs the 35


# --------------------------------------------------------------------- adjustable warm-ups
def warm(*pairs):
    return [PlateSet(w, e) for w, e in pairs]


def test_adjustable_warmup_example():
    sets = [PlateSet(45), PlateSet(100, exact=99), PlateSet(135)]
    p = plan_plates(sets, INV, step=5, max_adjust=5)
    assert [l.weight for l in p.loads] == [45, 95, 135]
    assert [l.per_side for l in p.loads] == [(), S((25, 1)), S((45, 1))]
    assert [l.delta for l in p.loads] == [(), S((25, 1)), S((45, 1), (25, -1))]  # biggest plate first
    assert p.total_changes == 3 and p.total_deviation == 5
    assert p.loads[1].flags == ("adjusted",) and p.loads[1].requested == 100
    assert p.loads[0].flags == () and p.loads[2].flags == ()


def test_max_adjust_zero_disables():
    sets = [PlateSet(45), PlateSet(100, exact=99), PlateSet(135)]
    p = plan_plates(sets, INV, step=5, max_adjust=0)
    assert [l.weight for l in p.loads] == [45, 100, 135]
    assert p.total_changes == 5 and p.total_deviation == 0
    assert all(l.flags == () for l in p.loads)


def test_no_adjust_when_it_does_not_strictly_save():
    p = plan_plates(warm((135, 135), (225, 225)), INV, step=5)
    assert [l.weight for l in p.loads] == [135, 225]


def test_adjust_respects_bar_floor_and_step_grid():
    # press-style first warm-up: nominal 45 (clamped), exact 42
    p = plan_plates(warm((45, 42), (52.5, 52.5), (62.5, 63)), INV, step=2.5)
    assert all(l.weight >= 45 for l in p.loads)
    for l, (_, e) in zip(p.loads, [(0, 42), (0, 52.5), (0, 63)]):
        assert abs(l.weight - e) <= 5 or l.weight == l.requested
        assert l.weight % 2.5 == 0


# --------------------------------------------------------------------- full sessions
WARM = (40, 50, 60)
SUPP = {"leader": 5, "anchor": 3}


def session(tm, step, bar_set, works, supp_w=None, supp_sets=0):
    sets = [PlateSet(45)] if bar_set else []
    for pct in WARM:
        sets.append(PlateSet(rhu(tm * pct / 100, step), exact=tm * pct / 100))
    sets += [PlateSet(w) for w in works] + [PlateSet(supp_w)] * supp_sets
    return sets


def run(sets, step):
    return plan_plates(sets, INV, step=step, max_adjust=5)


def test_squat_leader_wave1_exact_plan():
    p = run(session(240, 5, True, [155, 180, 205], 155, 5), 5)
    assert [l.weight for l in p.loads] == [45, 95, 115, 145, 155, 180, 205] + [155] * 5
    assert [l.per_side for l in p.loads] == [
        (), S((25, 1)), S((25, 1), (10, 1)), S((45, 1), (5, 1)), S((45, 1), (10, 1)),
        S((45, 1), (10, 2), (2.5, 1)), S((45, 1), (25, 1), (10, 1))] + [S((45, 1), (10, 1))] * 5
    assert [l.changes for l in p.loads] == [0, 1, 1, 4, 2, 2, 3, 1, 0, 0, 0, 0]
    assert p.cost == (14, 0, 5, 24)
    assert [l.flags for l in p.loads if l.flags] == [("adjusted",)]
    assert p.loads[2].requested == 120
    # same session without adjusting costs 16
    assert run(session(240, 5, True, [155, 180, 205], 155, 5), 5).total_changes == 14
    assert plan_plates(session(240, 5, True, [155, 180, 205], 155, 5), INV, step=5,
                       max_adjust=0).total_changes == 16


def test_deadlift_leader_wave1_exact_plan():
    sets = session(315, 5, True, [205, 235, 270], 205, 5)
    assert [(s.weight, s.exact) for s in sets[1:4]] == [(125, 126), (160, 157.5), (190, 189)]
    p = run(sets, 5)
    assert [l.weight for l in p.loads] == [45, 125, 155, 185, 205, 235, 270] + [205] * 5
    assert [l.per_side for l in p.loads] == [
        (), S((25, 1), (10, 1), (5, 1)), S((45, 1), (10, 1)), S((45, 1), (25, 1)),
        S((45, 1), (25, 1), (10, 1)), S((45, 2), (5, 1)),
        S((45, 2), (10, 2), (2.5, 1))] + [S((45, 1), (25, 1), (10, 1))] * 5
    assert [l.changes for l in p.loads] == [0, 3, 3, 2, 1, 4, 4, 4, 0, 0, 0, 0]
    assert p.cost == (21, 0, 10, 33)
    assert plan_plates(sets, INV, step=5, max_adjust=0).total_changes == 23


SQ_DELOAD = [170, 190, 215, 240]
DL_DELOAD = [220, 250, 285, 315]
BP_DELOAD = [125, 145, 162.5, 180]
OHP_DELOAD = [72.5, 85, 95, 105]


@pytest.mark.parametrize("name,sets,step,cost", [
    ("squat leader w1", session(240, 5, True, [155, 180, 205], 155, 5), 5, (14, 0, 5, 24)),
    ("squat anchor w3", session(240, 5, True, [180, 205, 230], 180, 3), 5, (18, 0, 5, 28)),
    ("squat deload/test", session(240, 5, True, SQ_DELOAD), 5, (18, 0, 5, 20)),
    ("bench leader w1", session(180, 2.5, False, [117.5, 135, 152.5], 117.5, 5), 2.5, (20, 5, 7.5, 24)),
    ("bench anchor w3", session(180, 2.5, False, [135, 152.5, 170], 135, 3), 2.5, (17, 0, 10, 17)),
    ("bench deload/test", session(180, 2.5, False, BP_DELOAD), 2.5, (16, 0, 10, 18)),
    ("deadlift leader w1", session(315, 5, True, [205, 235, 270], 205, 5), 5, (21, 0, 10, 33)),
    ("deadlift anchor w3", session(315, 5, True, [235, 270, 300], 235, 3), 5, (21, 0, 10, 29)),
    ("deadlift deload/test", session(315, 5, True, DL_DELOAD), 5, (21, 0, 0, 25)),
    ("press leader w1", session(105, 2.5, False, [67.5, 80, 90], 67.5, 5), 2.5, (12, 0, 5, 20)),
    ("press anchor w3", session(105, 2.5, False, [80, 90, 100], 80, 3), 2.5, (11, 0, 5, 20)),
    ("press deload/test", session(105, 2.5, False, OHP_DELOAD), 2.5, (10, 0, 10, 11)),
])
def test_session_cost_vectors(name, sets, step, cost):
    assert run(sets, step).cost == cost, name


def test_session_warmup_nominals_match_plan():
    """Warm-up nominal/exact values from plan 7.1, built by this file's own helper."""
    pick = lambda tm, step: [(s.weight, s.exact) for s in session(tm, step, False, [])]  # noqa: E731
    assert pick(240, 5) == [(95, 96), (120, 120), (145, 144)]
    assert pick(180, 2.5) == [(72.5, 72), (90, 90), (107.5, 108)]
    assert pick(105, 2.5) == [(45, 42), (52.5, 52.5), (62.5, 63)]


# --------------------------------------------------------------------- invariants
def check_invariants(p, sets, inv, step=None, max_adjust=5.0):
    prev = {}
    for l, s in zip(p.loads, sets):
        assert l.requested == s.weight
        assert l.weight >= inv.bar
        assert l.weight == inv.bar + 2 * sum(pl * c for pl, c in l.per_side)
        assert [pl for pl, _ in l.per_side] == sorted((pl for pl, _ in l.per_side), reverse=True)
        for pl, c in l.per_side:
            assert 0 < c <= inv.pairs(pl)
        cur = dict(l.per_side)
        want = {pl: cur.get(pl, 0) - prev.get(pl, 0) for pl in set(cur) | set(prev)}
        want = {k: v for k, v in want.items() if v}
        assert dict(l.delta) == want
        assert [pl for pl, _ in l.delta] == sorted((pl for pl, _ in l.delta), reverse=True)
        assert l.changes == sum(abs(c) for _, c in l.delta)
        prev = cur
    assert p.total_changes == sum(l.changes for l in p.loads)
    assert p.total_plates == sum(c for l in p.loads for _, c in l.per_side)
    assert p.avoided_sets == sum("avoided_plate" in l.flags for l in p.loads)
    assert p.total_deviation == pytest.approx(sum(abs(l.weight - l.requested) for l in p.loads))
    acc = {}
    for l in p.loads:
        for pl, c in l.delta:
            acc[pl] = acc.get(pl, 0) + c
        assert {k: v for k, v in acc.items() if v} == dict(l.per_side)


def test_invariants_on_shipped_sessions():
    for sets, step in [
        (session(240, 5, True, [155, 180, 205], 155, 5), 5),
        (session(315, 5, True, [235, 270, 300], 235, 3), 5),
        (session(180, 2.5, False, [117.5, 135, 152.5], 117.5, 5), 2.5),
        (session(105, 2.5, False, OHP_DELOAD), 2.5),
    ]:
        check_invariants(run(sets, step), sets, INV)


def test_random_fixed_sequences_invariants_and_determinism():
    rng = random.Random(531)
    for _ in range(60):
        ws = [45 + 2.5 * rng.randint(0, 130) for _ in range(rng.randint(1, 10))]
        sets = [PlateSet(w) for w in ws]
        p = plan_plates(sets, INV, step=5)
        check_invariants(p, sets, INV)
        assert [l.weight for l in p.loads] == ws  # everything loadable: nothing replaced
        assert p == plan_plates(sets, INV, step=5)


def test_random_warmup_sequences_strictly_increasing_and_in_window():
    rng = random.Random(1)
    for _ in range(80):
        step = rng.choice([2.5, 5.0])
        tm = rng.choice(range(60, 400, 5))
        sets = session(tm, step, rng.random() < 0.5, [rhu(tm * x / 100, step) for x in (65, 75, 85)],
                       rhu(tm * 0.65, step), 3)
        ma = rng.choice([0, 2.5, 5, 7.5])
        p = plan_plates(sets, INV, step=step, max_adjust=ma)
        check_invariants(p, sets, INV)
        warm_idx = [i for i, s in enumerate(sets) if s.exact is not None]
        ws = [l.weight for l in p.loads]
        for i in warm_idx:
            assert abs(ws[i] - sets[i].exact) <= ma or ws[i] == sets[i].weight
            assert ws[i] % step == 0 or ws[i] == sets[i].weight
        nominal_ws = [s.weight for s in sets]
        for a, b, na, nb in zip(ws, ws[1:], nominal_ws, nominal_ws[1:]):
            assert b > a or (b == nb and a == na)  # never a tie or reversal from adjusting
        # adjusting never costs more than leaving everything nominal
        base = plan_plates(sets, INV, step=step, max_adjust=0)
        assert p.total_changes <= base.total_changes


def test_adjusted_warmups_strictly_increasing_within_warmups():
    rng = random.Random(7)
    for _ in range(80):
        base = rng.choice(range(45, 120, 5))
        nominal = [base, base + rng.choice([5, 10, 15]), base + rng.choice([20, 30, 40])]
        nominal = sorted(set(nominal))
        sets = [PlateSet(w, exact=w + rng.choice([-1.2, -0.5, 0, 0.8, 2.1])) for w in nominal]
        p = plan_plates(sets, INV, step=5, max_adjust=5)
        ws = [l.weight for l in p.loads]
        assert ws == sorted(ws) and len(set(ws)) == len(ws)
        for l, s in zip(p.loads, sets):
            assert abs(l.weight - s.exact) <= 5 or l.weight == s.weight
            assert l.weight % 5 == 0


def test_never_prefers_35_unless_strictly_cheaper():
    # 205 alone: 45+25+10 (3 plates) vs 45+35 (2 plates): the 35 saves changes, so it IS used
    assert plan([205]).loads[0].per_side == S((45, 1), (35, 1))
    # but after 155 the default is cheaper (3 vs 4) so the 35 is not used
    assert plan([155, 205]).avoided_sets == 0


def test_invalid_args():
    with pytest.raises(ValueError):
        plan_plates([PlateSet(100)], INV, step=0)
    with pytest.raises(ValueError):
        plan_plates([PlateSet(100)], INV, step=5, max_adjust=-1)
