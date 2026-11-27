"""Chunk 2: plate engine tests. Expected values are the hand-computed ones in plan section 7.2.

Cost model: last-in-first-out plate MOVES (spec-v2 "Plates"). Each lift starts on the empty bar and ends
stripped, so a lift costs loads + transitions + the strip of the last stack (`total_moves`; `total_changes` is the
loads + transitions part, `strip_moves` the strip). Session cost vectors were recomputed with a standalone
brute-force script (itertools over every loadable multiset, plain Viterbi, strip in the terminal cost) that
imports nothing from app.
"""
import random
from fractions import Fraction

import pytest

from app.plates import (PlateInventory, PlateSet, format_stack, is_loadable, nearest_loadable,
                        plan_plates, stack_for, transition_moves)

# INV is the PRE-15s inventory (Edward before 2026-11-26). It stays the fixture for the planner-behaviour tests below, whose
# hand-computed expectations (plan 7.2) were derived on it; EDWARD is the shipped inventory with his 2 x 15 lb plates.
INV = PlateInventory.from_pairs(
    45, {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35])
EDWARD = PlateInventory.from_pairs(
    45, {45: 6, 35: 2, 25: 4, 15: 2, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35])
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
    """205 as 45+35 costs 4 moves after 45+10+10+2.5 (take off 10,10,2.5; put on 35); 45+25+10 would cost 5."""
    p = plan([155, 180, 205])
    assert [l.per_side for l in p.loads] == [
        S((45, 1), (10, 1)), S((45, 1), (10, 2), (2.5, 1)), S((45, 1), (35, 1))]
    assert [l.delta for l in p.loads] == [
        S((45, 1), (10, 1)), S((10, 1), (2.5, 1)), S((35, 1), (10, -2), (2.5, -1))]
    assert [l.removed for l in p.loads] == [(), (), S((10, 2), (2.5, 1))]
    assert [l.added for l in p.loads] == [S((45, 1), (10, 1)), S((10, 1), (2.5, 1)), S((35, 1))]
    assert [l.changes for l in p.loads] == [2, 2, 4]
    assert p.total_changes == 8 and p.avoided_sets == 1
    assert [l.flags for l in p.loads] == [(), (), ("avoided_plate",)]


def test_final_strip_is_counted_in_the_objective():
    """Each lift ends with the bar stripped, so the last stack's plates count. Minimising loads + transitions
    alone picks 35+25+... stacks (26 moves with the strip); counting the strip finds 24 (hand count below)."""
    p = plan([172.5, 270, 287.5])
    assert [l.per_side for l in p.loads] == [
        S((45, 1), (10, 1), (5, 1), (2.5, 1), (1.25, 1)),
        S((45, 2), (10, 2), (2.5, 1)),
        S((45, 2), (25, 1), (5, 1), (1.25, 1))]
    # load 5; 45+10+5+2.5+1.25 -> 45+45+10+10+2.5 = 4 off + 4 on = 8; -> 45+45+25+5+1.25 = 3 + 3 = 6
    assert [l.changes for l in p.loads] == [5, 8, 6]
    assert p.total_changes == 19 and p.strip_moves == 5 and p.total_moves == 24
    assert p.cost[0] == 24
    # the stacks that minimise loads + transitions alone (strip ignored), flat heaviest-first
    old = [(35, 25, 2.5, 1.25), (35, 25, 25, 10, 10, 5, 2.5), (35, 25, 25, 10, 10, 5, 5, 2.5, 2.5, 1.25)]
    seq = [()] + old + [()]

    def lifo(x, y):
        k = next((i for i, (u, v) in enumerate(zip(x, y)) if u != v), min(len(x), len(y)))
        return len(x) + len(y) - 2 * k
    assert sum(lifo(x, y) for x, y in zip(seq, seq[1:])) == 26


def test_total_moves_is_twice_the_plates_added():
    p = plan([155, 180, 205, 155])
    added = sum(n for l in p.loads for _, n in l.added)
    assert p.total_moves == 2 * added == p.total_changes + p.strip_moves
    assert p.strip_moves == sum(n for _, n in p.loads[-1].per_side)


def test_strip_of_a_bar_only_lift_is_free():
    p = plan([45, 45])
    assert p.strip_moves == 0 and p.total_moves == 0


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
    assert p.total_changes == 6  # 45+35 (2), swap 35 for 10 (2), strip to the bar (2), no change (0)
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


def test_squat_leader_wave1_plan():
    """Two stack plans tie at the optimum here, so assert weights, cost and the per-set move total."""
    sets = session(240, 5, True, [155, 180, 205], 155, 5)
    p = run(sets, 5)
    assert [l.weight for l in p.loads] == [45, 95, 115, 145, 155, 180, 205] + [155] * 5
    assert p.cost == (18, 1, 5, 23)          # 16 loading moves + 2 to strip the last 45+10
    assert sum(l.changes for l in p.loads) == p.total_changes == 16 and p.strip_moves == 2
    assert [l.flags for l in p.loads if "adjusted" in l.flags] == [("adjusted",)]
    assert p.loads[2].requested == 120 and p.loads[2].flags == ("adjusted",)
    # without adjusting the warm-ups the same session costs 18 loading moves, 20 with the strip
    assert plan_plates(sets, INV, step=5, max_adjust=0).total_moves == 20


def test_deadlift_leader_wave1_exact_plan():
    sets = session(315, 5, True, [205, 235, 270], 205, 5)
    assert [(s.weight, s.exact) for s in sets[1:4]] == [(125, 126), (160, 157.5), (190, 189)]
    p = run(sets, 5)
    assert [l.weight for l in p.loads] == [45, 125, 155, 185, 205, 235, 270] + [205] * 5
    assert [l.per_side for l in p.loads] == [
        (), S((35, 1), (5, 1)), S((45, 1), (10, 1)), S((45, 1), (25, 1)),
        S((45, 1), (25, 1), (10, 1)), S((45, 1), (25, 2)),
        S((45, 1), (25, 2), (10, 1), (5, 1), (2.5, 1))] + [S((45, 1), (25, 1), (10, 1))] * 5
    assert [l.changes for l in p.loads] == [0, 2, 4, 2, 1, 2, 3, 5, 0, 0, 0, 0]
    assert p.cost == (22, 1, 10, 33)         # 19 loading moves + 3 to strip the last 45+25+10
    assert p.total_changes == 19 and p.strip_moves == 3
    assert plan_plates(sets, INV, step=5, max_adjust=0).total_moves == 26      # 23 loading + 3 strip


SQ_DELOAD = [170, 190, 215, 240]
DL_DELOAD = [220, 250, 285, 315]
BP_DELOAD = [125, 145, 162.5, 180]
OHP_DELOAD = [72.5, 85, 95, 105]


@pytest.mark.parametrize("name,sets,step,cost", [
    ("squat leader w1", session(240, 5, True, [155, 180, 205], 155, 5), 5, (18, 1, 5, 23)),
    ("squat anchor w3", session(240, 5, True, [180, 205, 230], 180, 3), 5, (26, 1, 5, 26)),
    ("squat deload/test", session(240, 5, True, SQ_DELOAD), 5, (22, 4, 5, 20)),
    ("bench leader w1", session(180, 2.5, False, [117.5, 135, 152.5], 117.5, 5), 2.5, (22, 0, 10, 32)),
    ("bench anchor w3", session(180, 2.5, False, [135, 152.5, 170], 135, 3), 2.5, (22, 0, 10, 17)),
    ("bench deload/test", session(180, 2.5, False, BP_DELOAD), 2.5, (26, 0, 10, 18)),
    ("deadlift leader w1", session(315, 5, True, [205, 235, 270], 205, 5), 5, (22, 1, 10, 33)),
    ("deadlift anchor w3", session(315, 5, True, [235, 270, 300], 235, 3), 5, (26, 1, 10, 32)),
    ("deadlift deload/test", session(315, 5, True, DL_DELOAD), 5, (28, 1, 10, 22)),
    ("press leader w1", session(105, 2.5, False, [67.5, 80, 90], 67.5, 5), 2.5, (16, 0, 5, 20)),
    ("press anchor w3", session(105, 2.5, False, [80, 90, 100], 80, 3), 2.5, (20, 0, 5, 21)),
    ("press deload/test", session(105, 2.5, False, OHP_DELOAD), 2.5, (14, 0, 5, 10)),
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
def _flat(stack):
    return [pl for pl, c in sorted(stack, reverse=True) for _ in range(c)]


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
        assert dict(l.delta) == want  # net per-plate difference
        assert [pl for pl, _ in l.delta] == sorted((pl for pl, _ in l.delta), reverse=True)
        # the real moves: take the removed plates off the outside, then put the added plates on
        before, rem, add = _flat(prev.items()), _flat(l.removed), _flat(l.added)
        assert before[len(before) - len(rem):] == rem
        assert before[:len(before) - len(rem)] + add == _flat(cur.items())
        assert not (rem and add and rem[0] == add[0])  # the shared inner prefix is kept in full
        assert l.changes == len(rem) + len(add) == transition_moves(tuple(prev.items()), l.per_side)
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
    # 205 alone: 45+25+10 (3 moves) vs 45+35 (2 moves): the 35 saves moves, so it IS used
    assert plan([205]).loads[0].per_side == S((45, 1), (35, 1))
    # after 155 as well: swap 10 for 35 (2 moves) beats adding 25 on top of a re-added 10 (3 moves)
    assert plan([155, 205]).total_changes == 4 and plan([155, 205]).avoided_sets == 1
    # 95 -> 117.5: 25 then 25+10+1.25 costs 3 in total; the 35 variant costs 4, so no 35
    assert plan([95, 117.5]).avoided_sets == 0


def test_invalid_args():
    with pytest.raises(ValueError):
        plan_plates([PlateSet(100)], INV, step=0)
    with pytest.raises(ValueError):
        plan_plates([PlateSet(100)], INV, step=5, max_adjust=-1)


# --------------------------------------------------------------------- LIFO move cost (spec-v2 "Plates")
def test_spec_transition_examples():
    """Edward's examples: 25+10 -> 25+25 costs 2; 25+10 -> 45+5 costs 4."""
    assert transition_moves(S((25, 1), (10, 1)), S((25, 2))) == 2
    assert transition_moves(S((25, 1), (10, 1)), S((45, 1), (5, 1))) == 4


def test_transition_moves_properties():
    assert transition_moves((), ()) == 0
    assert transition_moves((), S((45, 1), (10, 1))) == 2          # first set: len(new) from the empty bar
    assert transition_moves(S((45, 1), (10, 1)), ()) == 2
    assert transition_moves(S((45, 1), (10, 1)), S((45, 1), (10, 1))) == 0
    # a plate under a change is taken off and put back: 45+10 -> 45+25+10 is 3 moves, not 1
    assert transition_moves(S((45, 1), (10, 1)), S((45, 1), (25, 1), (10, 1))) == 3
    # adding to the outside only is cheap
    assert transition_moves(S((45, 1)), S((45, 1), (10, 1), (2.5, 1))) == 2


NO35 = PlateInventory.from_pairs(45, {45: 6, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2})


def test_planner_picks_the_cheaper_stack_for_the_spec_example():
    """115 = 25+10, then 145: 25+25 (2 moves) beats 45+5 (4 moves) although 45+5 is 'biggest first'."""
    p = plan_plates([PlateSet(115), PlateSet(145)], NO35, step=5)
    assert [l.per_side for l in p.loads] == [S((25, 1), (10, 1)), S((25, 2))]
    assert p.loads[1].removed == S((10, 1)) and p.loads[1].added == S((25, 1))
    assert [l.changes for l in p.loads] == [2, 2] and p.total_changes == 4


def test_moves_count_first_set_from_empty_bar_and_skip_the_final_strip():
    assert plan([155]).total_changes == 2          # put on 45+10; taking them off afterwards is free
    assert plan([45]).total_changes == 0
    assert plan([155, 45]).total_changes == 4      # but stripping mid-lift for a lighter set counts


def test_tie_break_biggest_first_for_equal_moves_and_plates():
    # per side 50: 45+5 and 25+25 both take 2 plates; biggest-first wins
    assert plan([145]).loads[0].per_side == S((45, 1), (5, 1))
    # per side 20: 10+10 only at 2 plates, and a repeat costs nothing
    p = plan([85, 85])
    assert [l.per_side for l in p.loads] == [S((10, 2))] * 2 and p.total_changes == 2


def test_removed_plus_readded_plate_counts_each_move():
    """45+10 -> 45+25+10 keeps only the 45: the 10 comes off and goes back on. Net delta is just +25."""
    p = plan_plates([PlateSet(155), PlateSet(205)], NO35, step=5)
    l = p.loads[1]
    assert l.per_side == S((45, 1), (25, 1), (10, 1))
    assert l.delta == S((25, 1)) and l.removed == S((10, 1)) and l.added == S((25, 1), (10, 1))
    assert l.changes == 3 and p.total_changes == 5


# --------------------------------------------------------------------- shipped inventory (with the 2 x 15 lb)
@pytest.mark.parametrize("weight,default,with35", [
    (125, S((25, 1), (15, 1)), S((35, 1), (5, 1))),                      # 40 per side: 25+15 now (was 25+10+5)
    (155, S((45, 1), (10, 1)), S((45, 1), (10, 1))),                     # 55: 45+10
    (180, S((45, 1), (15, 1), (5, 1), (2.5, 1)), S((45, 1), (15, 1), (5, 1), (2.5, 1))),   # 67.5: largest plates first
    (205, S((45, 1), (25, 1), (10, 1)), S((45, 1), (35, 1))),            # 80: the 35s are only offered when asked
    (270, S((45, 2), (15, 1), (5, 1), (2.5, 1)), S((45, 2), (15, 1), (5, 1), (2.5, 1))),   # 112.5
    (587.5, None, S((45, 3), (35, 1), (25, 2), (15, 1), (10, 2), (5, 2), (2.5, 2), (1.25, 1))),
])
def test_canonical_stacks_with_the_15s(weight, default, with35):
    assert stack_for(weight, EDWARD, allow_avoided=False) == default
    assert stack_for(weight, EDWARD, allow_avoided=True) == with35


def test_shipped_inventory_loadability_and_range():
    assert EDWARD.pairs(15) == 1 and EDWARD.pairs(25) == 2
    w = 45.0
    while w <= 587.5:
        assert is_loadable(w, EDWARD), w                                 # every 2.5 from the bar to the new maximum
        w += 2.5
    assert not is_loadable(590, EDWARD) and nearest_loadable(590, EDWARD) == 587.5
    assert nearest_loadable(560, EDWARD) == 560                          # was 557.5 before the 15s


def test_squat_bar_to_stack_moves_with_the_15s_hand_counted():
    """Session 0 squat (Leader 1, TM 240): 25+25 stays on for the whole lift. Hand count 0+1+1+2+1+3+3+4 = 15, +3 strip."""
    sets = [PlateSet(45), PlateSet(95, exact=96), PlateSet(120, exact=120), PlateSet(145, exact=144),
            PlateSet(155), PlateSet(180), PlateSet(205)] + [PlateSet(155)]
    p = plan_plates(sets, EDWARD, step=5, max_adjust=5.0)
    assert [format_stack(l.per_side) for l in p.loads] == [
        "bar", "25", "25 + 10", "25 + 25", "25 + 25 + 5", "25 + 25 + 15 + 2.5", "25 + 25 + 15 + 10 + 5", "25 + 25 + 5"]
    assert [l.changes for l in p.loads] == [0, 1, 1, 2, 1, 3, 3, 4]
    assert p.total_changes == 15 and p.strip_moves == 3 and p.total_moves == 18
