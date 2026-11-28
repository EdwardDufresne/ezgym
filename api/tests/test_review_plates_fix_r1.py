"""Independent review (fix r1) of the LIFO plate-move planner.

Everything expected here is derived from docs/spec-v2.md "Plates" with a separately written oracle:
integer quarter-pound units, a plain memoised recursion over (set, weight option, multiset), no import of
the planner's helpers other than the public interface under test. Cost rules used by the oracle:

* stacks are heaviest-first, transition cost = (len(old) - common prefix) + (len(new) - common prefix);
* the first set costs len(new) from the empty bar, and the final strip of the last stack to the empty bar
  costs len(last) (each lift starts empty and ends stripped); total moves == 2 x plates added;
* options per set: the nominal weight (nearest loadable, ties lower), plus for adjustable warm-ups every
  multiple of the step within max_adjust of the exact value that is >= bar and loadable;
* a transition is legal if the new weight is above the old one, or both sets sit at their nominal weight;
* lexicographic tie-break (documented in plan 5.2): moves, sets using an avoided plate, deviation, plates.
"""
import itertools
import random
from fractions import Fraction
from functools import lru_cache

import pytest

from app.plates import (PlateInventory, PlateSet, format_stack, plan_plates, stack_for, transition_moves)
from app.program.config import load_program
from app.program.position import position_for
from app.program.prescription import prescribe_session
from app.services.payload import plan_lift, plate_inventory

Q = 4  # quarter-pound units per lb


def u(x) -> int:
    f = Fraction(str(x)) * Q
    assert f.denominator == 1, x
    return int(f)


class Oracle:
    """Exhaustive LIFO oracle for one inventory. `pairs` maps plate lb -> pairs per side."""

    def __init__(self, bar, pairs, avoid=()):
        self.bar = u(bar)
        self.plates = sorted(((u(p), n) for p, n in pairs.items() if n), reverse=True)
        self.avoid = {u(a) for a in avoid}
        self.by_side: dict[int, list[tuple[int, ...]]] = {}
        for cs in itertools.product(*[range(n + 1) for _, n in self.plates]):
            side = sum(c * p for c, (p, _) in zip(cs, self.plates))
            self.by_side.setdefault(side, []).append(
                tuple(p for c, (p, _) in zip(cs, self.plates) for _ in range(c)))

    def stacks(self, wu):
        d = wu - self.bar
        return self.by_side.get(d // 2, []) if d >= 0 and d % 2 == 0 else []

    def nearest(self, wu):
        return min((self.bar + 2 * s for s in self.by_side), key=lambda c: (abs(c - wu), c))

    def layers(self, sets, step, adj):
        out = []
        for weight, exact in sets:
            req = u(weight)
            nom = req if self.stacks(req) else self.nearest(req)
            ws = [nom]
            if exact is not None:
                lo, hi, st = u(exact) - u(adj), u(exact) + u(adj), u(step)
                w = -((-lo) // st) * st
                while w <= hi:
                    if w >= self.bar and w != nom and self.stacks(w):
                        ws.append(w)
                    w += st
            out.append((nom, req, [(w, s) for w in ws for s in self.stacks(w)]))
        return out

    @staticmethod
    def lifo(old, new):
        k = 0
        while k < min(len(old), len(new)) and old[k] == new[k]:
            k += 1
        return len(old) - k + len(new) - k

    def best(self, sets, step, adj=5, order="impl"):
        """Minimum cost tuple. order 'moves' -> (moves,), 'impl' -> (moves, avoided sets, deviation units,
        plates), 'plates' -> (moves, plates)."""
        layers = self.layers(sets, step, adj)

        def own(i, w, st):
            if order == "moves":
                return (0,)
            if order == "plates":
                return (0, len(st))
            return (0, int(any(p in self.avoid for p in st)), abs(w - layers[i][1]), len(st))

        @lru_cache(None)
        def go(i, w, st):
            o = own(i, w, st)
            if i == len(layers) - 1:
                return (len(st),) + o[1:]          # terminal: strip the last stack
            res = None
            for w2, st2 in layers[i + 1][2]:
                if not (w2 > w or (w2 == layers[i + 1][0] and w == layers[i][0])):
                    continue
                c = go(i + 1, w2, st2)
                if c is None:
                    continue
                c = tuple(a + b for a, b in zip(((c[0] + self.lifo(st, st2),) + c[1:]), o))
                if res is None or c < res:
                    res = c
            return res

        res = None
        for w, st in layers[0][2]:
            c = go(0, w, st)
            if c is None:
                continue
            c = (c[0] + len(st),) + c[1:]
            if res is None or c < res:
                res = c
        return res


SHIP_COUNTS = {45: 6, 35: 2, 25: 4, 15: 2, 10: 4, 5: 4, 2.5: 4, 1.25: 2}     # Edward's inventory since 2026-11-26 (2 x 15 lb added)
OLD_COUNTS = {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}               # before the 15s: kept as a planner-behaviour fixture
INV = PlateInventory.from_pairs(45, SHIP_COUNTS, avoid=[35])
OR = Oracle(45, {p: n // 2 for p, n in SHIP_COUNTS.items()}, avoid=[35])
OLD_INV = PlateInventory.from_pairs(45, OLD_COUNTS, avoid=[35])
OLD_OR = Oracle(45, {p: n // 2 for p, n in OLD_COUNTS.items()}, avoid=[35])
INVENTORIES = [pytest.param(INV, OR, id="shipped"), pytest.param(OLD_INV, OLD_OR, id="pre-15s")]
NO35 = PlateInventory.from_pairs(45, {k: v for k, v in SHIP_COUNTS.items() if k != 35})
OR_NO35 = Oracle(45, {p: n // 2 for p, n in SHIP_COUNTS.items() if p != 35})

PROGRAM = load_program()
LIFTS = ("squat", "bench", "deadlift", "press")


def planner_cost(plan):
    return (plan.total_moves, plan.avoided_sets, round(plan.total_deviation * Q), plan.total_plates)


def flat(per_side):
    """Per-side Stack -> one entry per plate, heaviest first, in quarter-lb units."""
    return tuple(u(p) for p, n in sorted(per_side, reverse=True) for _ in range(n))


def check_plan(plan, sets, inv, orc, step, max_adjust):
    """Validate a plan from first principles: arithmetic, inventory, LIFO recount, flags, monotonicity."""
    assert len(plan.loads) == len(sets)
    prev = ()
    moves = 0
    for s, ld in zip(sets, plan.loads):
        st = flat(ld.per_side)
        assert list(st) == sorted(st, reverse=True)
        assert u(ld.weight) == orc.bar + 2 * sum(st)
        for p, n in ld.per_side:
            assert n <= inv.pairs(p), (p, n)
        c = Oracle.lifo(prev, st)
        assert ld.changes == c, (ld, prev, st)
        # removed / added reproduce the transition
        k = 0
        while k < min(len(prev), len(st)) and prev[k] == st[k]:
            k += 1
        assert sorted(flat(ld.removed), reverse=True) == sorted(prev[k:], reverse=True)
        assert sorted(flat(ld.added), reverse=True) == sorted(st[k:], reverse=True)
        assert ld.changes == sum(n for _, n in ld.removed) + sum(n for _, n in ld.added)
        # net delta = new - old per plate
        net = {}
        for p in prev:
            net[p] = net.get(p, 0) - 1
        for p in st:
            net[p] = net.get(p, 0) + 1
        assert {u(p): n for p, n in ld.delta} == {p: n for p, n in net.items() if n}
        if s.exact is None:
            assert "adjusted" not in ld.flags
        moves += c
        prev = st
    assert plan.total_changes == moves
    assert plan.strip_moves == len(prev) and plan.total_moves == moves + len(prev)
    assert plan.total_moves == 2 * sum(n for l in plan.loads for _, n in l.added)
    assert plan.total_plates == sum(len(flat(l.per_side)) for l in plan.loads)
    assert plan.avoided_sets == sum(any(u(p) in orc.avoid for p, _ in l.per_side) for l in plan.loads)
    ws = [l.weight for l in plan.loads]
    layers = orc.layers([(s.weight, s.exact) for s in sets], step, max_adjust)
    for i, (l, (nom, req, _)) in enumerate(zip(plan.loads, layers)):
        assert ("adjusted" in l.flags) == (sets[i].exact is not None and u(l.weight) != nom)
        assert ("unloadable" in l.flags) == (nom != req)
        if sets[i].exact is not None and u(l.weight) != nom:
            assert abs(u(l.weight) - u(sets[i].exact)) <= u(max_adjust)
            assert u(l.weight) % u(step) == 0 and l.weight >= 45
    for i in range(1, len(ws)):
        both_nominal = u(ws[i]) == layers[i][0] and u(ws[i - 1]) == layers[i - 1][0]
        assert ws[i] > ws[i - 1] or both_nominal, ws


def session_sets(lp):
    return [PlateSet(s.weight, exact=s.exact if s.kind == "warmup" else None) for s in lp.sets]


def session_oracle_input(lp):
    return [(s.weight, s.exact if s.kind == "warmup" else None) for s in lp.sets]


# --------------------------------------------------------------------------- the spec examples
def test_spec_examples_transition_moves():
    assert transition_moves(((25.0, 1), (10.0, 1)), ((25.0, 2),)) == 2   # 25+10 -> 25+25
    assert transition_moves(((25.0, 1), (10.0, 1)), ((45.0, 1), (5.0, 1))) == 4   # 25+10 -> 45+5
    assert transition_moves(((45.0, 1), (10.0, 1)), ((45.0, 1), (25.0, 1), (10.0, 1))) == 3
    assert transition_moves((), ()) == 0
    assert transition_moves((), ((45.0, 1),)) == 1 and transition_moves(((45.0, 1),), ()) == 1
    # input order is irrelevant: stacks are read heaviest-first
    assert transition_moves(((10.0, 1), (25.0, 1)), ((10.0, 1), (25.0, 2))) == 3  # [25,10] -> [25,25,10]
    # an independent oracle agrees on random pairs
    rng = random.Random(5)
    for _ in range(300):
        a = sorted((rng.choice([45, 35, 25, 10, 5, 2.5]) for _ in range(rng.randint(0, 6))), reverse=True)
        b = sorted((rng.choice([45, 35, 25, 10, 5, 2.5]) for _ in range(rng.randint(0, 6))), reverse=True)
        grp = lambda xs: tuple((float(p), xs.count(p)) for p in sorted(set(xs), reverse=True))  # noqa: E731
        assert transition_moves(grp(a), grp(b)) == Oracle.lifo(tuple(u(x) for x in a), tuple(u(x) for x in b))


def test_spec_example_through_the_planner_25_10_to_25_25():
    """Without 35s: 115 = 25+10 per side, 145 = 25+25 per side, 145 alt = 45+5 (the biggest-first stack)."""
    p = plan_plates([PlateSet(115), PlateSet(145)], NO35, step=5)
    assert [format_stack(l.per_side) for l in p.loads] == ["25 · 10", "25 · 25"]
    assert [l.changes for l in p.loads] == [2, 2] and p.total_changes == 4
    assert p.strip_moves == 2 and p.total_moves == 6          # 2 + 2 loading, then 25+25 comes off
    # costing the biggest-first alternative by hand: 2 + (2 + 2) + strip 2 = 8
    assert OR_NO35.best([(115, None), (145, None)], 5, order="moves") == (6,)
    assert transition_moves(p.loads[0].per_side, ((45.0, 1), (5.0, 1))) == 4


def test_first_set_costs_its_plate_count_and_the_final_strip_is_counted():
    one = plan_plates([PlateSet(155)], INV, step=5)
    assert (one.total_changes, one.strip_moves, one.total_moves) == (2, 2, 4)
    assert plan_plates([PlateSet(45)], INV, step=5).total_moves == 0
    # stripping to the bar in the MIDDLE counts, and so does the strip at the end (empty already here: free)
    assert plan_plates([PlateSet(155), PlateSet(45)], INV, step=5).total_moves == 4
    assert plan_plates([PlateSet(45), PlateSet(155)], INV, step=5).total_moves == 4      # 2 on, 2 off
    p = plan_plates([PlateSet(155), PlateSet(155)], INV, step=5)
    assert p.total_moves == 2 * sum(n for l in p.loads for _, n in l.added) == 4


# --------------------------------------------------------------------------- global minimum vs oracle
def test_every_shipped_session_at_starting_tms_is_minimal_and_valid():
    tms = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    for seq in range(22):
        for lp in prescribe_session(PROGRAM, tms, position_for(PROGRAM, seq)).lifts:
            sets = session_sets(lp)
            plan = plan_plates(sets, INV, step=lp.step, max_adjust=5.0)
            oin = session_oracle_input(lp)
            assert planner_cost(plan) == OR.best(oin, lp.step), (seq, lp.lift)
            assert plan.total_moves == OR.best(oin, lp.step, order="moves")[0]
            check_plan(plan, sets, INV, OR, lp.step, 5.0)


@pytest.mark.parametrize("tms", [
    {"squat": 135.0, "bench": 95.0, "deadlift": 185.0, "press": 65.0},
    {"squat": 205.0, "bench": 150.0, "deadlift": 275.0, "press": 87.5},
    {"squat": 285.0, "bench": 215.0, "deadlift": 365.0, "press": 120.0},
    {"squat": 322.5, "bench": 247.5, "deadlift": 455.0, "press": 147.5},
])
def test_shipped_sessions_at_other_tms_match_oracle(tms):
    for seq in range(22):
        for lp in prescribe_session(PROGRAM, tms, position_for(PROGRAM, seq)).lifts:
            sets = session_sets(lp)
            plan = plan_plates(sets, INV, step=lp.step, max_adjust=5.0)
            assert planner_cost(plan) == OR.best(session_oracle_input(lp), lp.step), (seq, lp.lift, tms)
            check_plan(plan, sets, INV, OR, lp.step, 5.0)


@pytest.mark.parametrize("inv_obj,oracle,want_totals", [
    pytest.param(None, OR, {"squat": 214, "bench": 202, "deadlift": 256, "press": 178}, id="shipped-with-15s"),
    pytest.param(OLD_INV, OLD_OR, {"squat": 236, "bench": 256, "deadlift": 296, "press": 184}, id="pre-15s"),
])
def test_program_totals_per_macro_cycle(inv_obj, oracle, want_totals):
    """Moves per lift over one 11-session cycle, from the oracle's own minimum (not the planner's report).
    Shipped inventory (2 x 15 lb added 2026-11-26): 214 / 202 / 256 / 178. The pre-15s inventory stays as a fixture: 236 / 256 / 296 / 184."""
    tms = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    inv = plate_inventory(PROGRAM) if inv_obj is None else inv_obj
    got, want = dict.fromkeys(LIFTS, 0), dict.fromkeys(LIFTS, 0)
    for seq in range(22):
        for lp in prescribe_session(PROGRAM, tms, position_for(PROGRAM, seq)).lifts:
            plan = plan_lift(PROGRAM, lp, inv) if inv_obj is None else plan_plates(session_sets(lp), inv, step=lp.step, max_adjust=5.0)
            got[lp.lift] += plan.total_moves
            want[lp.lift] += oracle.best(session_oracle_input(lp), lp.step, order="moves")[0]
    assert got == want == want_totals


@pytest.mark.parametrize("INV,OR", INVENTORIES)
def test_random_fixed_sequences_match_oracle_with_shipped_inventory(INV, OR):
    rng = random.Random(20261125)
    for _ in range(250):
        ws = [45 + 2.5 * rng.randint(-2, 150) for _ in range(rng.randint(1, 9))]
        sets = [PlateSet(w) for w in ws]
        plan = plan_plates(sets, INV, step=5)
        assert planner_cost(plan) == OR.best([(w, None) for w in ws], 5), ws
        check_plan(plan, sets, INV, OR, 5, 5.0)


@pytest.mark.parametrize("INV,OR", INVENTORIES)
def test_random_sequences_with_adjustable_warmups_match_oracle(INV, OR):
    rng = random.Random(77)
    for _ in range(150):
        step = rng.choice([2.5, 5.0])
        adj = rng.choice([0.0, 2.5, 5.0, 7.5, 10.0])
        base = 45 + step * rng.randint(0, 20)
        sets = [PlateSet(45)] if rng.random() < 0.5 else []
        w = base
        for _ in range(rng.randint(1, 4)):  # increasing warm-ups with an unrounded exact value
            w += step * rng.randint(0, 6)
            sets.append(PlateSet(w, exact=w + rng.choice([-2, -1, -0.5, 0, 0.75, 1.75])))
        for _ in range(rng.randint(0, 5)):  # then fixed work/supplemental sets, any order
            sets.append(PlateSet(45 + step * rng.randint(0, 60)))
        plan = plan_plates(sets, INV, step=step, max_adjust=adj)
        oin = [(s.weight, s.exact) for s in sets]
        assert planner_cost(plan) == OR.best(oin, step, adj), (oin, step, adj)
        check_plan(plan, sets, INV, OR, step, adj)


@pytest.mark.parametrize("counts,avoid", [
    ({45: 2}, ()),                                        # a single pair of 45s
    ({45: 3, 25: 1, 10: 3}, ()),                          # odd counts: 3 -> 1 pair, 1 -> 0 pairs
    ({45: 4, 25: 2, 10: 2, 5: 2}, (25,)),                 # avoid plate in the middle of the range
    ({100: 2, 45: 4, 35: 2, 25: 2, 15: 2, 5: 4, 1.25: 2}, (35, 15)),   # exotic plates, two avoided
    ({45: 4, 25: 4, 10: 2, 5: 2, 2.5: 4}, (45,)),         # the heaviest plate avoided
])
def test_random_sequences_with_custom_inventories_match_oracle(counts, avoid):
    inv = PlateInventory.from_pairs(45, counts, avoid=avoid)
    orc = Oracle(45, {p: n // 2 for p, n in counts.items()}, avoid=avoid)
    rng = random.Random(hash(tuple(sorted(counts.items()))) & 0xFFFF)
    top = 45 + 2 * sum(p * (n // 2) for p, n in counts.items())
    for _ in range(60):
        ws = [min(top + 5, 45 + 2.5 * rng.randint(0, int((top - 45) / 2.5) + 2)) for _ in range(rng.randint(1, 7))]
        sets = [PlateSet(w, exact=w if rng.random() < 0.3 else None) for w in ws]
        plan = plan_plates(sets, inv, step=2.5, max_adjust=5)
        assert planner_cost(plan) == orc.best([(s.weight, s.exact) for s in sets], 2.5, 5), ws
        check_plan(plan, sets, inv, orc, 2.5, 5)


# --------------------------------------------------------------------------- tie-breaks
def test_without_avoided_plates_ties_break_on_fewest_plates():
    """No avoid list and nothing adjustable, so the spec order is exactly (moves, plates)."""
    rng = random.Random(3)
    for _ in range(150):
        ws = [45 + 2.5 * rng.randint(0, 120) for _ in range(rng.randint(1, 8))]
        plan = plan_plates([PlateSet(w) for w in ws], NO35, step=5)
        want = OR_NO35.best([(w, None) for w in ws], 5, order="plates")
        assert (plan.total_moves, plan.total_plates) == want, ws


def test_biggest_first_breaks_the_last_tie():
    # 145 alone: 45+5 and 25+25 both cost 2 moves with 2 plates; biggest-first picks 45+5
    p = plan_plates([PlateSet(145)], NO35, step=5)
    assert format_stack(p.loads[0].per_side) == "45 · 5"
    assert stack_for(145, NO35, allow_avoided=False) == ((45.0, 1), (5.0, 1))


def test_35s_only_where_strictly_fewer_moves():
    for seq in range(22):
        for lp in prescribe_session(PROGRAM, {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0},
                                    position_for(PROGRAM, seq)).lifts:
            sets = session_sets(lp)
            with_35 = plan_plates(sets, INV, step=lp.step)
            without = plan_plates(sets, NO35, step=lp.step)
            if with_35.avoided_sets:
                assert with_35.total_changes < without.total_changes, (seq, lp.lift)
            else:
                assert with_35.total_changes == without.total_changes, (seq, lp.lift)


def test_deterministic_and_pure():
    sets = [PlateSet(45), PlateSet(95, exact=96), PlateSet(120, exact=120), PlateSet(145, exact=144), PlateSet(155)]
    a = plan_plates(sets, INV, step=5)
    assert a == plan_plates(list(sets), INV, step=5) == plan_plates(tuple(sets), INV, step=5)


# --------------------------------------------------------------------------- edge cases
def test_empty_and_single_and_duplicate_sets():
    assert plan_plates([], INV, step=5).loads == ()
    assert plan_plates([], INV, step=5).total_changes == 0
    p = plan_plates([PlateSet(155)] * 4, INV, step=5)
    assert [l.changes for l in p.loads] == [2, 0, 0, 0] and p.total_changes == 2
    assert all(l.delta == () and l.removed == () and l.added == () for l in p.loads[1:])


def test_decreasing_sequence_is_allowed_for_fixed_sets_and_costs_correctly():
    p = plan_plates([PlateSet(205), PlateSet(155), PlateSet(95)], INV, step=5)
    assert planner_cost(p) == OR.best([(205, None), (155, None), (95, None)], 5)
    assert [l.weight for l in p.loads] == [205, 155, 95]


@pytest.mark.parametrize("INV,OR,top", [pytest.param(INV, OR, 587.5, id="shipped"), pytest.param(OLD_INV, OLD_OR, 557.5, id="pre-15s")])
def test_unloadable_and_below_bar_weights_are_replaced_and_flagged(INV, OR, top):
    p = plan_plates([PlateSet(30), PlateSet(46), PlateSet(101.25), PlateSet(900)], INV, step=5)
    assert [l.weight for l in p.loads] == [45.0, 45.0, 100.0, top]
    assert all(l.flags[0] == "unloadable" for l in p.loads) and p.loads[3].flags[0] == "unloadable"
    check_plan(p, [PlateSet(30), PlateSet(46), PlateSet(101.25), PlateSet(900)], INV, OR, 5, 5.0)


def test_adjustment_stays_within_window_and_strictly_increasing():
    rng = random.Random(41)
    for _ in range(200):
        step = rng.choice([2.5, 5.0])
        w0 = 45 + step * rng.randint(0, 10)
        sets = []
        w = w0
        for _ in range(rng.randint(2, 5)):
            sets.append(PlateSet(w, exact=w + rng.choice([-1.25, -0.5, 0, 0.75, 1.25])))
            w += step * rng.randint(1, 3)
        sets.append(PlateSet(w + step))
        plan = plan_plates(sets, INV, step=step, max_adjust=5)
        ws = [l.weight for l in plan.loads]
        assert all(b > a for a, b in zip(ws, ws[1:])), ws
        for s, l in zip(sets, plan.loads):
            if s.exact is not None and l.weight != s.weight:
                assert abs(l.weight - s.exact) <= 5 + 1e-9 and l.weight >= 45


def test_adjustment_only_when_it_strictly_saves_moves():
    rng = random.Random(8)
    for _ in range(120):
        step = rng.choice([2.5, 5.0])
        sets, w = [PlateSet(45)], 45 + step * rng.randint(1, 8)
        for _ in range(3):
            sets.append(PlateSet(w, exact=w + rng.uniform(-2, 2)))
            w += step * rng.randint(1, 4)
        sets += [PlateSet(w), PlateSet(w)]
        free = plan_plates(sets, INV, step=step, max_adjust=5)
        pinned = plan_plates(sets, INV, step=step, max_adjust=0)
        if any("adjusted" in l.flags for l in free.loads):
            assert free.total_changes < pinned.total_changes, [s.weight for s in sets]
        else:
            assert free.total_changes == pinned.total_changes


def test_max_adjust_zero_and_huge_never_cross_the_bar():
    sets = [PlateSet(45, exact=42), PlateSet(52.5, exact=52.5), PlateSet(62.5, exact=63)]
    assert all(l.weight == s.weight for l, s in zip(plan_plates(sets, INV, step=2.5, max_adjust=0).loads, sets))
    big = plan_plates(sets, INV, step=2.5, max_adjust=500)
    assert all(l.weight >= 45 for l in big.loads)
    assert planner_cost(big) == OR.best([(s.weight, s.exact) for s in sets], 2.5, 500)


def test_inputs_that_are_not_valid_raise_value_error():
    for bad in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError):
            plan_plates([PlateSet(bad)], INV, step=5)
    for kw in ({"step": 0}, {"step": -2.5}, {"step": 5, "max_adjust": -1}):
        with pytest.raises(ValueError):
            plan_plates([PlateSet(100)], INV, **kw)


def test_bar_only_inventory():
    bare = PlateInventory(45, ())
    p = plan_plates([PlateSet(100), PlateSet(45)], bare, step=5)
    assert [l.weight for l in p.loads] == [45.0, 45.0] and p.total_changes == 0


def test_float_noise_is_not_rounded_away():
    p = plan_plates([PlateSet(117.50000000001)], INV, step=2.5)
    assert p.loads[0].weight == 117.5 and p.loads[0].flags[0] == "unloadable"


def test_payload_plan_lift_reports_moves_not_delta_size():
    """The API's plate_changes and per-set changes are LIFO moves; recount them from the shipped stacks."""
    tms = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    inv = plate_inventory(PROGRAM)
    for seq in (0, 1, 6, 14, 20):
        for lp in prescribe_session(PROGRAM, tms, position_for(PROGRAM, seq)).lifts:
            plan = plan_lift(PROGRAM, lp, inv)
            prev = ()
            for ld in plan.loads:
                st = flat(ld.per_side)
                assert ld.changes == Oracle.lifo(prev, st)
                prev = st
            assert plan.total_changes == sum(l.changes for l in plan.loads)
