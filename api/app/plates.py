"""Plate engine (chunk 2): per-side stacks, deltas, flags for one lift's ordered sets.

Pure functions, no I/O. Public API: PlateInventory, PlateSet, PlateLoad, PlatePlan, plan_plates(),
stack_for(), nearest_loadable(), format_stack(). Specified in docs/plan-sprint1.md section 5.
"""
from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from functools import lru_cache
from typing import Iterable, Mapping, Sequence

__all__ = [
    "PlateInventory", "PlateSet", "PlateLoad", "PlatePlan", "Stack",
    "plan_plates", "stack_for", "is_loadable", "nearest_loadable", "format_stack",
]

Stack = tuple[tuple[float, int], ...]  # ((plate, count), ...) per side, biggest plate first
_FStack = tuple[tuple[Fraction, int], ...]


def _fr(x: float | int | Fraction) -> Fraction:
    """Exact Fraction from a float via its shortest repr (1.25 -> 5/4, never binary noise)."""
    return x if isinstance(x, Fraction) else Fraction(str(x))


@dataclass(frozen=True)
class PlateInventory:
    """Bar weight plus plate counts (lb).

    `counts` is (plate, TOTAL plates); loading uses pairs, so 4 x 10 lb is 2 pairs.
    Normalised on construction: merged, zero counts dropped, sorted biggest plate first.
    `avoid` plates are used only where they strictly reduce plate changes (the 35s).
    """
    bar: float
    counts: tuple[tuple[float, int], ...]
    avoid: frozenset[float] = frozenset()

    def __post_init__(self) -> None:
        if self.bar <= 0:
            raise ValueError("bar must be positive")
        merged: dict[float, int] = {}
        for plate, n in self.counts:
            if plate <= 0 or n < 0:
                raise ValueError(f"invalid plate entry ({plate}, {n})")
            merged[float(plate)] = merged.get(float(plate), 0) + int(n)
        norm = tuple(sorted(((p, n) for p, n in merged.items() if n), reverse=True))
        object.__setattr__(self, "counts", norm)
        object.__setattr__(self, "bar", float(self.bar))
        object.__setattr__(self, "avoid", frozenset(float(a) for a in self.avoid))

    @classmethod
    def from_pairs(cls, bar: float, counts: Mapping[float, int],
                   avoid: Iterable[float] = ()) -> "PlateInventory":
        """Build from {plate: total plates} (pairs are derived as total // 2)."""
        return cls(bar, tuple(counts.items()), frozenset(avoid))

    def pairs(self, plate: float) -> int:
        """Pairs available for a plate (total // 2); 0 if the plate is not in the inventory."""
        return dict(self.counts).get(float(plate), 0) // 2


@dataclass(frozen=True)
class PlateSet:
    """One set to load. `exact` not None marks an adjustable warm-up (unrounded target, lb)."""
    weight: float
    exact: float | None = None


@dataclass(frozen=True)
class PlateLoad:
    """The loading of one set. Stacks are per side; delta counts are signed (+ add, - remove)."""
    requested: float
    weight: float
    per_side: Stack
    delta: Stack
    changes: int
    flags: tuple[str, ...]  # subset of "adjusted", "unloadable", "avoided_plate"


@dataclass(frozen=True)
class PlatePlan:
    loads: tuple[PlateLoad, ...]
    total_changes: int
    avoided_sets: int
    total_deviation: float
    total_plates: int

    @property
    def cost(self) -> tuple[int, int, float, int]:
        """(total_changes, avoided_sets, total_deviation, total_plates), the DP objective."""
        return (self.total_changes, self.avoided_sets, self.total_deviation, self.total_plates)


# ---------------------------------------------------------------- stacks and loadability

@lru_cache(maxsize=64)
def _plates(inv: PlateInventory, allow_avoided: bool) -> tuple[tuple[Fraction, int], ...]:
    """(plate, pairs) biggest first, optionally without avoided plates."""
    return tuple((_fr(p), n // 2) for p, n in inv.counts
                 if n // 2 and (allow_avoided or p not in inv.avoid))


@lru_cache(maxsize=64)
def _reach(inv: PlateInventory, allow_avoided: bool) -> tuple[frozenset[Fraction], ...]:
    """reach[i] = per-side sums buildable from plates i.. (biggest-first order); reach[n] = {0}."""
    plates = _plates(inv, allow_avoided)
    out: list[frozenset[Fraction]] = [frozenset({Fraction(0)})]
    for plate, pairs in reversed(plates):
        prev = out[0]
        out.insert(0, frozenset(s + k * plate for s in prev for k in range(pairs + 1)))
    return tuple(out)


def _per_side(weight: float | Fraction, inv: PlateInventory) -> Fraction:
    return (_fr(weight) - _fr(inv.bar)) / 2


def _stack(p: Fraction, inv: PlateInventory, allow_avoided: bool) -> _FStack | None:
    if p < 0 or p not in _reach(inv, allow_avoided)[0]:
        return None
    plates, reach = _plates(inv, allow_avoided), _reach(inv, allow_avoided)
    out: list[tuple[Fraction, int]] = []
    for i, (plate, pairs) in enumerate(plates):
        k = min(pairs, int(p // plate))
        while p - k * plate not in reach[i + 1]:  # biggest count that still leaves a feasible rest
            k -= 1
        if k:
            out.append((plate, k))
        p -= k * plate
    return tuple(out)


def _out(stack: _FStack) -> Stack:
    return tuple((float(p), n) for p, n in stack)


def stack_for(weight: float, inventory: PlateInventory, *, allow_avoided: bool) -> Stack | None:
    """Canonical per-side stack for a total weight in lb, or None if it cannot be loaded.

    Canonical = lexicographically largest count vector from the biggest plate down. Avoided
    plates are excluded unless `allow_avoided`. Weights below the bar are never loadable.
    """
    s = _stack(_per_side(weight, inventory), inventory, allow_avoided)
    return None if s is None else _out(s)


def is_loadable(weight: float, inventory: PlateInventory) -> bool:
    """True if some multiset of the inventory's plate pairs (avoided plates allowed) makes it."""
    p = _per_side(weight, inventory)
    return p >= 0 and p in _reach(inventory, True)[0]


def nearest_loadable(weight: float, inventory: PlateInventory) -> float:
    """Closest loadable total weight in lb (avoided plates allowed); ties go to the lower."""
    p = _per_side(weight, inventory)
    best = min(_reach(inventory, True)[0], key=lambda s: (abs(s - p), s))
    return float(_fr(inventory.bar) + 2 * best)


def format_stack(stack: Stack) -> str:
    """Per-side stack as text, plates repeated and biggest first: "45 + 10 + 10"; empty -> "bar"."""
    parts = [f"{p:g}" for p, n in stack for _ in range(n)]
    return " + ".join(parts) if parts else "bar"


# ---------------------------------------------------------------- the planner

def _diff(a: _FStack, b: _FStack) -> tuple[tuple[Fraction, int], ...]:
    """Signed per-plate counts b - a, biggest plate first, zeros omitted."""
    da, db = dict(a), dict(b)
    return tuple((p, db.get(p, 0) - da.get(p, 0)) for p in sorted(set(da) | set(db), reverse=True)
                 if db.get(p, 0) != da.get(p, 0))


@dataclass(frozen=True)
class _Node:
    weight: Fraction
    stack: _FStack
    avoided: int  # 1 if the stack uses an avoided plate


def _options(s: PlateSet, base: Fraction, inv: PlateInventory, step: Fraction,
             max_adjust: Fraction) -> list[Fraction]:
    """Candidate loaded weights, nominal (base) first."""
    out = [base]
    if s.exact is not None:
        ex, bar = _fr(s.exact), _fr(inv.bar)
        k = -((-(ex - max_adjust)) // step)  # ceil
        while k * step <= ex + max_adjust:
            w = k * step
            if w >= bar and w != base and is_loadable(float(w), inv):
                out.append(w)
            k += 1
    return out


def _nodes(weights: Iterable[Fraction], inv: PlateInventory) -> list[_Node]:
    avoid = {_fr(a) for a in inv.avoid}
    nodes: list[_Node] = []
    for w in weights:
        p = (w - _fr(inv.bar)) / 2
        seen: list[_FStack] = []
        for allow in (False, True):
            st = _stack(p, inv, allow)
            if st is not None and st not in seen:
                seen.append(st)
                nodes.append(_Node(w, st, int(any(pl in avoid for pl, _ in st))))
    return nodes


def plan_plates(sets: Sequence[PlateSet], inventory: PlateInventory, *,
                step: float, max_adjust: float = 5.0) -> PlatePlan:
    """Load an ordered sequence of sets for ONE lift with the fewest plate changes.

    Weights in lb. Fixed sets (`exact` None) keep their weight (replaced by the nearest
    loadable one, ties lower, and flagged "unloadable" if needed). Adjustable sets may move to
    any multiple of `step` within `max_adjust` of `exact` (>= bar, loadable) when that
    strictly lowers total changes; adjusted weights never tie with or fall below the previous
    set. Objective, lexicographic: changes, avoided-plate sets, deviation, plate count. Equal
    optima are broken deterministically. The first set is measured from the empty bar.
    """
    if step <= 0 or max_adjust < 0:
        raise ValueError("step must be positive and max_adjust non-negative")
    if not sets:
        return PlatePlan((), 0, 0, 0.0, 0)
    fstep, fadj = _fr(step), _fr(max_adjust)
    reqs = [_fr(s.weight) for s in sets]
    bases = [reqs[i] if is_loadable(s.weight, inventory)
             else _fr(nearest_loadable(s.weight, inventory)) for i, s in enumerate(sets)]
    layers = [_nodes(_options(s, bases[i], inventory, fstep, fadj), inventory)
              for i, s in enumerate(sets)]

    best: list[list[tuple]] = []  # per node: (cost, back index)
    for i, layer in enumerate(layers):
        row = []
        for n in layer:
            own = (n.avoided, abs(n.weight - reqs[i]), sum(c for _, c in n.stack))
            if i == 0:
                cost = (sum(c for _, c in n.stack), own[0], own[1], own[2])
                row.append((cost, -1))
                continue
            pick = None
            for j, q in enumerate(layers[i - 1]):
                if not (n.weight > q.weight or (n.weight == bases[i] and q.weight == bases[i - 1])):
                    continue
                pc = best[i - 1][j][0]
                if pc is None:  # node unreachable from the start
                    continue
                ch = sum(abs(c) for _, c in _diff(q.stack, n.stack))
                cost = (pc[0] + ch, pc[1] + own[0], pc[2] + own[1], pc[3] + own[2])
                if pick is None or cost < pick[0]:
                    pick = (cost, j)
            row.append(pick if pick is not None else (None, -1))
        best.append(row)

    idx = min((j for j, r in enumerate(best[-1]) if r[0] is not None), key=lambda j: best[-1][j][0])
    path = [idx]
    for i in range(len(layers) - 1, 0, -1):
        path.append(best[i][path[-1]][1])
    path.reverse()

    loads, prev = [], ()
    for i, j in enumerate(path):
        n = layers[i][j]
        delta = _diff(prev, n.stack)
        flags = []
        if sets[i].exact is not None and n.weight != bases[i]:
            flags.append("adjusted")
        if bases[i] != reqs[i]:
            flags.append("unloadable")
        if n.avoided:
            flags.append("avoided_plate")
        loads.append(PlateLoad(float(reqs[i]), float(n.weight), _out(n.stack),
                               tuple((float(p), c) for p, c in delta),
                               sum(abs(c) for _, c in delta), tuple(flags)))
        prev = n.stack
    total_dev = sum(abs(layers[i][j].weight - reqs[i]) for i, j in enumerate(path))
    return PlatePlan(tuple(loads), sum(l.changes for l in loads),
                     sum(1 for l in loads if "avoided_plate" in l.flags), float(total_dev),
                     sum(c for l in loads for _, c in l.per_side))
