"""Exact rounding helpers (chunk 1): Fraction arithmetic, round-half-up to a step, never below a floor.

round_to_step(), ceil_to_step(), floor_to_step(), pct_of(). See docs/plan-sprint1.md section 4.2.

Units are pounds. Floats are converted through their shortest decimal repr (Fraction(str(x))), so
2.5 is exactly 5/2 and 0.1 is exactly 1/10. Rounding is always half up: ties go to the larger weight.
"""
from fractions import Fraction

Number = int | float | str | Fraction


def to_fraction(x: Number) -> Fraction:
    """Exact Fraction for an int, float, decimal string or Fraction (floats via their str repr)."""
    if isinstance(x, Fraction):
        return x
    if isinstance(x, float):
        return Fraction(str(x))
    return Fraction(x)


def pct_of(tm: Number, pct: Number) -> Fraction:
    """Exact `tm * pct / 100` in pounds (no rounding)."""
    return to_fraction(tm) * to_fraction(pct) / 100


def round_to_step(value: Number, step: Number, *, floor: Number = 0) -> float:  # noqa: A002
    """Round `value` to the nearest multiple of `step` (lb), ties up, then clamp to at least `floor`.

    `floor(value / step + 1/2) * step`, so 157.5 at step 5 is 160 and 62.5 at step 5 is 65.
    Never uses Python's round() (banker's rounding). `step` must be positive.
    """
    s = to_fraction(step)
    if s <= 0:
        raise ValueError(f"step must be positive, got {step!r}")
    rounded = ((to_fraction(value) / s + Fraction(1, 2)) // 1) * s
    return float(max(to_fraction(floor), rounded))



def ceil_to_step(value: Number, step: Number) -> float:
    """Smallest multiple of `step` (lb) that is >= `value`. `step` must be positive."""
    s = _positive_step(step)
    return float(-((-to_fraction(value) / s) // 1) * s)


def floor_to_step(value: Number, step: Number) -> float:
    """Largest multiple of `step` (lb) that is <= `value`. `step` must be positive."""
    s = _positive_step(step)
    return float((to_fraction(value) / s // 1) * s)


def _positive_step(step: Number) -> Fraction:
    s = to_fraction(step)
    if s <= 0:
        raise ValueError(f"step must be positive, got {step!r}")
    return s
