"""Independent review (r1) of the plate engine.

Expected values are re-derived here from docs/spec-v2.md, not copied from the implementer's tests:
work weights come from spec percentages with an independent round-half-up, and the planner is
cross-checked against a separately written exhaustive Viterbi oracle over every plate multiset, using
the last-in-first-out move cost.
"""
import itertools
import random
from fractions import Fraction as F

import pytest

from app.plates import (PlateInventory, PlateSet, format_stack, is_loadable, nearest_loadable,
                        plan_plates, stack_for)

# Planner-behaviour fixture on the PRE-15s inventory (Edward before 2026-11-26); the shipped inventory is covered in test_plates.py,
# test_review_plates_fix_r1.py and the audit brute-force tests.
INV = PlateInventory.from_pairs(
    45, {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35])
PAIRS = [(F(45), 3), (F(35), 1), (F(25), 2), (F(10), 2), (F(5), 2), (F(5, 2), 2), (F(5, 4), 1)]
AVOID = F(35)


# ------------------------------------------------------------------ independent helpers
def rhu(value: F, step: F) -> F:
    """Round half up to a multiple of step, floored at the 45 lb bar."""
    return max(F(45), ((value / step) + F(1, 2)).__floor__() * step)


def all_stacks():
    """{per-side sum: [count vectors]} over every multiset the real inventory allows."""
    out = {}
    for cs in itertools.product(*[range(n + 1) for _, n in PAIRS]):
        out.setdefault(sum(c * p for c, (p, _) in zip(cs, PAIRS)), []).append(cs)
    return out


ALL = all_stacks()


def spec_session(tm, step, bar_set, pcts, reps_supp_sets):
    """Spec section 'Program'/'Warm-ups': build PlateSets from raw spec percentages."""
    tm, step = F(tm), F(str(step))
    sets = [PlateSet(45)] if bar_set else []
    for pct in (40, 50, 60):
        ex = tm * pct / 100
        sets.append(PlateSet(float(rhu(ex, step)), exact=float(ex)))
    works = [float(rhu(tm * p / 100, step)) for p in pcts]
    sets += [PlateSet(w) for w in works]
    sets += [PlateSet(works[0])] * reps_supp_sets  # FSL at the first work-set weight
    return sets


def expand(cs):
    """Count vector -> one side's plates heaviest (innermost) first, one entry per plate."""
    return tuple(p for (p, _), c in zip(PAIRS, cs) for _ in range(c))


def lifo_moves(old, new):
    """Spec-v2 "Plates": (len(old) - common prefix) + (len(new) - common prefix), stacks heaviest-first."""
    k = 0
    while k < min(len(old), len(new)) and old[k] == new[k]:
        k += 1
    return len(old) - k + len(new) - k


def brute_min_moves(ws):
    """Fewest total moves for fixed weights over EVERY loadable multiset (first set from the empty bar,
    final strip to the empty bar counted: len of the last stack). Plain Viterbi over (set, multiset); no
    tie-breaks, no 35s rule."""
    prev = {(): 0}
    for w in ws:
        p = (F(str(w)) - 45) / 2
        prev = {st: min(c + lifo_moves(ps, st) for ps, c in prev.items())
                for st in map(expand, ALL[p])}
    return min(c + len(st) for st, c in prev.items())


def strip_inclusive(flat_stacks):
    """Moves over a whole lift for given per-set stacks: load from empty, transitions, strip."""
    seq = ((),) + tuple(flat_stacks) + ((),)
    return sum(lifo_moves(a, b) for a, b in zip(seq, seq[1:]))


def oracle(sets, step, max_adjust=5):
    """Exhaustive Viterbi over (weight option, every loadable multiset); lexicographic cost
    (moves, sets using a 35, deviation, plates on the bar). Written independently of app.plates.
    """
    step, max_adjust, bar = F(str(step)), F(str(max_adjust)), F(45)

    def reach(w):
        return ((w - bar) / 2) in ALL

    layers = []
    for s in sets:
        nom = F(str(s.weight))
        if not reach(nom):  # nearest loadable, tie lower
            cands = sorted(ALL, key=lambda q: (abs(q - (nom - bar) / 2), q))
            nom = bar + 2 * cands[0]
        ws = [nom]
        if s.exact is not None:
            ex = F(str(s.exact))
            k = ((ex - max_adjust) / step).__ceil__()
            while k * step <= ex + max_adjust:
                w = k * step
                if w >= bar and w != nom and reach(w):
                    ws.append(w)
                k += 1
        opts = [(w, nom, cs) for w in ws for cs in ALL[(w - bar) / 2]]
        layers.append((F(str(s.weight)), opts))

    prev = None
    for i, (req, opts) in enumerate(layers):
        cur = {}
        for (w, nom, cs) in opts:
            st = expand(cs)
            own = (int(bool(cs[1])), abs(w - req), len(st))
            if i == 0:
                cur[(w, nom, cs)] = (len(st),) + own
                continue
            best = None
            for (pw, pnom, pcs), pc in prev.items():
                if not (w > pw or (w == nom and pw == pnom)):
                    continue
                c = (pc[0] + lifo_moves(expand(pcs), st), pc[1] + own[0], pc[2] + own[1], pc[3] + own[2])
                if best is None or c < best:
                    best = c
            if best is not None:
                cur[(w, nom, cs)] = best
        prev = cur
    # terminal: strip the last stack to the empty bar (len of that stack) is part of the objective
    c = min((c[0] + len(expand(k[2])), *c[1:]) for k, c in prev.items())
    return (c[0], c[1], float(c[2]), c[3])


# ------------------------------------------------------------------ stacks and loadability
def test_loadable_set_matches_exhaustive_enumeration():
    for p in ALL:
        assert is_loadable(float(45 + 2 * p), INV), p
    # every multiple of 1.25 up to the max that is NOT in ALL must be unloadable
    w = F(45)
    while w <= F(560):
        assert is_loadable(float(w), INV) == (((w - 45) / 2) in ALL), w
        w += F(5, 4)


def test_canonical_stack_is_lexicographically_largest_for_every_weight():
    for p, vecs in ALL.items():
        w = float(45 + 2 * p)
        no35 = [v for v in vecs if not v[1]]
        want = max(no35) if no35 else None
        got = stack_for(w, INV, allow_avoided=False)
        if want is None:
            assert got is None, w
        else:
            assert got == tuple((float(pl), c) for (pl, _), c in zip(PAIRS, want) if c), w
        got35 = stack_for(w, INV, allow_avoided=True)
        want35 = max(vecs)
        assert got35 == tuple((float(pl), c) for (pl, _), c in zip(PAIRS, want35) if c), w


def test_nearest_loadable_brute_force_ties_lower():
    rng = random.Random(11)
    reachable = sorted(float(45 + 2 * p) for p in ALL)
    for _ in range(400):
        x = rng.uniform(0, 600)
        want = min(reachable, key=lambda r: (abs(F(r) - F(x)), r))
        assert nearest_loadable(x, INV) == want, x


# ------------------------------------------------------------------ spec re-derivation
# Raw spec percentages (Program table): leader 65/75/85 FSL 5x5, anchor wave 3 75/85/95 FSL 3x5,
# deload 70/80/90/100, TM test 70/80/90/100.  TMs: 240/180/315/105.  Rounding: 5 for squat+DL,
# 2.5 for bench+press.
def test_work_weights_rederived_from_spec_percentages():
    r = lambda tm, st, pct: float(rhu(F(tm) * pct / 100, F(str(st))))  # noqa: E731
    assert [r(240, 5, p) for p in (65, 75, 85)] == [155, 180, 205]
    assert [r(180, 2.5, p) for p in (65, 75, 85)] == [117.5, 135, 152.5]
    assert [r(315, 5, p) for p in (65, 75, 85)] == [205, 235, 270]
    assert [r(105, 2.5, p) for p in (65, 75, 85)] == [67.5, 80, 90]
    assert [r(240, 5, p) for p in (75, 85, 95)] == [180, 205, 230]
    assert [r(315, 5, p) for p in (70, 80, 90, 100)] == [220, 250, 285, 315]
    assert [r(105, 2.5, p) for p in (70, 80, 90, 100)] == [72.5, 85, 95, 105]


@pytest.mark.parametrize("name,tm,step,bar_set,pcts,supp,cost", [
    ("squat leader w1", 240, 5, True, (65, 75, 85), 5, (18, 1, 5.0, 23)),
    ("squat anchor w3", 240, 5, True, (75, 85, 95), 3, (26, 1, 5.0, 26)),
    ("squat deload", 240, 5, True, (70, 80, 90, 100), 0, (22, 4, 5.0, 20)),
    ("bench leader w1", 180, 2.5, False, (65, 75, 85), 5, (22, 0, 10.0, 32)),
    ("bench anchor w3", 180, 2.5, False, (75, 85, 95), 3, (22, 0, 10.0, 17)),
    ("bench deload", 180, 2.5, False, (70, 80, 90, 100), 0, (26, 0, 10.0, 18)),
    ("deadlift leader w1", 315, 5, True, (65, 75, 85), 5, (22, 1, 10.0, 33)),
    ("deadlift anchor w3", 315, 5, True, (75, 85, 95), 3, (26, 1, 10.0, 32)),
    ("deadlift deload", 315, 5, True, (70, 80, 90, 100), 0, (28, 1, 10.0, 22)),
    ("press leader w1", 105, 2.5, False, (65, 75, 85), 5, (16, 0, 5.0, 20)),
    ("press anchor w3", 105, 2.5, False, (75, 85, 95), 3, (20, 0, 5.0, 21)),
    ("press deload", 105, 2.5, False, (70, 80, 90, 100), 0, (14, 0, 5.0, 10)),
])
def test_plan_matches_independent_oracle_and_plan_table(name, tm, step, bar_set, pcts, supp, cost):
    sets = spec_session(tm, step, bar_set, pcts, supp)
    got = plan_plates(sets, INV, step=step, max_adjust=5).cost
    assert got == cost, name
    assert oracle(sets, step) == cost, name


def test_random_sessions_match_oracle():
    rng = random.Random(2026)
    for _ in range(120):
        tm = rng.choice(range(60, 420, 5))
        step = rng.choice([2.5, 5])
        sets = spec_session(tm, step, rng.random() < 0.5,
                            rng.choice([(65, 75, 85), (75, 85, 95), (70, 80, 90, 100)]),
                            rng.choice([0, 3, 5]))
        ma = rng.choice([0, 2.5, 5, 7.5])
        got = plan_plates(sets, INV, step=step, max_adjust=ma).cost
        assert got == oracle(sets, step, ma), (tm, step, ma)


def test_warmup_nominals_are_spec_40_50_60_rounded():
    s = spec_session(240, 5, True, (65, 75, 85), 0)
    assert [(x.weight, x.exact) for x in s[:4]] == [(45, None), (95, 96), (120, 120), (145, 144)]
    s = spec_session(105, 2.5, False, (65, 75, 85), 0)  # 40% = 42 is below the bar
    assert [(x.weight, x.exact) for x in s[:3]] == [(45, 42), (52.5, 52.5), (62.5, 63)]


# ------------------------------------------------------------------ the 35s rule
def test_35s_used_only_when_strictly_cheaper_across_random_sequences():
    """No-35 plan restricted to default stacks must cost strictly more wherever a 35 is used."""
    no35 = PlateInventory.from_pairs(
        45, {45: 6, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2})
    rng = random.Random(35)
    for _ in range(150):
        ws = [45 + 2.5 * rng.randint(0, 60) for _ in range(rng.randint(1, 8))]
        sets = [PlateSet(w) for w in ws]
        p = plan_plates(sets, INV, step=5)
        q = plan_plates(sets, no35, step=5)
        if p.avoided_sets:
            assert p.total_moves < q.total_moves, ws
        else:
            assert p.total_moves == q.total_moves, ws


# ------------------------------------------------------------------ determinism and purity
def test_idempotent_pure_and_inputs_untouched():
    sets = spec_session(240, 5, True, (65, 75, 85), 5)
    snap = list(sets)
    a = plan_plates(sets, INV, step=5)
    b = plan_plates(list(sets), INV, step=5)
    c = plan_plates(tuple(sets), PlateInventory.from_pairs(
        45, {1.25: 2, 2.5: 4, 5: 4, 10: 4, 25: 4, 35: 2, 45: 6}, avoid={35}), step=5)
    assert a == b == c and sets == snap


def test_returned_weights_are_python_floats_and_json_safe():
    import json
    p = plan_plates(spec_session(180, 2.5, False, (65, 75, 85), 5), INV, step=2.5)
    json.dumps([[l.weight, l.requested, l.per_side, l.delta, l.flags] for l in p.loads])
    assert all(type(l.weight) is float and type(l.requested) is float for l in p.loads)
    assert type(p.total_deviation) is float


# ------------------------------------------------------------------ edges and flags
def test_bar_only_inventory_flags_everything_above_bar():
    bare = PlateInventory(45, ())
    p = plan_plates([PlateSet(100), PlateSet(45)], bare, step=5)
    assert [l.weight for l in p.loads] == [45, 45]
    assert p.loads[0].flags == ("unloadable",) and p.loads[1].flags == ()


def test_adjustable_nominal_unloadable_still_flagged_and_loaded():
    p = plan_plates([PlateSet(45), PlateSet(101, exact=101), PlateSet(135)], INV, step=5)
    assert "unloadable" in p.loads[1].flags and p.loads[1].weight == 100


def test_adjusted_and_unloadable_flags_independent():
    # 101 nominal is unloadable; if the planner adjusts it the flags must reflect both facts
    p = plan_plates([PlateSet(45), PlateSet(101, exact=101), PlateSet(135)], INV, step=5)
    fl = p.loads[1].flags
    assert ("adjusted" in fl) == (p.loads[1].weight != 100)


def test_non_finite_weights_raise_value_error_not_hang():
    for bad in (float("nan"), float("inf")):
        with pytest.raises(ValueError):
            plan_plates([PlateSet(bad)], INV, step=5)


def test_weight_below_bar_is_clamped_and_flagged():
    p = plan_plates([PlateSet(30)], INV, step=5)
    assert p.loads[0].weight == 45 and p.loads[0].flags == ("unloadable",)


def test_adjusted_window_is_inclusive_and_on_step_grid():
    # exact 100: 95 and 105 are both exactly 5 away; with nominal 100 the cheapest after a
    # 25-only start is 95 ([25] -> [25] 0 changes... ) so the boundary value must be reachable.
    sets = [PlateSet(95), PlateSet(100, exact=100), PlateSet(155)]
    p = plan_plates(sets, INV, step=5, max_adjust=5)
    ws = [l.weight for l in p.loads]
    assert ws[0] < ws[1] < ws[2] and abs(ws[1] - 100) <= 5 and ws[1] % 5 == 0


def test_adjusting_never_overlaps_a_fixed_neighbour():
    rng = random.Random(9)
    for _ in range(100):
        a = rng.choice(range(45, 200, 5))
        sets = [PlateSet(a), PlateSet(a + 5 * rng.randint(1, 4), exact=a + rng.uniform(5, 20)),
                PlateSet(a + 30)]
        ws = [l.weight for l in plan_plates(sets, INV, step=5).loads]
        for (x, nx), (y, ny) in zip(zip(ws, [s.weight for s in sets]),
                                    zip(ws[1:], [s.weight for s in sets][1:])):
            assert y > x or (y == ny and x == nx)


def test_max_adjust_larger_than_window_cannot_cross_bar():
    p = plan_plates([PlateSet(45, exact=42), PlateSet(52.5, exact=52.5)], INV, step=2.5,
                    max_adjust=50)
    assert all(l.weight >= 45 for l in p.loads)


def test_format_stack_edge():
    assert format_stack(((1.25, 1),)) == "1.25"
    assert format_stack(((45.0, 3),)) == "45 · 45 · 45"


# ------------------------------------------------------------------ global minimum over all multisets
def test_global_minimum_over_all_multisets_equals_planner():
    """Formerly an xfail: the old planner only tried the canonical biggest-first stack (and its 35 variant)
    per weight. Searching every multiset under LIFO stacking finds the true minimum."""
    for ws in ((80.0, 90.0, 137.5), (95.0, 145.0), (115.0, 145.0, 175.0), (100.0, 145.0)):
        assert plan_plates([PlateSet(w) for w in ws], INV, step=5).total_moves == brute_min_moves(ws), ws


def test_biggest_first_stacks_are_not_optimal_under_lifo():
    """95 -> 145: biggest-first loads 25 then 45+5 (1 + 3 = 4, strip 2 = 6 moves in all); 25 then 25+25 is
    1 + 1, strip 2 = 4."""
    p = plan_plates([PlateSet(95), PlateSet(145)], INV, step=5)
    assert [format_stack(l.per_side) for l in p.loads] == ["25", "25 · 25"]
    assert p.total_moves == brute_min_moves([95.0, 145.0]) == 4
    canon = [stack_for(w, INV, allow_avoided=False) for w in (95.0, 145.0)]
    flat = [tuple(pl for pl, n in st for _ in range(n)) for st in canon]
    assert strip_inclusive(flat) == 6


def test_random_fixed_sequences_reach_the_brute_force_minimum():
    rng = random.Random(77)
    for _ in range(150):
        ws = [45 + 2.5 * rng.randint(0, 100) for _ in range(rng.randint(1, 7))]
        got = plan_plates([PlateSet(w) for w in ws], INV, step=5).total_moves
        assert got == brute_min_moves(ws), ws


def test_planner_never_costs_more_than_biggest_first_stacks():
    """The canonical (old) stacks are one candidate among many, so the minimum can only be lower."""
    rng = random.Random(5)
    for _ in range(100):
        ws = [45 + 2.5 * rng.randint(0, 100) for _ in range(rng.randint(1, 8))]
        canon = [stack_for(w, INV, allow_avoided=False) or stack_for(w, INV, allow_avoided=True)
                 for w in ws]
        flat = [tuple(p for p, n in st for _ in range(n)) for st in canon]
        cost = strip_inclusive(flat)
        assert plan_plates([PlateSet(w) for w in ws], INV, step=5).total_moves <= cost, ws
