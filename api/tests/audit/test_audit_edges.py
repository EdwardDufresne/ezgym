"""Edge-case audit of app.plates (audit round 1, edges). Black-box: public API and documented contract only."""
from __future__ import annotations

import itertools
import random
import time
from fractions import Fraction

import pytest

from app.plates import (PlateInventory, PlateSet, format_stack, is_loadable, nearest_loadable,
                        plan_plates, stack_for, transition_moves)

# Planner-behaviour fixture on the PRE-15s inventory (Edward before 2026-11-26); the shipped inventory is covered in test_plates.py,
# test_review_plates_fix_r1.py and the audit brute-force tests.
COUNTS = {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}
INV = PlateInventory.from_pairs(45, COUNTS, avoid=[35])
MAXW = 557.5


def fixed(*ws):
    return [PlateSet(w) for w in ws]


def plan(ws, inv=INV, **kw):
    return plan_plates(fixed(*ws) if not isinstance(ws[0], PlateSet) else ws, inv, step=kw.pop("step", 5), **kw)


def plates_of(load):
    return sum(n for _, n in load.per_side)


def check_invariants(p, inv=INV):
    """Self-consistency of any returned plan."""
    assert p.total_moves == p.total_changes + p.strip_moves
    assert p.total_changes == sum(l.changes for l in p.loads)
    assert p.strip_moves == (plates_of(p.loads[-1]) if p.loads else 0)
    prev = ()
    for l in p.loads:
        assert l.changes == transition_moves(prev, l.per_side)
        assert l.changes == sum(n for _, n in l.removed) + sum(n for _, n in l.added)
        assert l.weight == pytest.approx(inv.bar + 2 * sum(pl * n for pl, n in l.per_side))
        for pl, n in l.per_side:
            assert n <= inv.pairs(pl)
        prev = l.per_side
    return p


# ------------------------------------------------------------ single / boundary weights
def test_weight_equals_bar():
    p = check_invariants(plan([45]))
    assert p.loads[0].per_side == () and p.loads[0].flags == ()
    assert p.total_moves == 0 and p.strip_moves == 0 and p.total_plates == 0


def test_weight_below_bar_snaps_to_bar_and_flags():
    p = check_invariants(plan([40]))
    l = p.loads[0]
    assert l.weight == 45 and l.requested == 40 and "unloadable" in l.flags and l.per_side == ()


@pytest.mark.parametrize("w,exp", [(0, 45), (-10, 45), (44.99, 45)])
def test_below_bar_variants(w, exp):
    p = plan([w])
    assert p.loads[0].weight == exp and "unloadable" in p.loads[0].flags


def test_unloadable_between_steps_nearest_and_flag():
    inv = PlateInventory.from_pairs(45, {45: 6, 25: 4, 10: 4, 5: 4, 2.5: 4})  # no 1.25
    assert not is_loadable(47.5, inv) and is_loadable(50, inv)
    assert nearest_loadable(47.5, inv) == 45  # tie 45/50 -> lower
    p = check_invariants(plan([47.5], inv), inv)
    assert p.loads[0].weight == 45 and p.loads[0].flags == ("unloadable",)
    p = plan([48], inv)
    assert p.loads[0].weight == 50


def test_unloadable_always_flagged_loadable_never():
    for w in [46, 47.5, 48, 49, 50, 132.5, 133, 557.5]:
        l = plan([w]).loads[0]
        assert ("unloadable" in l.flags) == (not is_loadable(w, INV)), w


def test_above_max_loadable():
    assert not is_loadable(560, INV) and nearest_loadable(560, INV) == MAXW
    p = check_invariants(plan([600, 700]))
    assert [l.weight for l in p.loads] == [MAXW, MAXW]
    assert all("unloadable" in l.flags for l in p.loads)
    assert p.loads[1].changes == 0


def test_max_loadable_exact():
    p = check_invariants(plan([MAXW]))
    # max needs the avoided 35 pair, so the flag is expected
    assert p.loads[0].flags == ("avoided_plate",) and p.loads[0].weight == MAXW


def test_float_noise():
    for w in [132.49999, 132.50001]:
        assert nearest_loadable(w, INV) == 132.5
        assert not is_loadable(w, INV)
        l = plan([w]).loads[0]
        assert l.weight == 132.5 and "unloadable" in l.flags and l.requested == w
    # classic binary noise values are read via shortest repr, so are exact
    assert is_loadable(0.1 + 0.2 + 132.2, INV) is False or True  # no crash
    assert is_loadable(132.5, INV) and is_loadable(float("132.50"), INV)
    a = plan([45 + 2 * 12.5]).loads[0]
    assert a.weight == 70


def test_nonfinite_rejected_or_safe():
    for bad in [float("nan"), float("inf")]:
        with pytest.raises((ValueError, ArithmeticError, TypeError)):
            plan([bad])


# ------------------------------------------------------------ inventory shapes
def test_odd_counts_leftover_plate_unused():
    inv = PlateInventory.from_pairs(45, {45: 3, 25: 4, 5: 4})
    assert inv.pairs(45) == 1
    assert not is_loadable(45 + 2 * 90, inv)  # would need two 45s a side
    assert stack_for(45 + 2 * 45, inv, allow_avoided=True) == ((45.0, 1),)
    p = check_invariants(plan([225, 315], inv), inv)
    for l in p.loads:
        assert all(n <= inv.pairs(pl) for pl, n in l.per_side)
    assert p.loads[1].weight < 315 and "unloadable" in p.loads[1].flags


def test_single_plate_count_is_zero_pairs():
    inv = PlateInventory.from_pairs(45, {45: 1, 25: 2})
    assert inv.pairs(45) == 0
    assert nearest_loadable(135, inv) == 95  # only one 25 per side


def test_inventory_missing_size():
    inv = PlateInventory.from_pairs(45, {45: 6, 25: 4, 10: 4})  # no 5, 2.5, 1.25, 35
    assert is_loadable(65, inv) and not is_loadable(55, inv)
    p = check_invariants(plan([55, 100, 135], inv), inv)
    assert [l.weight for l in p.loads][0] in (45, 65)  # 55 is 10 from 45/65: tie goes lower
    assert p.loads[0].weight == 45


def test_inventory_empty():
    inv = PlateInventory(45, ())
    assert nearest_loadable(225, inv) == 45 and not is_loadable(135, inv) and is_loadable(45, inv)
    p = check_invariants(plan([135, 225], inv), inv)
    assert [l.weight for l in p.loads] == [45, 45]
    assert p.total_moves == 0
    assert all("unloadable" in l.flags for l in p.loads)


def test_inventory_all_odd_singletons():
    inv = PlateInventory(45, ((45, 1), (25, 1)))
    assert plan([135], inv).loads[0].weight == 45


def test_inventory_validation():
    with pytest.raises(ValueError):
        PlateInventory(0, ())
    with pytest.raises(ValueError):
        PlateInventory(45, ((0, 2),))
    with pytest.raises(ValueError):
        PlateInventory(45, ((45, -2),))


def test_inventory_duplicate_entries_merge():
    a = PlateInventory(45, ((45, 2), (45, 4), (25, 2)))
    b = PlateInventory(45, ((25, 2), (45, 6)))
    assert a == b


def test_all_avoided_inventory():
    inv = PlateInventory.from_pairs(45, {35: 4}, avoid=[35])
    p = check_invariants(plan([115, 185], inv), inv)
    assert [l.weight for l in p.loads] == [115, 185]
    assert all("avoided_plate" in l.flags for l in p.loads)


def test_custom_bar():
    inv = PlateInventory.from_pairs(35, {25: 4, 10: 4, 5: 2})
    p = check_invariants(plan([35, 55, 85], inv), inv)
    assert p.loads[0].per_side == ()


# ------------------------------------------------------------ sequence shapes
def test_duplicate_consecutive_weights_cost_zero():
    p = check_invariants(plan([225, 225, 225]))
    assert p.loads[1].changes == 0 and p.loads[2].changes == 0
    assert p.loads[1].delta == () and p.loads[1].removed == () and p.loads[1].added == ()
    assert p.total_moves == p.loads[0].changes + p.loads[0].changes


def test_duplicate_adjustable_warmups_stay_nominal():
    sets = [PlateSet(135, exact=137.0), PlateSet(135, exact=137.0)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    assert p.loads[0].weight == p.loads[1].weight


def test_strictly_decreasing_sequence():
    ws = [315, 275, 225, 185, 135, 95, 45]
    p = check_invariants(plan(ws))
    assert [l.weight for l in p.loads] == ws
    assert p.loads[-1].changes <= plates_of(p.loads[-2]) + 0  # to the bare bar: strip only
    assert p.strip_moves == 0


def test_decreasing_with_adjustable_never_reorders():
    sets = [PlateSet(300), PlateSet(200, exact=201.3), PlateSet(100, exact=98.7)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    assert [l.weight for l in p.loads][0] == 300


def test_fsl_after_top_set():
    sets = [PlateSet(135, exact=134.0), PlateSet(185, exact=186.0), PlateSet(225, exact=226.0),
            PlateSet(255), PlateSet(200), PlateSet(200), PlateSet(200)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    ws = [l.weight for l in p.loads]
    assert ws[3:] == [255, 200, 200, 200]
    assert ws[0] < ws[1] < ws[2] <= 255 or ws[0] < ws[1] < ws[2]
    assert p.loads[5].changes == 0 and p.loads[6].changes == 0
    for l in p.loads[3:]:
        assert "adjusted" not in l.flags


def test_single_set_counts_load_and_strip():
    for w in [45, 50, 135, 225, 315, 405, 557.5]:
        p = check_invariants(plan([w]))
        n = plates_of(p.loads[0])
        assert p.total_changes == n and p.strip_moves == n and p.total_moves == 2 * n
    # fewest plates: 225 = 45+45 per side? 90 -> two 45s
    assert plan([225]).loads[0].per_side == ((45.0, 2),)


def test_first_set_counted_from_empty_and_strip_at_end():
    p = plan([135, 225])  # 135: 45 ; 225: 45,45
    assert p.loads[0].changes == 1 and p.loads[1].changes == 1
    assert p.strip_moves == 2 and p.total_moves == 4
    assert p.total_moves == 2 * 2  # 2 x plates added


def test_total_moves_equals_twice_plates_added_when_monotone_stacks():
    rng = random.Random(7)
    for _ in range(60):
        ws = sorted(rng.choice(range(45, 400, 5)) for _ in range(rng.randint(1, 6)))
        p = check_invariants(plan(ws))
        added = sum(n for l in p.loads for _, n in l.added)
        removed_mid = sum(n for l in p.loads for _, n in l.removed)
        assert p.total_moves == added + removed_mid + p.strip_moves
        assert added == removed_mid + p.strip_moves  # every plate added comes off exactly once
        assert p.total_moves == 2 * added


def test_empty_sets():
    p = plan_plates([], INV, step=5)
    assert p.loads == () and p.total_moves == 0 and p.strip_moves == 0 and p.cost[0] == 0


def test_bad_args():
    with pytest.raises(ValueError):
        plan_plates(fixed(135), INV, step=0)
    with pytest.raises(ValueError):
        plan_plates(fixed(135), INV, step=5, max_adjust=-1)


# ------------------------------------------------------------ max_adjust and strict increase
def test_max_adjust_zero_means_nominal():
    sets = [PlateSet(w, exact=w + 1.1) for w in (95, 135, 175)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=0))
    assert [l.weight for l in p.loads] == [95, 135, 175]
    assert all("adjusted" not in l.flags for l in p.loads)


def test_max_adjust_zero_exact_equals_base_can_still_pick_base():
    p = plan_plates([PlateSet(100, exact=100.0)], INV, step=5, max_adjust=0)
    assert p.loads[0].weight == 100


def test_adjust_within_limit_and_strictly_increasing():
    rng = random.Random(3)
    for _ in range(80):
        n = rng.randint(2, 6)
        ex = sorted(rng.uniform(50, 300) for _ in range(n))
        sets = [PlateSet(float(round(e / 5) * 5), exact=e) for e in ex]
        for ma in (0, 2.5, 5, 10):
            p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=ma))
            ws = [l.weight for l in p.loads]
            for l, s in zip(p.loads, sets):
                if "adjusted" in l.flags:
                    assert abs(l.weight - s.exact) <= ma + 1e-9
                    assert l.weight % 5 == 0
            nominal = [s.weight for s in sets]
            for i in range(1, n):
                assert ws[i] > ws[i - 1] or (ws[i] == nominal[i] and ws[i - 1] == nominal[i - 1])


def test_warmups_that_cannot_stay_increasing():
    # nominal 100,100: only equal weights, adjustments would have to break strictness or equal nominal
    sets = [PlateSet(100, exact=100.0), PlateSet(100, exact=100.0), PlateSet(100, exact=100.0)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    assert all(l.weight == 100 for l in p.loads)


def test_adjust_boxed_in_by_neighbours():
    # 100 and 105 nominal, max_adjust 5: 100 may go to 95.. but not above 105-; 105 may not drop to 100
    sets = [PlateSet(100, exact=102.0), PlateSet(105, exact=103.0)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    ws = [l.weight for l in p.loads]
    assert ws[0] < ws[1] or ws == [100, 105]


def test_adjustable_does_not_change_when_no_saving():
    sets = [PlateSet(135, exact=136.0)]
    p = plan_plates(sets, INV, step=5, max_adjust=5)
    assert p.loads[0].weight == 135 and p.loads[0].flags == ()


def test_adjust_saves_moves_and_is_flagged():
    # 5-lb up-shift can swap a messy stack for a cleaner one; just assert flag consistency
    sets = [PlateSet(w, exact=w) for w in (100, 145, 195, 235)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    base = check_invariants(plan_plates(sets, INV, step=5, max_adjust=0))
    assert p.total_moves <= base.total_moves
    for l, s in zip(p.loads, sets):
        assert ("adjusted" in l.flags) == (l.weight != s.weight)


def test_adjust_never_below_bar():
    sets = [PlateSet(45, exact=43.0), PlateSet(50, exact=48.0)]
    p = check_invariants(plan_plates(sets, INV, step=5, max_adjust=5))
    assert all(l.weight >= 45 for l in p.loads)


def test_step_non_five():
    sets = [PlateSet(w, exact=w + 0.7) for w in (50, 62.5, 80)]
    p = check_invariants(plan_plates(sets, INV, step=2.5, max_adjust=2.5))
    for l in p.loads:
        assert (l.weight / 2.5) == int(l.weight / 2.5)


# ------------------------------------------------------------ determinism
def test_determinism_same_input_twice():
    sets = [PlateSet(w, exact=w + 1.3) for w in (95, 135, 185, 225, 275)] + fixed(225, 225)
    a = plan_plates(sets, INV, step=5, max_adjust=5)
    b = plan_plates(list(sets), INV, step=5, max_adjust=5)
    assert a == b


def test_inventory_dict_order_irrelevant():
    items = list(COUNTS.items())
    sets = [PlateSet(w, exact=w + 1.9) for w in (95, 135, 185, 225, 275, 315)]
    ref = plan_plates(sets, PlateInventory.from_pairs(45, dict(items), avoid=[35]), step=5, max_adjust=5)
    for perm in itertools.islice(itertools.permutations(items), 0, 5040, 211):
        inv = PlateInventory.from_pairs(45, dict(perm), avoid=[35])
        assert inv == PlateInventory.from_pairs(45, dict(items), avoid=[35])
        assert plan_plates(sets, inv, step=5, max_adjust=5) == ref


def test_avoid_given_as_ints_or_floats_same():
    a = PlateInventory.from_pairs(45, COUNTS, avoid=[35])
    b = PlateInventory.from_pairs(45.0, {float(k): v for k, v in COUNTS.items()}, avoid=[35.0])
    ws = [135, 185, 225, 275]
    assert plan(ws, a) == plan(ws, b)


def test_inventory_hash_cache_no_cross_contamination():
    inv2 = PlateInventory.from_pairs(45, {45: 6, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2})  # no 35
    ws = [135, 185, 225, 255]
    p1, p2, p1b = plan(ws, INV), plan(ws, inv2), plan(ws, INV)
    assert p1 == p1b
    assert not any(n == 35 for l in p2.loads for pl, n in l.per_side if pl == 35)


# ------------------------------------------------------------ transition_moves
STACKS = [(), ((45.0, 1),), ((45.0, 2),), ((45.0, 1), (10.0, 2)), ((25.0, 1), (10.0, 1)),
          ((25.0, 2),), ((45.0, 1), (5.0, 1)), ((35.0, 1), (25.0, 1)), ((10.0, 2), (2.5, 1))]


def test_transition_symmetry_identity():
    for a in STACKS:
        assert transition_moves(a, a) == 0
        for b in STACKS:
            assert transition_moves(a, b) == transition_moves(b, a)
            assert transition_moves(a, b) >= 0


def test_transition_triangle_inequality():
    for a, b, c in itertools.product(STACKS, repeat=3):
        assert transition_moves(a, c) <= transition_moves(a, b) + transition_moves(b, c), (a, b, c)


def test_transition_from_and_to_empty_is_plate_count():
    for a in STACKS:
        n = sum(c for _, c in a)
        assert transition_moves((), a) == n == transition_moves(a, ())


def test_transition_documented_examples():
    assert transition_moves(((25.0, 1), (10.0, 1)), ((25.0, 2),)) == 2
    assert transition_moves(((25.0, 1), (10.0, 1)), ((45.0, 1), (5.0, 1))) == 4


def test_transition_input_order_insensitive():
    a = ((10.0, 2), (45.0, 1))  # not heaviest-first
    assert transition_moves(a, ((45.0, 1),)) == 2


# ------------------------------------------------------------ format / stack_for
def test_format_stack():
    assert format_stack(()) == "bar"
    assert format_stack(((45.0, 2), (2.5, 1))) == "45 + 45 + 2.5"


def test_stack_for_below_bar_none():
    assert stack_for(40, INV, allow_avoided=True) is None
    assert stack_for(45, INV, allow_avoided=False) == ()


# ------------------------------------------------------------ performance
def _session():
    # realistic bench day: 4 warm-ups (adjustable), top set, 3 FSL, a back-off
    return ([PlateSet(w, exact=w + 1.7) for w in (95, 135, 175, 205)]
            + fixed(235, 200, 200, 200, 185))


def test_perf_real_session_lift(capsys):
    sets = _session()
    plan_plates(sets, INV, step=5, max_adjust=5)  # warm caches excluded? measure cold separately
    t = []
    for _ in range(5):
        t0 = time.perf_counter()
        plan_plates(sets, INV, step=5, max_adjust=5)
        t.append(time.perf_counter() - t0)
    print(f"\nPERF realistic warm: {min(t)*1000:.1f} ms")
    assert min(t) < 0.100


def test_perf_cold_cache(capsys):
    inv = PlateInventory.from_pairs(45, {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35, ])
    sets = _session()
    t0 = time.perf_counter()
    plan_plates(sets, inv, step=5, max_adjust=5)
    dt = time.perf_counter() - t0
    print(f"\nPERF realistic cold: {dt*1000:.1f} ms")
    assert dt < 0.500


@pytest.mark.parametrize("n,adjustable", [(12, True), (30, True), (60, False)])
def test_perf_worst_realistic(n, adjustable, capsys):
    ws = [135 + 5 * i for i in range(n)]
    sets = [PlateSet(w, exact=w + 2.3) if adjustable else PlateSet(w) for w in ws]
    sets = [s if s.weight <= MAXW else PlateSet(MAXW) for s in sets]
    inv = PlateInventory.from_pairs(45, COUNTS, avoid=[35])
    t0 = time.perf_counter()
    p = plan_plates(sets, inv, step=5, max_adjust=5)
    dt = time.perf_counter() - t0
    print(f"\nPERF n={n} adjustable={adjustable}: {dt*1000:.1f} ms")
    check_invariants(p)
    assert dt < 0.500


def test_perf_fine_step_wide_adjust(capsys):
    sets = [PlateSet(w, exact=w + 1.1) for w in (95, 135, 185, 225, 275, 315)]
    t0 = time.perf_counter()
    plan_plates(sets, INV, step=1.25, max_adjust=10)
    dt = time.perf_counter() - t0
    print(f"\nPERF step1.25 adj10: {dt*1000:.1f} ms")
    assert dt < 0.500


@pytest.mark.xfail(reason="AUDIT ISSUE: exhaustive stack enumeration is ~30 s for a 20-pair gym inventory", strict=False)
def test_perf_huge_inventory(capsys):
    inv = PlateInventory.from_pairs(45, {45: 20, 35: 10, 25: 10, 15: 10, 10: 10, 5: 10, 2.5: 10, 1.25: 10}, avoid=[35])
    t0 = time.perf_counter()
    p = plan_plates([PlateSet(w, exact=w + 1.1) for w in (135, 225, 315, 405)], inv, step=5, max_adjust=5)
    dt = time.perf_counter() - t0
    print(f"\nPERF huge inventory: {dt*1000:.1f} ms")
    assert dt < 0.500
