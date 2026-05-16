"""
TDD tests for prescription.py — Task 2: Assembly functions.

Tests get_t1_prescription, get_t2a_prescription, get_t3_prescription, build_prescription.

RED phase: assembly functions exist but we test specific behaviors defined in the plan.
"""

import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'api'))

import prescription as p


# ---------------------------------------------------------------------------
# Sample block dict used as input to build_prescription
# ---------------------------------------------------------------------------
SAMPLE_BLOCK = {
    "tm_squat":    315,
    "tm_bench":    225,
    "tm_deadlift": 405,
    "tm_ohp":      155,
    "t2a_tm_rdl":      295.0,
    "t2a_tm_bss":       75.0,
    "t2a_tm_db_bench":  60.0,
    "t2a_tm_db_ohp":    45.0,
}


class TestGetT1Prescription:
    """Tests for get_t1_prescription()."""

    def test_week1_returns_correct_values(self):
        """Week 1: find_rm=10, basis=tm, pct=0.70, reps=6, sets=3, last_set_amrap=True."""
        t1 = p.get_t1_prescription(1)
        assert t1['find_rm'] == 10
        assert t1['drop_set_basis'] == 'tm'
        assert t1['drop_set_pct'] == 0.70
        assert t1['reps_per_set'] == 6
        assert t1['sets'] == 3
        assert t1['last_set_amrap'] is True

    def test_week6_no_drops(self):
        """Week 6 (1RM test): drop set fields are None."""
        t1 = p.get_t1_prescription(6)
        assert t1['find_rm'] == 1
        assert t1['drop_set_pct'] is None
        assert t1['drop_set_basis'] is None

    def test_week7_rm_basis(self):
        """Week 7 (Block 2 start): basis switches to 'rm'."""
        t1 = p.get_t1_prescription(7)
        assert t1['find_rm'] == 6
        assert t1['drop_set_basis'] == 'rm'
        assert t1['drop_set_pct'] == 0.85
        assert t1['reps_per_set'] == 3
        assert t1['sets'] == 5

    def test_returns_independent_copy(self):
        """Returned dict should be independent (mutating it doesn't affect table)."""
        t1 = p.get_t1_prescription(1)
        t1['find_rm'] = 999
        t1_again = p.get_t1_prescription(1)
        assert t1_again['find_rm'] == 10


class TestGetT2aPrescription:
    """Tests for get_t2a_prescription()."""

    def test_week3_rdl_returns_weight(self):
        """Week 3, rdl, TM=295: 295*0.70=206.5 → rounds to 205.0."""
        result = p.get_t2a_prescription(3, 295, 'rdl')
        assert result['weight'] == 205.0
        assert result['reps'] == 6
        assert result['sets'] == 4
        assert result['pct'] == 0.70
        assert result['tm_used'] == 295

    def test_week6_returns_rest_marker(self):
        """Week 6 (T2a rest): returns {"rest": True}."""
        result = p.get_t2a_prescription(6, 295, 'rdl')
        assert result.get('rest') is True

    def test_week12_returns_rest_marker(self):
        """Week 12 (T2a rest): returns {"rest": True}."""
        result = p.get_t2a_prescription(12, 295, 'rdl')
        assert result.get('rest') is True

    def test_week5_db_bench(self):
        """Week 5, db_bench, TM=60: 60*0.80=48.0 → rounds to 47.5 (2.5 precision)."""
        # 48.0/2.5 = 19.2 → round(19.2) = 19 → 19*2.5 = 47.5
        result = p.get_t2a_prescription(5, 60, 'db_bench')
        assert result['weight'] == 47.5
        assert result['reps'] == 2
        assert result['sets'] == 7

    def test_week1_bss(self):
        """Week 1, bss, TM=75: 75*0.50=37.5 → rounds to 37.5 (2.5 precision)."""
        # 37.5/2.5 = 15.0 → round(15.0) = 15 (odd, stays) → 15*2.5 = 37.5
        result = p.get_t2a_prescription(1, 75, 'bss')
        assert result['weight'] == 37.5

    def test_returns_pct_and_tm_used(self):
        """Response includes pct and tm_used for historical logging accuracy."""
        result = p.get_t2a_prescription(3, 295, 'rdl')
        assert 'pct' in result
        assert 'tm_used' in result

    def test_week7_mirrors_week1(self):
        """Block 2 week 7 uses same percentage as Block 1 week 1 (0.50)."""
        result = p.get_t2a_prescription(7, 295, 'rdl')
        assert result['pct'] == 0.50
        assert result['reps'] == 10
        assert result['sets'] == 4


class TestGetT3Prescription:
    """Tests for get_t3_prescription()."""

    def test_day1_week1_nordic_is_unprescribed(self):
        """Day 1, Week 1, t3a (nordic): prescribed=False (PROG-07)."""
        result = p.get_t3_prescription(1, 1)
        t3a = result['t3a']
        assert t3a['exercise'] == 'nordic'
        assert t3a.get('prescribed') is False
        assert 'rep_target' not in t3a

    def test_day1_week1_t3b_has_rep_target(self):
        """Day 1, Week 1, t3b (sissy_squat): has rep_target=20."""
        result = p.get_t3_prescription(1, 1)
        t3b = result['t3b']
        assert t3b['exercise'] == 'sissy_squat'
        assert t3b['rep_target'] == 20

    def test_day2_week1_t3a_prescribed(self):
        """Day 2, Week 1, t3a (tricep_pushdown): prescribed normally."""
        result = p.get_t3_prescription(1, 2)
        t3a = result['t3a']
        assert t3a['exercise'] == 'tricep_pushdown'
        assert t3a['rep_target'] == 20

    def test_week7_is_rest(self):
        """Week 7: T3 rest week — rest marker for both t3a and t3b."""
        result = p.get_t3_prescription(7, 2)
        assert result['t3a'].get('rest') is True
        assert result['t3b'].get('rest') is True

    def test_week12_is_rest(self):
        """Week 12: T3 rest week."""
        result = p.get_t3_prescription(12, 1)
        assert result['t3a'].get('rest') is True

    def test_week6_t3_is_active(self):
        """Week 6: T3 is NOT a rest week (only T2a rests; T3 continues)."""
        result = p.get_t3_prescription(6, 3)
        assert result['t3a'].get('rest') is None or result['t3a'].get('rest') is not True
        assert result['t3a']['rep_target'] == 10

    def test_all_days_week2(self):
        """All 4 days return t3a + t3b keys."""
        for day in range(1, 5):
            result = p.get_t3_prescription(2, day)
            assert 't3a' in result
            assert 't3b' in result


class TestBuildPrescription:
    """Tests for build_prescription() — the top-level assembler."""

    def test_returns_t1_t2a_t3a_t3b_keys(self):
        """build_prescription must return dict with t1, t2a, t3a, t3b."""
        result = p.build_prescription(2, 2, SAMPLE_BLOCK)
        assert 't1' in result
        assert 't2a' in result
        assert 't3a' in result
        assert 't3b' in result

    def test_t1_lift_is_bench_for_day2(self):
        """Day 2 is bench day."""
        result = p.build_prescription(2, 2, SAMPLE_BLOCK)
        assert result['t1']['lift'] == 'bench'

    def test_block1_t1_basis_is_tm(self):
        """Block 1 weeks (1-5): T1 drop_set_basis is 'tm'."""
        for week in range(1, 6):
            result = p.build_prescription(week, 1, SAMPLE_BLOCK)
            assert result['t1']['drop_set_basis'] == 'tm', f"Week {week} should be tm"

    def test_block2_t1_basis_is_rm(self):
        """Block 2 week 8, day 2: T1 drop_set_basis is 'rm' (PROG-09)."""
        result = p.build_prescription(8, 2, SAMPLE_BLOCK)
        assert result['t1']['drop_set_basis'] == 'rm'

    def test_warmup_sets_present(self):
        """build_prescription includes T1 warmup sets (40%/55%/70% of TM)."""
        result = p.build_prescription(1, 1, SAMPLE_BLOCK)
        warmup = result['t1']['warmup']
        assert len(warmup) == 3
        assert warmup[0]['reps'] == 5
        assert warmup[1]['reps'] == 3
        assert warmup[2]['reps'] == 1

    def test_warmup_weights_correct_for_squat_day(self):
        """Day 1 (squat), TM=315: warmup at 40%=125, 55%=175 (rounded), 70%=220."""
        # 40%: 315*0.40=126.0 → round(126/5)*5 = round(25.2)*5 = 25*5 = 125
        # 55%: 315*0.55=173.25 → round(173.25/5)*5 = round(34.65)*5 = 35*5 = 175
        # 70%: 315*0.70=220.5 → round(220.5/5)*5 = round(44.1)*5 = 44*5 = 220
        result = p.build_prescription(1, 1, SAMPLE_BLOCK)
        warmup = result['t1']['warmup']
        assert warmup[0]['weight'] == 125.0
        assert warmup[1]['weight'] == 175.0
        assert warmup[2]['weight'] == 220.0

    def test_t2a_uses_correct_exercise_and_tm(self):
        """Day 1 uses rdl with t2a_tm_rdl=295; day 2 uses db_bench with t2a_tm_db_bench=60."""
        result1 = p.build_prescription(3, 1, SAMPLE_BLOCK)
        assert result1['t2a']['exercise'] == 'rdl'

        result2 = p.build_prescription(3, 2, SAMPLE_BLOCK)
        assert result2['t2a']['exercise'] == 'db_bench'

    def test_week6_t2a_is_rest(self):
        """Week 6: T2a is a rest week — t2a returns rest marker."""
        result = p.build_prescription(6, 1, SAMPLE_BLOCK)
        assert result['t2a'].get('rest') is True

    def test_day1_t3a_is_nordic_unprescribed(self):
        """Day 1: t3a is nordic with prescribed=False."""
        result = p.build_prescription(1, 1, SAMPLE_BLOCK)
        assert result['t3a']['exercise'] == 'nordic'
        assert result['t3a'].get('prescribed') is False

    def test_week7_t3_is_rest(self):
        """Week 7: T3 rest week — both t3a and t3b have rest marker."""
        result = p.build_prescription(7, 2, SAMPLE_BLOCK)
        assert result['t3a'].get('rest') is True
        assert result['t3b'].get('rest') is True

    def test_db_free(self):
        """build_prescription source must contain no DB imports."""
        import inspect
        src = inspect.getsource(p)
        assert 'import sqlite3' not in src
        assert 'import db' not in src

    def test_all_weeks_all_days(self):
        """build_prescription works for all 12 weeks and all 4 days without error."""
        for week in range(1, 13):
            for day in range(1, 5):
                result = p.build_prescription(week, day, SAMPLE_BLOCK)
                assert 't1' in result
                assert 't2a' in result
                assert 't3a' in result
                assert 't3b' in result


if __name__ == '__main__':
    import traceback
    failures = []
    total = 0

    test_classes = [
        TestGetT1Prescription,
        TestGetT2aPrescription,
        TestGetT3Prescription,
        TestBuildPrescription,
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
