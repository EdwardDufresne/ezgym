"""
TDD tests for prescription.py — Task 1: Program constant tables and calculate_t2a_weight.

Decision checkpoint resolved: Option A (three-total) — "3+" means N sets total,
last set is AMRAP. This matches requirements.md language:
"The `+` on sets means the last drop set has an optional AMRAP."

RED phase: these tests should FAIL before prescription.py exists.
GREEN phase: these tests should PASS after implementation.
"""

import sys
import os

# Add api/ to path so we can import prescription
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'api'))

import prescription as p


class TestCalculateT2aWeight:
    """Tests for the centralized T2a weight calculation function."""

    def test_barbell_banker_rounding_down(self):
        """275*0.70=192.5, round(192.5/5)*5 = round(38.5)*5 = 38*5 = 190.0 (banker's)"""
        assert p.calculate_t2a_weight(275, 0.70, 5.0) == 190.0

    def test_barbell_banker_rounding_up(self):
        """295*0.50=147.5, round(147.5/5)*5 = round(29.5)*5 = 30*5 = 150.0 (banker's)"""
        assert p.calculate_t2a_weight(295, 0.50, 5.0) == 150.0

    def test_db_exact(self):
        """60*0.60=36.0, round(36.0/2.5)*2.5 = round(14.4)*2.5 = 14*2.5 = 35.0"""
        assert p.calculate_t2a_weight(60, 0.60, 2.5) == 35.0

    def test_db_exact_no_rounding(self):
        """75*0.80=60.0, round(60.0/2.5)*2.5 = round(24.0)*2.5 = 60.0"""
        assert p.calculate_t2a_weight(75, 0.80, 2.5) == 60.0

    def test_barbell_round_down(self):
        """295*0.70=206.5, round(206.5/5)*5 = round(41.3)*5 = 41*5 = 205.0"""
        assert p.calculate_t2a_weight(295, 0.70, 5.0) == 205.0

    def test_no_sqlite_import(self):
        """prescription.py must be DB-free (RESEARCH.md Anti-Patterns)."""
        import inspect
        src = inspect.getsource(p)
        assert 'import sqlite3' not in src
        assert 'import db' not in src


class TestT1Table:
    """Tests for T1_TABLE — all 12 weeks of T1 prescription data."""

    def test_all_12_weeks_present(self):
        """T1_TABLE must have entries for weeks 1-12."""
        for week in range(1, 13):
            assert week in p.T1_TABLE, f"Week {week} missing from T1_TABLE"

    def test_week1_values(self):
        """Week 1: 10RM, TM basis, 70%, 6 reps/set, 3 sets total (Option A three-total)."""
        w = p.T1_TABLE[1]
        assert w['find_rm'] == 10
        assert w['drop_set_basis'] == 'tm'
        assert w['drop_set_pct'] == 0.70
        assert w['reps_per_set'] == 6
        assert w['sets'] == 3
        assert w['last_set_amrap'] is True

    def test_week2_values(self):
        """Week 2: 8RM, TM basis, 75%, 5 reps/set, 3 sets total."""
        w = p.T1_TABLE[2]
        assert w['find_rm'] == 8
        assert w['drop_set_basis'] == 'tm'
        assert w['drop_set_pct'] == 0.75
        assert w['reps_per_set'] == 5
        assert w['sets'] == 3
        assert w['last_set_amrap'] is True

    def test_week3_values(self):
        """Week 3: 6RM, TM basis, 80%, 4 reps/set, 3 sets total."""
        w = p.T1_TABLE[3]
        assert w['find_rm'] == 6
        assert w['drop_set_basis'] == 'tm'
        assert w['drop_set_pct'] == 0.80
        assert w['reps_per_set'] == 4
        assert w['sets'] == 3
        assert w['last_set_amrap'] is True

    def test_week4_values(self):
        """Week 4: 4RM, TM basis, 82.5%, 3 reps/set, 3 sets total."""
        w = p.T1_TABLE[4]
        assert w['find_rm'] == 4
        assert w['drop_set_basis'] == 'tm'
        assert w['drop_set_pct'] == 0.825
        assert w['reps_per_set'] == 3
        assert w['sets'] == 3
        assert w['last_set_amrap'] is True

    def test_week5_values(self):
        """Week 5: 2RM, TM basis, 85%, 2 reps/set, 4 sets total (4+)."""
        w = p.T1_TABLE[5]
        assert w['find_rm'] == 2
        assert w['drop_set_basis'] == 'tm'
        assert w['drop_set_pct'] == 0.85
        assert w['reps_per_set'] == 2
        assert w['sets'] == 4
        assert w['last_set_amrap'] is True

    def test_week6_no_drops(self):
        """Week 6: 1RM, no drop sets."""
        w = p.T1_TABLE[6]
        assert w['find_rm'] == 1
        assert w['drop_set_pct'] is None
        assert w['drop_set_basis'] is None

    def test_week7_values(self):
        """Week 7: 6RM, RM basis, 85%, 3 reps/set, 5 sets total (5+)."""
        w = p.T1_TABLE[7]
        assert w['find_rm'] == 6
        assert w['drop_set_basis'] == 'rm'
        assert w['drop_set_pct'] == 0.85
        assert w['reps_per_set'] == 3
        assert w['sets'] == 5
        assert w['last_set_amrap'] is True

    def test_week8_values(self):
        """Week 8: 4RM, RM basis, 85%, 2 reps/set, 5 sets total."""
        w = p.T1_TABLE[8]
        assert w['find_rm'] == 4
        assert w['drop_set_basis'] == 'rm'
        assert w['drop_set_pct'] == 0.85
        assert w['reps_per_set'] == 2
        assert w['sets'] == 5

    def test_week9_values(self):
        """Week 9: 2RM, RM basis, 85%, 1 rep/set, 5 sets total."""
        w = p.T1_TABLE[9]
        assert w['find_rm'] == 2
        assert w['drop_set_basis'] == 'rm'
        assert w['drop_set_pct'] == 0.85
        assert w['reps_per_set'] == 1
        assert w['sets'] == 5

    def test_week10_values(self):
        """Week 10: 5RM, RM basis, 90%, 2 reps/set, 3 sets total."""
        w = p.T1_TABLE[10]
        assert w['find_rm'] == 5
        assert w['drop_set_basis'] == 'rm'
        assert w['drop_set_pct'] == 0.90
        assert w['reps_per_set'] == 2
        assert w['sets'] == 3

    def test_week11_values(self):
        """Week 11: 3RM, RM basis, 90%, 1 rep/set, 3 sets total."""
        w = p.T1_TABLE[11]
        assert w['find_rm'] == 3
        assert w['drop_set_basis'] == 'rm'
        assert w['drop_set_pct'] == 0.90
        assert w['reps_per_set'] == 1
        assert w['sets'] == 3

    def test_week12_no_drops(self):
        """Week 12: 1RM, no drop sets."""
        w = p.T1_TABLE[12]
        assert w['find_rm'] == 1
        assert w['drop_set_pct'] is None
        assert w['drop_set_basis'] is None

    def test_block1_basis_is_tm(self):
        """Weeks 1-5 all use TM basis."""
        for week in range(1, 6):
            assert p.T1_TABLE[week]['drop_set_basis'] == 'tm', f"Week {week} should be tm"

    def test_block2_basis_is_rm(self):
        """Weeks 7-11 all use RM basis."""
        for week in range(7, 12):
            assert p.T1_TABLE[week]['drop_set_basis'] == 'rm', f"Week {week} should be rm"


class TestT2aTable:
    """Tests for T2A_TABLE — all 12 weeks of T2a prescription data."""

    def test_all_12_weeks_present(self):
        """T2A_TABLE must have entries for weeks 1-12."""
        for week in range(1, 13):
            assert week in p.T2A_TABLE, f"Week {week} missing from T2A_TABLE"

    def test_week1_values(self):
        """Week 1: 10 reps, 50%, 4 sets."""
        w = p.T2A_TABLE[1]
        assert w['reps'] == 10
        assert w['pct'] == 0.50
        assert w['sets'] == 4

    def test_week2_values(self):
        """Week 2: 8 reps, 60%, 4 sets."""
        w = p.T2A_TABLE[2]
        assert w['reps'] == 8
        assert w['pct'] == 0.60
        assert w['sets'] == 4

    def test_week3_values(self):
        """Week 3: 6 reps, 70%, 4 sets."""
        w = p.T2A_TABLE[3]
        assert w['reps'] == 6
        assert w['pct'] == 0.70
        assert w['sets'] == 4

    def test_week4_values(self):
        """Week 4: 4 reps, 75%, 5 sets."""
        w = p.T2A_TABLE[4]
        assert w['reps'] == 4
        assert w['pct'] == 0.75
        assert w['sets'] == 5

    def test_week5_values(self):
        """Week 5: 2 reps, 80%, 7 sets."""
        w = p.T2A_TABLE[5]
        assert w['reps'] == 2
        assert w['pct'] == 0.80
        assert w['sets'] == 7

    def test_week6_is_rest(self):
        """Week 6: rest week (pct None)."""
        w = p.T2A_TABLE[6]
        assert w.get('pct') is None

    def test_week7_mirrors_week1(self):
        """Week 7 mirrors week 1 (Block 2 repeats Block 1 percentages)."""
        w = p.T2A_TABLE[7]
        assert w['reps'] == 10
        assert w['pct'] == 0.50
        assert w['sets'] == 4

    def test_week12_is_rest(self):
        """Week 12: rest week (pct None)."""
        w = p.T2A_TABLE[12]
        assert w.get('pct') is None


class TestT3Table:
    """Tests for T3_TABLE — all 12 weeks of T3 prescription data."""

    def test_all_12_weeks_present(self):
        """T3_TABLE must have entries for weeks 1-12."""
        for week in range(1, 13):
            assert week in p.T3_TABLE, f"Week {week} missing from T3_TABLE"

    def test_week1_values(self):
        """Week 1: 20 rep target, 3 MRS."""
        w = p.T3_TABLE[1]
        assert w['rep_target'] == 20
        assert w['mrs_count'] == 3

    def test_week2_values(self):
        """Week 2: 18 rep target, 3 MRS."""
        w = p.T3_TABLE[2]
        assert w['rep_target'] == 18
        assert w['mrs_count'] == 3

    def test_week6_values(self):
        """Week 6: 10 rep target, 3 MRS (T3 is NOT rest in week 6)."""
        w = p.T3_TABLE[6]
        assert w['rep_target'] == 10
        assert w['mrs_count'] == 3

    def test_week7_is_rest(self):
        """Week 7: T3 rest week."""
        w = p.T3_TABLE[7]
        assert w.get('rep_target') is None

    def test_week8_values(self):
        """Week 8: 18 rep target, 3 MRS."""
        w = p.T3_TABLE[8]
        assert w['rep_target'] == 18
        assert w['mrs_count'] == 3

    def test_week12_is_rest(self):
        """Week 12: T3 rest week."""
        w = p.T3_TABLE[12]
        assert w.get('rep_target') is None


class TestDayExercises:
    """Tests for DAY_EXERCISES — day-to-exercise mapping."""

    def test_all_4_days_present(self):
        """DAY_EXERCISES must have entries for days 1-4."""
        for day in range(1, 5):
            assert day in p.DAY_EXERCISES, f"Day {day} missing from DAY_EXERCISES"

    def test_day1_squat(self):
        """Day 1: squat, rdl T2a, nordic T3a (prescribed=False), sissy squat T3b."""
        d = p.DAY_EXERCISES[1]
        assert d['lift'] == 'squat'
        assert d['t2a_exercise'] == 'rdl'
        assert d['t2a_unit'] == 'total'
        assert d['t3a'] == 'nordic'
        assert d['t3b'] == 'sissy_squat'

    def test_day1_nordic_not_prescribed(self):
        """Day 1 T3a (Nordic) must carry prescribed: False (PROG-07)."""
        d = p.DAY_EXERCISES[1]
        assert d.get('t3a_prescribed') is False

    def test_day2_bench(self):
        """Day 2: bench, db_bench T2a, tricep_pushdown T3a, db_curl T3b."""
        d = p.DAY_EXERCISES[2]
        assert d['lift'] == 'bench'
        assert d['t2a_exercise'] == 'db_bench'
        assert d['t2a_unit'] == 'per_hand'
        assert d['t3a'] == 'tricep_pushdown'
        assert d['t3b'] == 'db_curl'

    def test_day3_deadlift(self):
        """Day 3: deadlift, bss T2a, lat_raise T3a, db_curl T3b."""
        d = p.DAY_EXERCISES[3]
        assert d['lift'] == 'deadlift'
        assert d['t2a_exercise'] == 'bss'
        assert d['t2a_unit'] == 'per_hand'
        assert d['t3a'] == 'lat_raise'
        assert d['t3b'] == 'db_curl'

    def test_day4_ohp(self):
        """Day 4: ohp, db_ohp T2a, face_pull T3a, sissy_squat T3b."""
        d = p.DAY_EXERCISES[4]
        assert d['lift'] == 'ohp'
        assert d['t2a_exercise'] == 'db_ohp'
        assert d['t2a_unit'] == 'per_hand'
        assert d['t3a'] == 'face_pull'
        assert d['t3b'] == 'sissy_squat'


class TestT2aRounding:
    """Tests for T2A_ROUNDING — exercise-to-precision mapping."""

    def test_rdl_is_barbell_precision(self):
        """RDL is barbell, rounds to 5.0 lbs."""
        assert p.T2A_ROUNDING['rdl'] == 5.0

    def test_db_exercises_are_per_hand_precision(self):
        """DB movements round to 2.5 lbs (per hand)."""
        for exercise in ('bss', 'db_bench', 'db_ohp'):
            assert p.T2A_ROUNDING[exercise] == 2.5, f"{exercise} should be 2.5"


if __name__ == '__main__':
    # Simple test runner without pytest (since we may not have it installed)
    import traceback
    failures = []
    total = 0

    test_classes = [
        TestCalculateT2aWeight,
        TestT1Table,
        TestT2aTable,
        TestT3Table,
        TestDayExercises,
        TestT2aRounding,
    ]

    for cls in test_classes:
        instance = cls()
        for name in dir(instance):
            if name.startswith('test_'):
                total += 1
                try:
                    getattr(instance, name)()
                except Exception as e:
                    failures.append(f"{cls.__name__}.{name}: {e}")
                    traceback.print_exc()

    print(f"\n{'='*60}")
    if failures:
        print(f"FAILED: {len(failures)}/{total} tests")
        for f in failures:
            print(f"  FAIL: {f}")
        sys.exit(1)
    else:
        print(f"PASSED: {total}/{total} tests")
        sys.exit(0)
