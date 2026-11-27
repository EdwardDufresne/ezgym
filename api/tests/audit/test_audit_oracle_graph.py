"""AUDIT oracle-graph: an independent shortest-path (uniform-cost search) oracle for plate planning.

State = (set index, chosen weight, per-side stack).  Edge cost = LIFO moves between consecutive stacks, with the
first load from the empty bar; terminal cost = strip of the last stack.  The full cost is a lexicographic vector
(moves, sets using a 35, warm-up deviation from nominal, plates on the bar).  Written from the spec only: it does
not import or read the planner's internals, only its public entry points (plan_plates, PlateSet, PlateInventory).
"""
import heapq
import itertools
import random
from fractions import Fraction as F

import pytest

from app.plates import PlateInventory, PlateSet, plan_plates
from app.program.config import load_program
from app.program.position import position_for
from app.program.prescription import prescribe_session

BAR = F(45)
PAIRS = [(F(45), 3), (F(35), 1), (F(25), 2), (F(10), 2), (F(5), 2), (F(5, 2), 2), (F(5, 4), 1)]  # per side
AVOID = F(35)
# Planner-behaviour fixture on the PRE-15s inventory (Edward before 2026-11-26); the shipped inventory is covered in test_plates.py,
# test_review_plates_fix_r1.py and the audit brute-force tests.
INV = PlateInventory(45.0, ((45.0, 6), (35.0, 2), (25.0, 4), (10.0, 4), (5.0, 4), (2.5, 4), (1.25, 2)),
                     frozenset({35.0}))


def _stacks_by_sum():
    out: dict[F, list[tuple]] = {}
    ranges = [range(n + 1) for _, n in PAIRS]
    for combo in itertools.product(*ranges):
        stack = tuple(p for (p, _), c in zip(PAIRS, combo) for _ in range(c))  # heaviest first
        out.setdefault(sum(stack, F(0)), []).append(stack)
    return out


STACKS = _stacks_by_sum()
LOADABLE = sorted(BAR + 2 * s for s in STACKS)


def loadable(w: F) -> bool:
    return (w - BAR) / 2 in STACKS


def nearest(w: F) -> F:
    """Nearest loadable weight, ties go lower."""
    return min(LOADABLE, key=lambda x: (abs(x - w), x))


def lcp(a, b):
    n = 0
    for x, y in zip(a, b):
        if x != y:
            break
        n += 1
    return n


def options(weight: float, exact, step: float, adj: float):
    """[(chosen weight, nominal)]: fixed sets one option, adjustable ones every loadable grid weight within adj."""
    n = F(str(weight))
    base = n if loadable(n) else nearest(n)
    if exact is None:
        return n, [base], base
    e, st, a = F(str(exact)), F(str(step)), F(str(adj))
    cands = {base}
    k = int((e - a) / st) - 1
    while k * st <= e + a:
        w = k * st
        if w >= BAR and abs(w - e) <= a and loadable(w):
            cands.add(w)
        k += 1
    return n, sorted(cands), base


def _search(sets, step, adj):
    layers = []
    for s in sets:
        n, ws, base = options(s.weight, s.exact, step, adj)
        layers.append((n, base, ws))
    if not layers:
        return (0, 0, F(0), 0), []

    def add(a, b):
        return (a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3])

    def node_cost(i, w, st):
        return (0, int(AVOID in st), abs(w - layers[i][0]), len(st))

    heap, tick, dist, prev = [], itertools.count(), {}, {}
    for w in layers[0][2]:
        for st in STACKS[(w - BAR) / 2]:
            c = add((len(st), 0, F(0), 0), node_cost(0, w, st))
            key = (0, w, st)
            if key not in dist or c < dist[key]:
                dist[key], prev[key] = c, None
                heapq.heappush(heap, (c, next(tick), key))
    last, done = len(layers) - 1, set()
    while heap:
        c, _, key = heapq.heappop(heap)
        if key[0] == "END":
            path, k = [], key[1]
            while k is not None:
                path.append((k[1], k[2]))
                k = prev[k]
            return c, path[::-1]
        if key in done or dist[key] != c:
            continue
        done.add(key)
        i, w, st = key
        if i == last:
            heapq.heappush(heap, (add(c, (len(st), 0, F(0), 0)), next(tick), ("END", key)))
            continue
        base_i = layers[i][1]
        nn, base2, ws = layers[i + 1]
        for w2 in ws:
            if not (w2 > w or (w2 == base2 and w == base_i)):
                continue
            for st2 in STACKS[(w2 - BAR) / 2]:
                k = lcp(st, st2)
                c2 = add(add(c, (len(st) - k + len(st2) - k, 0, F(0), 0)), node_cost(i + 1, w2, st2))
                key2 = (i + 1, w2, st2)
                if key2 not in dist or c2 < dist[key2]:
                    dist[key2], prev[key2] = c2, key
                    heapq.heappush(heap, (c2, next(tick), key2))
    raise AssertionError("no path")


def plan_vector(plan, sets):
    """Cost vector recomputed from the planner's OUTPUT stacks with this module's own arithmetic."""
    prev, moves, avoided, dev, plates = (), 0, 0, F(0), 0
    for s, ld in zip(sets, plan.loads):
        st = tuple(F(str(p)) for p, c in ld.per_side for _ in range(c))
        st = tuple(sorted(st, reverse=True))
        assert BAR + 2 * sum(st, F(0)) == F(str(ld.weight)), "stack does not add up to the weight"
        k = lcp(prev, st)
        moves += len(prev) - k + len(st) - k
        avoided += int(AVOID in st)
        dev += abs(F(str(ld.weight)) - F(str(s.weight)))
        plates += len(st)
        prev = st
    moves += len(prev)
    return (moves, avoided, dev, plates)


def check(sets, step, adj, label):
    plan = plan_plates(sets, INV, step=step, max_adjust=adj)
    best, path = _search(sets, step, adj)
    got = plan_vector(plan, sets)
    issues = []
    if got[0] != best[0]:
        issues.append(f"MOVES planner={got[0]} oracle={best[0]}")
    elif got[1:] != best[1:]:
        issues.append(f"TIEBREAK planner={got[1:]} oracle={best[1:]}")
    if plan.total_moves != got[0]:
        issues.append(f"self-report total_moves={plan.total_moves} vs recomputed {got[0]}")
    ws = [F(str(l.weight)) for l in plan.loads]
    if any(not loadable(w) for w in ws):
        issues.append("planner chose unloadable weight")
    assert not issues, f"{label}: {issues}\n sets={sets}\n planner={[(l.weight, l.per_side) for l in plan.loads]}\n oracle={[(float(w), [float(p) for p in s]) for w, s in path]}"


# ---- real sessions of the shipped program ------------------------------------------------------------------------

def _tm_variants(program):
    base = dict(program.starting_tms)
    yield "start", base
    rng = random.Random(531)
    for j in range(5):
        yield f"v{j}", {k: v + 5 * rng.randint(-4, 12) for k, v in base.items()}
    yield "heavy", {k: v + 60 for k, v in base.items()}
    yield "light", {k: max(60.0, v - 60) for k, v in base.items()}


def _real_cases():
    program = load_program()
    cases = []
    for name, tms in _tm_variants(program):
        for seq in range(program.sessions_per_macro * 2):  # two passes covers leader/anchor/deload/tm_test + wrap
            pos = position_for(program, seq)
            rx = prescribe_session(program, tms, pos)
            for lp in rx.lifts:
                sets = [PlateSet(s.weight, exact=s.exact if s.kind == "warmup" else None) for s in lp.sets]
                cases.append((f"{name}/seq{seq}/{pos.scheme_kind}/{lp.lift}", sets, lp.step, program.warmups.max_adjust))
    return cases


def test_program_covers_all_scheme_kinds():
    program = load_program()
    kinds = {position_for(program, s).scheme_kind for s in range(program.sessions_per_macro)}
    assert {"leader", "anchor", "deload", "tm_test"} <= kinds


REAL = _real_cases()


@pytest.mark.parametrize("label,sets,step,adj", REAL, ids=[c[0] for c in REAL])
def test_real_sessions_match_graph_oracle(label, sets, step, adj):
    check(sets, step, adj, label)


# ---- random long sequences -----------------------------------------------------------------------------------------

def _random_case(rng):
    step = rng.choice([2.5, 5.0])
    adj = rng.choice([0.0, 2.5, 5.0, 5.0, 5.0])
    n = rng.randint(8, 15)
    nw = rng.randint(1, min(5, n - 2))
    sets = []
    w = 45.0
    if rng.random() < 0.5:
        sets.append(PlateSet(45.0))
    for _ in range(nw):
        w += rng.choice([5, 10, 15, 20, 25, 30]) * (step / 2.5 if step == 2.5 else 1) / (2 if step == 2.5 else 1)
        w = round(w / step) * step
        sets.append(PlateSet(w, exact=w + rng.choice([-2.0, -1.0, 0.0, 0.5, 1.0, 2.0])))
    while len(sets) < n:
        w += rng.choice([0, 0, 5, 10, 20, 35, 50])
        w = round(w / step) * step
        if rng.random() < 0.06:
            w += 1.0  # an unloadable fixed weight
        sets.append(PlateSet(w))
    return sets, step, adj


@pytest.mark.parametrize("seed", range(120))
def test_random_long_sequences_match_graph_oracle(seed):
    rng = random.Random(9000 + seed)
    sets, step, adj = _random_case(rng)
    check(sets, step, adj, f"seed{seed}")
