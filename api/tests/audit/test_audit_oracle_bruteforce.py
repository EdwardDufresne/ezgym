"""Independent brute-force oracle for app.plates.plan_plates (audit round 1).

Built only from the documented contract (public signatures, dataclass fields, docstring/spec):
  * stacks are LIFO, heaviest innermost; per side use at most floor(count/2) of each plate
  * transition cost = (len(old)-common prefix) + (len(new)-common prefix); first load = len(new) (empty bar),
    final strip = len(last stack)
  * fixed set: weight -> itself if loadable else nearest loadable (ties lower)
  * adjustable set: its base weight, or any multiple of `step` within `max_adjust` of `exact`,
    >= bar, loadable; consecutive chosen weights must satisfy w > pw or (both at nominal)  [plan-sprint1 5.3]
  * cost vector: (moves incl. strip, sets using an avoided plate, total deviation, total plates per side)
Does not reuse any helper from app.plates or tests/.
"""
from __future__ import annotations

import itertools
import math
import random
from fractions import Fraction

import pytest
from hypothesis import HealthCheck, given, settings, strategies as st

from app.plates import PlateInventory, PlateSet, plan_plates, transition_moves

F = lambda x: Fraction(str(x))  # noqa: E731


# ------------------------------------------------------------------ oracle
def all_stacks(inv: PlateInventory, per_side: Fraction):
    """Every per-side multiset summing to per_side, as heaviest-first tuples of Fractions."""
    plates = [(F(p), n // 2) for p, n in inv.counts if n // 2 > 0]
    plates.sort(reverse=True)
    out = []

    def rec(i, rem, acc):
        if rem == 0:
            out.append(tuple(acc))
            return
        if i == len(plates) or rem < 0:
            return
        p, mx = plates[i]
        for c in range(min(mx, int(rem // p)) + 1):
            rec(i + 1, rem - c * p, acc + [p] * c)

    rec(0, per_side, [])
    return out


def loadable_weights(inv: PlateInventory):
    bar = F(inv.bar)
    plates = [(F(p), n // 2) for p, n in inv.counts if n // 2 > 0]
    sums = {Fraction(0)}
    for p, mx in plates:
        sums = {s + k * p for s in sums for k in range(mx + 1)}
    return {bar + 2 * s for s in sums}


def transition(old, new):
    c = 0
    for a, b in zip(old, new):
        if a != b:
            break
        c += 1
    return len(old) - c + len(new) - c


def oracle_layers(sets, inv, step, max_adjust):
    bar = F(inv.bar)
    lw = loadable_weights(inv)
    avoid = {F(a) for a in inv.avoid}
    step, max_adjust = F(step), F(max_adjust)
    layers = []
    for s in sets:
        req = F(s.weight)
        base = req if req in lw else min(lw, key=lambda w: (abs(w - req), w))
        cands = {base}
        if s.exact is not None:
            ex = F(s.exact)
            k0 = math.floor((ex - max_adjust) / step)
            k1 = math.ceil((ex + max_adjust) / step)
            for k in range(k0, k1 + 1):
                w = k * step
                if abs(w - ex) <= max_adjust and w >= bar and w in lw:
                    cands.add(w)
        layer = []
        for w in sorted(cands):
            for stk in all_stacks(inv, (w - bar) / 2):
                av = 1 if any(p in avoid for p in stk) else 0
                layer.append((w, stk, av, abs(w - req), w == base))
        layers.append(layer)
    return layers


def ok_pair(prev, cur):
    """docs/plan-sprint1.md 5: allowed iff w > pw, or (w == nominal and pw == previous nominal)."""
    return cur[0] > prev[0] or (cur[4] and prev[4])


def node_cost(prev, cur):
    moves = transition(prev[1], cur[1]) if prev else len(cur[1])
    return (moves, cur[2], cur[3], len(cur[1]))


def add(a, b):
    return tuple(x + y for x, y in zip(a, b))


ZERO = (0, 0, Fraction(0), 0)


def oracle_dp(layers):
    """Lexicographic min-plus DP (independent of app code)."""
    prev = {i: node_cost(None, n) for i, n in enumerate(layers[0])}
    for L in range(1, len(layers)):
        cur = {}
        for j, n in enumerate(layers[L]):
            best = None
            for i, c in prev.items():
                p = layers[L - 1][i]
                if not ok_pair(p, n):
                    continue
                v = add(c, node_cost(p, n))
                if best is None or v < best:
                    best = v
            if best is not None:
                cur[j] = best
        prev = cur
    return min(add(c, (len(layers[-1][i][1]), 0, Fraction(0), 0)) for i, c in prev.items())


def oracle_product(layers):
    best = None
    for combo in itertools.product(*layers):
        if any(not ok_pair(a, b) for a, b in zip(combo, combo[1:])):
            continue
        tot = (len(combo[-1][1]), 0, Fraction(0), 0)
        prev = None
        for n in combo:
            tot = add(tot, node_cost(prev, n))
            prev = n
        if best is None or tot < best:
            best = tot
    return best


def oracle(sets, inv, step, max_adjust):
    layers = oracle_layers(sets, inv, step, max_adjust)
    size = 1
    for l in layers:
        size *= max(1, len(l))
    if size <= 30000:
        v = oracle_product(layers)
        assert v == oracle_dp(layers), "oracle self-check (product vs DP) disagrees"
        return v
    return oracle_dp(layers)


# ------------------------------------------------------------------ checks on a returned plan
def expand(stack):
    out = []
    for p, n in stack:
        out += [F(p)] * n
    return tuple(sorted(out, reverse=True))


def check_plan(sets, inv, step, max_adjust, plan):
    assert len(plan.loads) == len(sets)
    avoid = {F(a) for a in inv.avoid}
    bar = F(inv.bar)
    stacks = []
    for s, ld in zip(sets, plan.loads):
        stk = expand(ld.per_side)
        # per_side listing is biggest-first and consistent with weight
        assert [p for p, _ in ld.per_side] == sorted((p for p, _ in ld.per_side), reverse=True)
        assert bar + 2 * sum(stk, Fraction(0)) == F(ld.weight), (ld, stk)
        for p, n in ld.per_side:
            assert n >= 1 and n <= dict(inv.counts).get(p, 0) // 2, ("over inventory", ld)
        stacks.append(stk)
    # independent recount of moves
    moves = [len(stacks[0])] + [transition(a, b) for a, b in zip(stacks, stacks[1:])]
    assert [ld.changes for ld in plan.loads] == moves
    assert plan.total_changes == sum(moves)
    assert plan.strip_moves == len(stacks[-1])
    assert plan.total_moves == sum(moves) + len(stacks[-1]) == plan.total_changes + plan.strip_moves
    # total moves == 2 x plates added over the lift (every plate added is later removed)
    added = len(stacks[0]) + sum(len(b) - sum(1 for _ in itertools.takewhile(lambda t: t[0] == t[1], zip(a, b)))
                                 for a, b in zip(stacks, stacks[1:]))
    assert plan.total_moves == 2 * added
    assert plan.total_plates == sum(len(s) for s in stacks)
    assert plan.avoided_sets == sum(1 for s in stacks if any(p in avoid for p in s))
    assert abs(F(plan.total_deviation) - sum(abs(F(ld.weight) - F(s.weight)) for s, ld in zip(sets, plan.loads))) < F('1e-9')
    # removed/added bookkeeping
    prev = ()
    for ld, stk in zip(plan.loads, stacks):
        c = 0
        for a, b in zip(prev, stk):
            if a != b:
                break
            c += 1
        assert expand(ld.removed) == tuple(sorted(prev[c:], reverse=True))
        assert expand(ld.added) == tuple(sorted(stk[c:], reverse=True))
        assert sum(n for _, n in ld.removed) + sum(n for _, n in ld.added) == ld.changes
        prev = stk
    # public transition_moves agrees
    for a, b, ld in zip(plan.loads, plan.loads[1:], plan.loads[1:]):
        assert transition_moves(a.per_side, b.per_side) == ld.changes
    # warm-up rules
    for i, (s, ld) in enumerate(zip(sets, plan.loads)):
        if s.exact is None:
            continue
        w = F(ld.weight)
        req = F(s.weight)
        lw = loadable_weights(inv)
        base = req if req in lw else min(lw, key=lambda x: (abs(x - req), x))
        if w != base:  # adjusted away from base
            ex = F(s.exact)
            assert abs(w - ex) <= F(max_adjust), ("moved beyond max_adjust", s, ld)
            assert w % F(step) == 0, ("adjusted off the step grid", s, ld)
            if i:
                assert w > F(plan.loads[i - 1].weight), ("adjusted not above previous", s, ld)


def run_case(sets, inv, step, max_adjust):
    plan = plan_plates(sets, inv, step=step, max_adjust=max_adjust)
    check_plan(sets, inv, step, max_adjust, plan)
    want = oracle(sets, inv, step, max_adjust)
    got = (plan.total_moves, plan.avoided_sets, F(plan.total_deviation), plan.total_plates)
    assert got[:2] == want[:2] and got[3] == want[3] and abs(got[2] - want[2]) < F('1e-9'), f"cost mismatch got={got} oracle={want}\nsets={sets}\ninv={inv}\nstep={step} adj={max_adjust}\n{plan}"
    assert plan.cost == (plan.total_moves, plan.avoided_sets, plan.total_deviation, plan.total_plates)
    # determinism
    assert plan_plates(sets, inv, step=step, max_adjust=max_adjust) == plan
    return plan


# ------------------------------------------------------------------ fixed regression-style cases
EDWARD_PRE15 = PlateInventory.from_pairs(45, {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35])      # before 2026-11-26
EDWARD_SHIPPED = PlateInventory.from_pairs(45, {45: 6, 35: 2, 25: 4, 15: 2, 10: 4, 5: 4, 2.5: 4, 1.25: 2}, avoid=[35])
EDWARD = EDWARD_SHIPPED
EDWARD_INVENTORIES = [pytest.param(EDWARD_SHIPPED, id="shipped"), pytest.param(EDWARD_PRE15, id="pre-15s")]


@pytest.mark.parametrize("weights", [
    [135, 225, 275], [172.5, 270, 287.5], [95, 135, 185, 225, 275, 315], [315, 275, 225, 135, 95],
    [225, 225, 225], [45], [135, 135, 225, 225, 185, 185], [275, 225, 275],
])
@pytest.mark.parametrize("warm", [False, True])
@pytest.mark.parametrize("inv", EDWARD_INVENTORIES)
def test_edward_inventory(weights, warm, inv):
    sets = [PlateSet(w, exact=w - 1.3 if warm and i < len(weights) - 1 else None) for i, w in enumerate(weights)]
    run_case(sets, inv, 5.0, 5.0)


def test_empty_sequence():
    p = plan_plates([], EDWARD, step=5)
    assert p.total_moves == 0 and p.loads == ()


# ------------------------------------------------------------------ property tests
POOL = [45, 35, 25, 10, 5, 2.5, 1.25, 15, 20, 55, 100]


@st.composite
def inventories(draw):
    bar = draw(st.sampled_from([45, 35, 15, 20]))
    sizes = draw(st.lists(st.sampled_from(POOL), min_size=0, max_size=6, unique=True))
    counts = {p: draw(st.integers(0, 9)) for p in sizes}
    avoid = draw(st.lists(st.sampled_from(sizes), max_size=2, unique=True)) if sizes else []
    return PlateInventory.from_pairs(bar, counts, avoid=avoid)


@st.composite
def cases(draw, max_sets=6):
    inv = draw(inventories())
    step = draw(st.sampled_from([1.25, 2.5, 5.0, 10.0]))
    max_adj = draw(st.sampled_from([0.0, 2.5, 5.0, 7.5, 10.0]))
    n = draw(st.integers(1, max_sets))
    loadable = sorted(loadable_weights(inv))
    shape = draw(st.sampled_from(["inc", "dec", "flat", "mixed", "fsl", "any"]))
    top = float(inv.bar) + draw(st.integers(0, 40)) * 5.0
    ws = []
    for _ in range(n):
        if draw(st.booleans()) and loadable:
            ws.append(float(draw(st.sampled_from(loadable))))
        else:
            ws.append(round(float(draw(st.integers(0, 80))) * 2.5 + (draw(st.sampled_from([0, 0, 0, 1.25, 0.7]))), 2))
    if shape == "inc":
        ws.sort()
    elif shape == "dec":
        ws.sort(reverse=True)
    elif shape == "flat":
        ws = [ws[0]] * n
    elif shape == "fsl":
        ws = sorted(ws)
        ws = ws[:-1] + [ws[-1]]
        ws = ws + [ws[-1] - draw(st.sampled_from([0, 0, 25, 45, 90]))] if n < 6 else ws
        ws = [max(0.0, w) for w in ws]
    sets = []
    for i, w in enumerate(ws):
        warm = draw(st.booleans()) and shape in ("inc", "mixed", "any", "fsl") and i < len(ws) - 1
        exact = round(w + draw(st.sampled_from([0.0, -1.3, 1.1, -2.4, 3.7])), 2) if warm else None
        sets.append(PlateSet(w, exact=exact))
    return sets, inv, step, max_adj


@settings(max_examples=4000, deadline=None, suppress_health_check=list(HealthCheck), derandomize=True)
@given(cases())
def test_matches_bruteforce(case):
    sets, inv, step, max_adj = case
    run_case(sets, inv, step, max_adj)


@settings(max_examples=1500, deadline=None, suppress_health_check=list(HealthCheck), derandomize=True)
@given(cases(max_sets=4))
def test_matches_bruteforce_short(case):
    sets, inv, step, max_adj = case
    run_case(sets, inv, step, max_adj)


@pytest.mark.parametrize("inv", EDWARD_INVENTORIES)
def test_seeded_edward_inventory_random(inv):
    rng = random.Random(20261125)
    for _ in range(150):
        n = rng.randint(1, 6)
        base = sorted(rng.randrange(45, 340, 5) for _ in range(n))
        sets = [PlateSet(float(w), exact=(w - rng.random() * 4 if i < n - 1 and rng.random() < .6 else None))
                for i, w in enumerate(base)]
        run_case(sets, inv, 5.0, 5.0)


@st.composite
def realistic_cases(draw):
    """Edward-like inventories with random counts (odd, zero), mostly loadable ascending warm-ups with exact targets."""
    sizes = [45, 35, 25, 15, 10, 5, 2.5, 1.25]
    counts = {p: draw(st.integers(0, 8)) for p in sizes}
    avoid = [35] if draw(st.booleans()) else []
    inv = PlateInventory.from_pairs(45, counts, avoid=avoid)
    step = draw(st.sampled_from([2.5, 5.0]))
    adj = draw(st.sampled_from([0.0, 2.5, 5.0, 10.0]))
    n = draw(st.integers(2, 6))
    loadable = sorted(w for w in loadable_weights(inv) if w <= 400)
    pick = draw(st.sampled_from(["inc", "inc", "fsl", "mixed"]))
    ws = [float(draw(st.sampled_from(loadable))) for _ in range(n)]
    if pick in ("inc", "fsl"):
        ws.sort()
    if pick == "fsl":
        ws.append(float(ws[-1]) - draw(st.sampled_from([0, 25, 45, 90, 135])))
    sets = []
    for i, w in enumerate(ws):
        warm = draw(st.booleans()) and i < len(ws) - 1 and not (pick == "fsl" and i == len(ws) - 1)
        if warm:
            ex = round(w + draw(st.sampled_from([-4.0, -2.6, -1.2, 0.0, 1.9, 3.3, 4.4])), 2)
            sets.append(PlateSet(float(round(ex / step) * step), exact=ex))
        else:
            sets.append(PlateSet(w))
    return sets, inv, step, adj


@settings(max_examples=1500, deadline=None, suppress_health_check=list(HealthCheck), derandomize=True)
@given(realistic_cases())
def test_matches_bruteforce_realistic(case):
    sets, inv, step, max_adj = case
    run_case(sets, inv, step, max_adj)
