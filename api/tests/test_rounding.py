"""Rounding helpers: exact Fractions, round half up, floor at the bar (docs/plan-sprint1.md 4.2 and 7.1)."""
import random
from fractions import Fraction

import pytest

from app.program.rounding import pct_of, round_to_step, to_fraction


@pytest.mark.parametrize("value, step, floor, expected", [
    (156, 5, 0, 155),
    (204, 5, 0, 205),
    (157.5, 5, 0, 160),      # tie goes up
    (62.5, 5, 0, 65),        # banker's rounding would give 60
    (117, 2.5, 0, 117.5),
    (68.25, 2.5, 0, 67.5),
    (78.75, 2.5, 0, 80),     # tie goes up
    (42, 2.5, 45, 45),       # bar floor
    (292.5, 5, 0, 295),      # banker's rounding would give 290
])
def test_round_to_step_table(value, step, floor, expected):
    assert round_to_step(value, step, floor=floor) == expected


def test_round_to_step_returns_float():
    assert isinstance(round_to_step(100, 5), float)


def test_exact_multiples_are_unchanged():
    assert round_to_step(155, 5) == 155
    assert round_to_step(117.5, 2.5) == 117.5


def test_just_below_and_above_a_tie():
    assert round_to_step(Fraction(1249, 100), 5) == 10      # 12.49 -> 10
    assert round_to_step("12.5", 5) == 15
    assert round_to_step(Fraction(1251, 100), 5) == 15


def test_floor_applies_after_rounding():
    assert round_to_step(46, 5, floor=45) == 45
    assert round_to_step(48, 5, floor=45) == 50
    assert round_to_step(0, 5, floor=45) == 45


def test_floating_point_noise_does_not_leak():
    # 0.1 + 0.2 style inputs: 0.3 * 100 / 100 etc. must be exact through str() conversion.
    assert to_fraction(0.1) == Fraction(1, 10)
    assert to_fraction(2.5) == Fraction(5, 2)
    assert pct_of(0.3, 100) == Fraction(3, 10)
    assert round_to_step(157.49999999999997, 5) == 155      # a genuine float below the tie stays below


def test_to_fraction_accepts_all_number_types():
    assert to_fraction(3) == 3
    assert to_fraction("2.5") == Fraction(5, 2)
    assert to_fraction(Fraction(1, 3)) == Fraction(1, 3)


def test_pct_of_is_exact():
    assert pct_of(240, 65) == 156
    assert pct_of(180, 70) == 126
    assert pct_of(105, 40) == 42
    assert pct_of(315, 50) == Fraction(315, 2)
    assert isinstance(pct_of(240, 65), Fraction)


@pytest.mark.parametrize("step", [0, -5])
def test_non_positive_step_rejected(step):
    with pytest.raises(ValueError):
        round_to_step(100, step)


def test_properties_over_random_inputs():
    rng = random.Random(531)
    for _ in range(2000):
        step = rng.choice([1.25, 2.5, 5])
        value = Fraction(rng.randint(0, 100000), 100)
        out = Fraction(str(round_to_step(value, step)))
        assert out % Fraction(str(step)) == 0                       # lands on the grid
        assert abs(out - value) <= Fraction(str(step)) / 2          # nearest
        if abs(out - value) == Fraction(str(step)) / 2:
            assert out > value                                      # ties go up
        assert round_to_step(out, step) == out                      # idempotent
        assert round_to_step(value + Fraction(str(step)), step) == round_to_step(value, step) + step  # shift-invariant
        assert round_to_step(value, step, floor=45) >= 45
