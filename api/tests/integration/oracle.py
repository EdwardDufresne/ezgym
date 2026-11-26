"""Independent oracle for the integration tests: spec-v2 numbers re-typed here, NOT read from the TOML or app code.

Everything is Decimal arithmetic. Nothing in this module imports from `app`.
"""
from datetime import date, timedelta
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from itertools import product

BAR = Decimal(45)
PLATE_COUNTS = {45: 6, 35: 2, 25: 4, 15: 2, 10: 4, 5: 4, 2.5: 4, 1.25: 2}  # Edward owns 2 x 15 lb (2026-11-26); plates TOTAL, loading uses pairs
OLD_PLATE_COUNTS = {45: 6, 35: 2, 25: 4, 10: 4, 5: 4, 2.5: 4, 1.25: 2}  # pre-15s inventory, kept for planner-behaviour fixtures
START_TMS = {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
STEP = {"squat": Decimal(5), "bench": Decimal("2.5"), "deadlift": Decimal(5), "press": Decimal("2.5")}
BUMP = {"squat": 10.0, "bench": 5.0, "deadlift": 10.0, "press": 5.0}
SESSIONS = {"A": ("squat", "bench"), "B": ("deadlift", "press")}
BAR_LIFTS = ("squat", "deadlift")                                       # empty-bar x5 first
WARMUPS = ((40, 5), (50, 5), (60, 3))
MAX_ADJUST = 5

# (pct, reps, reps_max, amrap) per wave
LEADER = [[(65, 5, None, False), (75, 5, None, False), (85, 5, None, False)],
          [(70, 5, None, False), (80, 5, None, False), (90, 5, None, False)],
          [(75, 5, None, False), (85, 5, None, False), (95, 5, None, False)]]
ANCHOR = [[(65, 5, None, False), (75, 5, None, False), (85, 5, None, True)],
          [(70, 3, None, False), (80, 3, None, False), (90, 3, None, True)],
          [(75, 5, None, False), (85, 3, None, False), (95, 1, None, True)]]
DELOAD = [[(70, 5, None, False), (80, 3, 5, False), (90, 1, None, False), (100, 1, None, False)]]
TM_TEST = [[(70, 5, None, False), (80, 5, None, False), (90, 5, None, False), (100, 3, 5, False)]]
SCHEMES = {"leader": LEADER, "anchor": ANCHOR, "deload": DELOAD, "tm_test": TM_TEST}
SUPPLEMENTAL = {"leader": (5, 5), "anchor": (3, 5), "deload": None, "tm_test": None}     # (sets, reps) at first work weight
BLOCKS = [("leader_1", "leader"), ("leader_2", "leader"), ("deload", "deload"), ("anchor", "anchor"),
          ("tm_test", "tm_test")]
WAVES_PER_MACRO = sum(len(SCHEMES[s]) for _, s in BLOCKS)               # 11
SESSIONS_PER_MACRO = 2 * WAVES_PER_MACRO                                # 22


def lifo_moves(old: list, new: list) -> int:
    """Plate moves per side between two stacks listed heaviest (innermost) first: take off everything outside
    the first difference, then put the new outer plates on (spec-v2 "Plates")."""
    k = 0
    while k < min(len(old), len(new)) and old[k] == new[k]:
        k += 1
    return len(old) - k + len(new) - k


def dec(x) -> Decimal:
    return Decimal(str(x))


def round_half_up(value: Decimal, step: Decimal) -> Decimal:
    return ((value / step) + Decimal("0.5")).to_integral_value(ROUND_FLOOR) * step


def work_weight(tm, pct, lift) -> float:
    """tm * pct / 100 rounded half up to the lift's step, never below the empty bar."""
    return float(max(BAR, round_half_up(dec(tm) * pct / 100, STEP[lift])))


def position(seq: int) -> dict:
    macro, mw = divmod(seq // 2, WAVES_PER_MACRO)
    for key, scheme in BLOCKS:
        n = len(SCHEMES[scheme])
        if mw < n:
            return {"session": "AB"[seq % 2], "macro": macro, "block": key, "scheme": scheme, "wave": mw,
                    "waves": n, "calibration": seq < 2, "block_end": seq % 2 == 1 and mw == n - 1}
        mw -= n
    raise AssertionError


def expected_sets(lift: str, tm: float, pos: dict) -> list[dict]:
    """Ordered sets of one lift: bar, warm-ups, work/amrap, supplemental. Weights are the nominal (rounded) ones."""
    out = []
    if lift in BAR_LIFTS:
        out.append(dict(slot=f"{lift}:bar:1", kind="bar", pct=None, reps=5, reps_max=None, weight=float(BAR),
                        exact=float(BAR), amrap=False, calibration=False, main=False))
    for i, (pct, reps) in enumerate(WARMUPS, start=1):
        out.append(dict(slot=f"{lift}:warmup:{i}", kind="warmup", pct=pct, reps=reps, reps_max=None,
                        weight=work_weight(tm, pct, lift), exact=float(dec(tm) * pct / 100), amrap=False,
                        calibration=False, main=False))
    specs = SCHEMES[pos["scheme"]][pos["wave"]]
    counts = {"work": 0, "amrap": 0}
    for pct, reps, reps_max, amrap in specs:
        kind = "amrap" if amrap else "work"
        counts[kind] += 1
        out.append(dict(slot=f"{lift}:{kind}:{counts[kind]}", kind=kind, pct=pct, reps=reps, reps_max=reps_max,
                        weight=work_weight(tm, pct, lift), exact=float(dec(tm) * pct / 100), amrap=amrap,
                        calibration=False, main=True))
    if SUPPLEMENTAL[pos["scheme"]]:
        n, reps = SUPPLEMENTAL[pos["scheme"]]
        pct = specs[0][0]
        for i in range(1, n + 1):
            out.append(dict(slot=f"{lift}:supplemental:{i}", kind="supplemental", pct=pct, reps=reps, reps_max=None,
                            weight=work_weight(tm, pct, lift), exact=float(dec(tm) * pct / 100), amrap=False,
                            calibration=False, main=False))
    if pos["calibration"]:
        last = max(i for i, s in enumerate(out) if s["main"])
        out[last]["calibration"] = True
    return out


def main_slots(lift: str, pos: dict) -> list[str]:
    return [s["slot"] for s in expected_sets(lift, 100.0, pos) if s["main"]]


def top_slot(lift: str, pos: dict) -> str:
    return main_slots(lift, pos)[-1]


# ---- loadability: which total weights can the plate inventory build (pairs only)?
def _side_sums() -> set[Decimal]:
    ranges = [[dec(p) * k for k in range(n // 2 + 1)] for p, n in PLATE_COUNTS.items()]
    sums = {Decimal(0)}
    for r in ranges:
        sums = {s + x for s in sums for x in r}
    return sums


LOADABLE = {float(BAR + 2 * s) for s in _side_sums()}
PAIRS = {dec(p): n // 2 for p, n in PLATE_COUNTS.items()}


# ---- calibration / progression math
def epley(weight, reps) -> Decimal:
    return dec(weight) * (1 + Decimal(reps) / 30)


def calibration_tm(lift: str, tm: float, weight: float, reps: int) -> float:
    """Spec: 85% of the RIR-adjusted Epley e1RM (reps + 2), rounded per lift, clamped to [-10% rounded to
    nearest, +10% rounded down] of the TM; < 5 actual reps is TM -10%."""
    step, tmd = STEP[lift], dec(tm)
    if reps < 5:
        return float(round_half_up(tmd * Decimal("0.9"), step))
    rounded = round_half_up(epley(weight, reps + 2) * Decimal("0.85"), step)
    lo = round_half_up(tmd * Decimal("0.9"), step)
    hi = (tmd * Decimal("1.1") / step).to_integral_value(ROUND_FLOOR) * step
    return float(min(max(rounded, lo), hi))


def minus_ten(lift: str, tm: float) -> float:
    return float(round_half_up(dec(tm) * Decimal("0.9"), STEP[lift]))


def day(n: int) -> str:
    """performed_at for day offset n from 2026-11-26 (UTC, 18:00)."""
    return f"{date(2026, 11, 26) + timedelta(days=n)}T18:00:00Z"


# ---- plate moves: the independent optimum (spec-v2 "Plates": fewest LIFO moves over every loadable multiset)
def side_stacks(weight: float) -> list[tuple]:
    """Every per-side stack (heaviest plate first, one entry per plate) that builds `weight` from the inventory's pairs."""
    target = (dec(weight) - BAR) / 2
    plates = sorted(PAIRS, reverse=True)
    out: list[tuple] = []

    def rec(i: int, rem: Decimal, acc: tuple) -> None:
        if rem == 0:
            out.append(acc)
            return
        if i == len(plates) or rem < 0:
            return
        for k in range(min(PAIRS[plates[i]], int(rem // plates[i])), -1, -1):
            rec(i + 1, rem - k * plates[i], acc + (plates[i],) * k)

    rec(0, target, ())
    return out


def min_plate_moves(sets: list[dict], lift: str) -> int:
    """Fewest total plate moves for one lift's ordered sets. Fixed sets keep their weight; a warm-up may move to any
    step-multiple within MAX_ADJUST lb of its exact value (never below the bar, only if loadable), and then it must
    sit strictly above the previous set. The lift starts on the empty bar (first set costs its plate count) and ends
    stripped (the last stack's plate count is added), so the total is loads + transitions + strip == 2 x plates added."""
    layers = []
    for s in sets:
        weights = [s["weight"]]
        if s["kind"] == "warmup":
            step, ex = STEP[lift], dec(s["exact"])
            k = ((ex - MAX_ADJUST) / step).to_integral_value(ROUND_CEILING)
            while k * step <= ex + MAX_ADJUST:
                w = float(k * step)
                if w >= BAR and w != s["weight"] and w in LOADABLE:
                    weights.append(w)
                k += 1
        layers.append([(w, st) for w in weights for st in side_stacks(w)])
    best = {(w, st): len(st) for w, st in layers[0]}
    for i in range(1, len(layers)):
        nxt = {}
        for w, st in layers[i]:
            costs = [c + lifo_moves(list(pst), list(st)) for (pw, pst), c in best.items()
                     if w > pw or (w == sets[i]["weight"] and pw == sets[i - 1]["weight"])]
            if costs:
                nxt[(w, st)] = min(costs)
        best = nxt
    return min(c + len(st) for (w, st), c in best.items())


def label_for(s: dict) -> dict | None:
    """The compact on-screen label (spec-v2 "Calibration"): AMRAP @ 2 RIR on "+" sets and the calibration rep-out,
    a rep range on other ranged main sets."""
    if s["amrap"] or s["calibration"]:
        return {"kind": "amrap", "text": "AMRAP @ 2 RIR", "long_text": "As many reps as possible, stop with 2 reps in reserve"}
    if s["main"] and s["reps_max"] is not None:
        return {"kind": "range", "text": f"{s['reps']}-{s['reps_max']} reps", "long_text": f"Aim for {s['reps']} to {s['reps_max']} reps"}
    return None
