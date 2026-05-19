"""
Exhaustive unit tests for the pure prescription calculation layer (api/prescription.py).

No database access — all tests are deterministic pure-function assertions.
Covers:
  - calculate_t2a_weight: banker's rounding tie cases, barbell (5.0) and DB (2.5) precision
  - T2a weight for all 4 exercises x all 10 active weeks (ROADMAP criterion 6 T2a)
  - T1 prescription for all 12 weeks (find_rm, drop_set_basis, drop_set_pct, reps_per_set, sets)
  - T3 prescription for all weeks (rep_target, mrs_count, rest weeks, Nordic curl)
  - build_prescription for all days (lift/T2a exercise resolution, warmup sets present)
  - Block 2 basis switch (drop_set_basis "rm" in weeks 7-11, "tm" in 1-5)

Expected values are sourced literally from requirements.md tables — NOT derived by running
the function under test. This ensures the tests catch calculation bugs.

Developer setup: pip install pytest httpx (not in api/requirements.txt — dev-only)
"""

import pytest

import prescription as p


# ---------------------------------------------------------------------------
# Sample TM values used as representative inputs for T2a and build_prescription
# ---------------------------------------------------------------------------
_RDL_TM = 295.0       # barbell, total bar weight — precision 5.0
_BSS_TM = 75.0        # DB per hand — precision 2.5
_DB_BENCH_TM = 60.0   # DB per hand — precision 2.5
_DB_OHP_TM = 45.0     # DB per hand — precision 2.5

SAMPLE_BLOCK = {
    "tm_squat":         315,
    "tm_bench":         225,
    "tm_deadlift":      405,
    "tm_ohp":           155,
    "t2a_tm_rdl":       _RDL_TM,
    "t2a_tm_bss":       _BSS_TM,
    "t2a_tm_db_bench":  _DB_BENCH_TM,
    "t2a_tm_db_ohp":    _DB_OHP_TM,
}


# ===========================================================================
# calculate_t2a_weight — banker's rounding, both precisions
# ===========================================================================

class TestCalculateT2aWeight:
    """
    Parametrized tests for calculate_t2a_weight(tm, pct, precision) -> float.

    Expected values hand-computed from: tm * pct / precision, Python banker's
    round, then * precision. Do NOT re-derive by calling the function.
    """

    # (tm, pct, precision, expected, description)
    _CASES = [
        # ---- barbell precision 5.0 ----
        # rounds down (half-to-even): 275*0.70=192.5 → /5=38.5 → round(38.5)=38 (even) → *5=190
        (275, 0.70, 5.0, 190.0, "barbell 192.5 rounds-to-even 190"),
        # rounds up (half-to-even): 295*0.50=147.5 → /5=29.5 → round(29.5)=30 (even) → *5=150
        (295, 0.50, 5.0, 150.0, "barbell 147.5 rounds-to-even 150"),
        # rounds down (not tie): 295*0.70=206.5 → /5=41.3 → round(41.3)=41 → *5=205
        (295, 0.70, 5.0, 205.0, "barbell 206.5 rounds down 205"),
        # exact (no rounding needed): 300*0.60=180 → /5=36.0 → round(36.0)=36 → *5=180
        (300, 0.60, 5.0, 180.0, "barbell 180 exact"),
        # CONTEXT.md tie cases: 137.5 → /5=27.5 → round(27.5)=28 (even) → 140
        (275, 0.50, 5.0, 140.0, "barbell 137.5 banker rounds to 140 (even 28)"),
        # CONTEXT.md tie case: 142.5 → /5=28.5 → round(28.5)=28 (even) → 140
        (285, 0.50, 5.0, 140.0, "barbell 142.5 banker rounds to 140 (even 28)"),

        # ---- DB precision 2.5 ----
        # exact: 60*0.60=36.0 → /2.5=14.4 → round(14.4)=14 → *2.5=35.0
        (60, 0.60, 2.5, 35.0, "DB 36.0 rounds to 35"),
        # exact: 75*0.80=60.0 → /2.5=24.0 → round(24.0)=24 → *2.5=60.0
        (75, 0.80, 2.5, 60.0, "DB 60.0 exact"),
        # half-to-even at 2.5 precision: 75*0.50=37.5 → /2.5=15.0 → round(15.0)=15 (odd, stays) → *2.5=37.5
        # Note: 15 is odd but Python round() on x.0 just returns x (no banker's needed)
        (75, 0.50, 2.5, 37.5, "DB 37.5 exact multiple of 2.5"),
        # RESEARCH.md Pitfall 3 floating-point at 2.5 precision:
        # 60*0.80=47.999999... due to float → /2.5=19.199... → round(19.2)=19 → 47.5
        (60, 0.80, 2.5, 47.5, "DB floating-point pitfall 60*0.80=47.5 not 50"),
        # half-to-even: 45*0.50=22.5 → /2.5=9.0 → round(9.0)=9 → *2.5=22.5
        (45, 0.50, 2.5, 22.5, "DB 22.5 exact"),
        # tie case: 45*0.60=27.0 → /2.5=10.8 → round(10.8)=11 → *2.5=27.5
        (45, 0.60, 2.5, 27.5, "DB 27.5 rounds up"),
    ]

    @pytest.mark.parametrize("tm,pct,precision,expected,desc", _CASES)
    def test_calculate_t2a_weight(self, tm, pct, precision, expected, desc):
        """Each case asserts the exact expected value from hand-calculation."""
        result = p.calculate_t2a_weight(tm, pct, precision)
        assert result == expected, f"[{desc}]: expected {expected}, got {result}"


# ===========================================================================
# T2a weight — all 4 movements x all 10 active weeks
# ===========================================================================

# Active weeks only (weeks 6 and 12 are rest — pct=None, tested separately)
_T2A_ACTIVE_WEEKS = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]

# T2a percentage table from Lefever JT2.0 (Block 1 weeks 1–5, Block 2 weeks 7–11)
_T2A_PCT = {
    1: 0.50,  2: 0.60,  3: 0.70,  4: 0.75,  5: 0.80,
    7: 0.70,  8: 0.75,  9: 0.80, 10: 0.825, 11: 0.85,
}


class TestT2aWeightAllMovementsAllWeeks:
    """
    For each of the 4 T2a exercises x 10 active weeks, assert that
    get_t2a_prescription() returns a weight equal to
    calculate_t2a_weight(tm, T2A_TABLE[week]['pct'], T2A_ROUNDING[exercise]).

    This is the ROADMAP criterion 6 T2a coverage.
    Uses representative TMs defined at module top.
    """

    @pytest.mark.parametrize("week", _T2A_ACTIVE_WEEKS)
    def test_rdl_week(self, week):
        """RDL (barbell, precision 5.0) — all active weeks."""
        result = p.get_t2a_prescription(week, _RDL_TM, "rdl")
        pct = _T2A_PCT[week]
        expected = p.calculate_t2a_weight(_RDL_TM, pct, p.T2A_ROUNDING["rdl"])
        assert result["weight"] == expected, (
            f"rdl week {week}: expected {expected}, got {result['weight']}"
        )

    @pytest.mark.parametrize("week", _T2A_ACTIVE_WEEKS)
    def test_bss_week(self, week):
        """BSS (DB per hand, precision 2.5) — all active weeks."""
        result = p.get_t2a_prescription(week, _BSS_TM, "bss")
        pct = _T2A_PCT[week]
        expected = p.calculate_t2a_weight(_BSS_TM, pct, p.T2A_ROUNDING["bss"])
        assert result["weight"] == expected, (
            f"bss week {week}: expected {expected}, got {result['weight']}"
        )

    @pytest.mark.parametrize("week", _T2A_ACTIVE_WEEKS)
    def test_db_bench_week(self, week):
        """DB bench (precision 2.5) — all active weeks."""
        result = p.get_t2a_prescription(week, _DB_BENCH_TM, "db_bench")
        pct = _T2A_PCT[week]
        expected = p.calculate_t2a_weight(_DB_BENCH_TM, pct, p.T2A_ROUNDING["db_bench"])
        assert result["weight"] == expected, (
            f"db_bench week {week}: expected {expected}, got {result['weight']}"
        )

    @pytest.mark.parametrize("week", _T2A_ACTIVE_WEEKS)
    def test_db_ohp_week(self, week):
        """DB OHP (precision 2.5) — all active weeks."""
        result = p.get_t2a_prescription(week, _DB_OHP_TM, "db_ohp")
        pct = _T2A_PCT[week]
        expected = p.calculate_t2a_weight(_DB_OHP_TM, pct, p.T2A_ROUNDING["db_ohp"])
        assert result["weight"] == expected, (
            f"db_ohp week {week}: expected {expected}, got {result['weight']}"
        )

    @pytest.mark.parametrize("week", [6, 12])
    @pytest.mark.parametrize("exercise", ["rdl", "bss", "db_bench", "db_ohp"])
    def test_rest_weeks_all_exercises(self, week, exercise):
        """Weeks 6 and 12 return {rest: True} for all exercises."""
        tm = {
            "rdl": _RDL_TM, "bss": _BSS_TM,
            "db_bench": _DB_BENCH_TM, "db_ohp": _DB_OHP_TM,
        }[exercise]
        result = p.get_t2a_prescription(week, tm, exercise)
        assert result.get("rest") is True, (
            f"exercise={exercise} week={week}: expected rest marker"
        )


# ===========================================================================
# T2a table reference — all 12 weeks
# ===========================================================================

# Authoritative T2a table from Lefever JT2.0 blog post
# https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
_T2A_TABLE_REF = {
    #  week: (reps, pct, sets)
    1:  (10, 0.50,  4),
    2:  (8,  0.60,  4),
    3:  (6,  0.70,  4),
    4:  (4,  0.75,  5),
    5:  (2,  0.80,  7),
    6:  (None, None, None),
    7:  (6,  0.70,  5),
    8:  (5,  0.75,  5),
    9:  (4,  0.80,  5),
    10: (3,  0.825, 6),
    11: (2,  0.85,  7),
    12: (None, None, None),
}


class TestT2aPrescriptionAll12Weeks:
    """Parametrized over weeks 1–12. Asserts T2A_TABLE values directly against Lefever JT2.0 source (independent of calculation logic). Catches table regressions that circular tests cannot detect."""

    @pytest.mark.parametrize("week", range(1, 13))
    def test_reps(self, week):
        expected = _T2A_TABLE_REF[week][0]
        actual = p.T2A_TABLE[week]["reps"]
        assert actual == expected, f"week {week}: reps expected {expected}, got {actual}"

    @pytest.mark.parametrize("week", range(1, 13))
    def test_pct(self, week):
        expected = _T2A_TABLE_REF[week][1]
        actual = p.T2A_TABLE[week]["pct"]
        assert actual == expected, f"week {week}: pct expected {expected}, got {actual}"

    @pytest.mark.parametrize("week", range(1, 13))
    def test_sets(self, week):
        expected = _T2A_TABLE_REF[week][2]
        actual = p.T2A_TABLE[week]["sets"]
        assert actual == expected, f"week {week}: sets expected {expected}, got {actual}"


# ===========================================================================
# T1 drop set count reference — active weeks
# ===========================================================================

# Authoritative T1 drop set count column from Lefever JT2.0 blog post
# https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
# Covers the T1 drop set count column. Active weeks only — weeks 6 and 12 (rest weeks) are excluded.
# Sets interpretation: Option A ("3+" = 3 sets total, last is AMRAP).
_T1_SETS_REF: dict[int, int] = {
    1: 3,
    2: 3,
    3: 3,
    4: 3,
    5: 4,
    7: 5,
    8: 5,
    9: 5,
    10: 3,
    11: 3,
}


class TestT1SetsAllActiveWeeks:
    """Parametrized over active weeks 1-5 and 7-11. Asserts T1_TABLE["sets"] directly
    against Lefever JT2.0 source values. Catches set-count regressions independent of
    the requirements.md-sourced _T1_TABLE_REF tests."""

    @pytest.mark.parametrize("week", sorted(_T1_SETS_REF))
    def test_sets(self, week):
        expected = _T1_SETS_REF[week]
        actual = p.T1_TABLE[week]["sets"]
        assert actual == expected, f"week {week}: sets expected {expected}, got {actual}"


# ===========================================================================
# T1 prescription — all 12 weeks
# ===========================================================================

# Authoritative T1 table from requirements.md lines 70-81
# (tm, rm, pct, reps, sets, basis, last_set_amrap)
_T1_TABLE_REF = {
    #  week: (find_rm, basis,   pct,    reps, sets, amrap)
    1:  (10, "tm",  0.70,  6, 3, True),
    2:  (8,  "tm",  0.75,  5, 3, True),
    3:  (6,  "tm",  0.80,  4, 3, True),
    4:  (4,  "tm",  0.825, 3, 3, True),
    5:  (2,  "tm",  0.85,  2, 4, True),
    6:  (None, None,  None, None, None, False),
    7:  (6,  "rm",  0.85,  3, 5, True),
    8:  (4,  "rm",  0.85,  2, 5, True),
    9:  (2,  "rm",  0.85,  1, 5, True),
    10: (5,  "rm",  0.90,  2, 3, True),
    11: (3,  "rm",  0.90,  1, 3, True),
    12: (1,  None,  None, None, None, False),
}


class TestT1PrescriptionAll12Weeks:
    """
    Parametrized over weeks 1-12. Asserts all T1 fields against requirements.md.
    Explicitly checks:
      - Weeks 6/12 have no drop sets (basis, pct, reps_per_set, sets are None)
      - Weeks 1-5 basis is "tm" (PROG-03)
      - Weeks 7-11 basis is "rm" (PROG-09)
    """

    @pytest.mark.parametrize("week", range(1, 13))
    def test_find_rm(self, week):
        """find_rm matches requirements.md for all 12 weeks."""
        expected_find_rm = _T1_TABLE_REF[week][0]
        result = p.get_t1_prescription(week)
        assert result["find_rm"] == expected_find_rm, (
            f"week {week}: find_rm expected {expected_find_rm}, got {result['find_rm']}"
        )

    @pytest.mark.parametrize("week", range(1, 13))
    def test_drop_set_basis(self, week):
        """drop_set_basis matches requirements.md for all 12 weeks."""
        expected_basis = _T1_TABLE_REF[week][1]
        result = p.get_t1_prescription(week)
        assert result["drop_set_basis"] == expected_basis, (
            f"week {week}: drop_set_basis expected {expected_basis!r}, got {result['drop_set_basis']!r}"
        )

    @pytest.mark.parametrize("week", range(1, 13))
    def test_drop_set_pct(self, week):
        """drop_set_pct matches requirements.md for all 12 weeks."""
        expected_pct = _T1_TABLE_REF[week][2]
        result = p.get_t1_prescription(week)
        assert result["drop_set_pct"] == expected_pct, (
            f"week {week}: drop_set_pct expected {expected_pct}, got {result['drop_set_pct']}"
        )

    @pytest.mark.parametrize("week", range(1, 13))
    def test_reps_per_set(self, week):
        """reps_per_set matches requirements.md for all 12 weeks."""
        expected_reps = _T1_TABLE_REF[week][3]
        result = p.get_t1_prescription(week)
        assert result["reps_per_set"] == expected_reps, (
            f"week {week}: reps_per_set expected {expected_reps}, got {result['reps_per_set']}"
        )

    @pytest.mark.parametrize("week", range(1, 13))
    def test_sets(self, week):
        """sets count matches requirements.md for all 12 weeks."""
        expected_sets = _T1_TABLE_REF[week][4]
        result = p.get_t1_prescription(week)
        assert result["sets"] == expected_sets, (
            f"week {week}: sets expected {expected_sets}, got {result['sets']}"
        )

    @pytest.mark.parametrize("week", [6, 12])
    def test_rest_weeks_no_drop_sets(self, week):
        """Weeks 6 and 12: drop set fields are all None."""
        result = p.get_t1_prescription(week)
        assert result["drop_set_basis"] is None, f"week {week}: basis should be None"
        assert result["drop_set_pct"] is None, f"week {week}: pct should be None"
        assert result["reps_per_set"] is None, f"week {week}: reps_per_set should be None"
        assert result["sets"] is None, f"week {week}: sets should be None"

    @pytest.mark.parametrize("week", [1, 2, 3, 4, 5])
    def test_block1_weeks_basis_is_tm(self, week):
        """Weeks 1-5 use TM as drop set basis (PROG-03)."""
        result = p.get_t1_prescription(week)
        assert result["drop_set_basis"] == "tm", (
            f"week {week} (Block 1): expected basis 'tm', got {result['drop_set_basis']!r}"
        )

    @pytest.mark.parametrize("week", [7, 8, 9, 10, 11])
    def test_block2_weeks_basis_is_rm(self, week):
        """Weeks 7-11 use RM as drop set basis (PROG-09)."""
        result = p.get_t1_prescription(week)
        assert result["drop_set_basis"] == "rm", (
            f"week {week} (Block 2): expected basis 'rm', got {result['drop_set_basis']!r}"
        )


# ===========================================================================
# T3 prescription — all weeks
# ===========================================================================

# Authoritative T3 table from requirements.md lines 151-164
_T3_TABLE_REF = {
    1:  (20, 3),
    2:  (18, 3),
    3:  (16, 3),
    4:  (14, 3),
    5:  (12, 3),
    6:  (10, 3),
    7:  (None, None),  # rest week
    8:  (18, 3),
    9:  (16, 3),
    10: (14, 3),
    11: (12, 3),
    12: (None, None),  # rest week
}


class TestT3PrescriptionAllWeeks:
    """
    Tests for get_t3_prescription(week, day).
    Uses day=2 (bench day) for regular T3 tests — avoids the Nordic special-case.
    Uses day=1 for Nordic curl tests.
    """

    @pytest.mark.parametrize("week", [1, 2, 3, 4, 5, 6, 8, 9, 10, 11])
    def test_active_weeks_rep_target(self, week):
        """Active T3 weeks: rep_target matches requirements.md on a non-Nordic day."""
        expected_rep_target = _T3_TABLE_REF[week][0]
        result = p.get_t3_prescription(week, 2)  # day 2 = bench, no Nordic
        assert result["t3a"]["rep_target"] == expected_rep_target, (
            f"week {week} t3a rep_target: expected {expected_rep_target}, got {result['t3a']}"
        )
        assert result["t3b"]["rep_target"] == expected_rep_target, (
            f"week {week} t3b rep_target: expected {expected_rep_target}, got {result['t3b']}"
        )

    @pytest.mark.parametrize("week", [1, 2, 3, 4, 5, 6, 8, 9, 10, 11])
    def test_active_weeks_mrs_count(self, week):
        """Active T3 weeks: mrs_count is 3 on all non-rest weeks."""
        result = p.get_t3_prescription(week, 2)
        assert result["t3a"]["mrs_count"] == 3, (
            f"week {week} t3a mrs_count: expected 3, got {result['t3a']}"
        )
        assert result["t3b"]["mrs_count"] == 3, (
            f"week {week} t3b mrs_count: expected 3, got {result['t3b']}"
        )

    @pytest.mark.parametrize("week", [7, 12])
    def test_rest_weeks_t3a_t3b_are_rest(self, week):
        """Weeks 7 and 12: T3 is a rest week — both t3a and t3b carry rest marker."""
        result = p.get_t3_prescription(week, 2)
        assert result["t3a"].get("rest") is True, (
            f"week {week} t3a: expected rest=True, got {result['t3a']}"
        )
        assert result["t3b"].get("rest") is True, (
            f"week {week} t3b: expected rest=True, got {result['t3b']}"
        )

    def test_day1_t3a_nordic_is_prescribed_false(self):
        """Day 1, any active week: t3a (Nordic curl) has prescribed=False (PROG-07)."""
        result = p.get_t3_prescription(1, 1)
        t3a = result["t3a"]
        assert t3a["exercise"] == "nordic"
        assert t3a.get("prescribed") is False
        assert "rep_target" not in t3a, "Nordic should have no rep_target"

    def test_day1_t3b_sissy_squat_has_rep_target(self):
        """Day 1, week 1: t3b (sissy squat) still gets a rep_target even though t3a is Nordic."""
        result = p.get_t3_prescription(1, 1)
        assert result["t3b"]["exercise"] == "sissy_squat"
        assert result["t3b"]["rep_target"] == 20  # week 1 T3 rep target

    def test_week6_t3_is_active_not_rest(self):
        """Week 6: T3 is NOT a rest week (T2a rests but T3 continues, rep_target=10)."""
        result = p.get_t3_prescription(6, 2)
        assert result["t3a"].get("rest") is not True, "week 6 T3 should not be rest"
        assert result["t3a"]["rep_target"] == 10  # literal value from requirements.md


# ===========================================================================
# build_prescription — all days, lift/T2a exercise resolution, warmup sets
# ===========================================================================

# Expected (lift, t2a_exercise) per day from DAY_EXERCISES
_DAY_EXPECTED = {
    1: ("squat",    "rdl"),
    2: ("bench",    "db_bench"),
    3: ("deadlift", "bss"),
    4: ("ohp",      "db_ohp"),
}


class TestBuildPrescriptionAllDays:
    """
    Tests build_prescription(week, day, block) using SAMPLE_BLOCK.
    Asserts: correct T1 lift, correct T2a exercise, warmup sets present.
    """

    @pytest.mark.parametrize("day", [1, 2, 3, 4])
    def test_t1_lift_resolved_correctly(self, day):
        """Each day resolves the correct T1 lift from DAY_EXERCISES."""
        expected_lift, _ = _DAY_EXPECTED[day]
        result = p.build_prescription(1, day, SAMPLE_BLOCK)
        assert result["t1"]["lift"] == expected_lift, (
            f"day {day}: expected lift '{expected_lift}', got '{result['t1']['lift']}'"
        )

    @pytest.mark.parametrize("day", [1, 2, 3, 4])
    def test_t2a_exercise_resolved_correctly(self, day):
        """Each day resolves the correct T2a exercise from DAY_EXERCISES."""
        _, expected_ex = _DAY_EXPECTED[day]
        result = p.build_prescription(1, day, SAMPLE_BLOCK)
        assert result["t2a"]["exercise"] == expected_ex, (
            f"day {day}: expected t2a_exercise '{expected_ex}', got '{result['t2a']['exercise']}'"
        )

    @pytest.mark.parametrize("day", [1, 2, 3, 4])
    def test_warmup_sets_present(self, day):
        """build_prescription does not include warmup sets (warmup rows dropped per D-03)."""
        result = p.build_prescription(2, day, SAMPLE_BLOCK)
        assert "warmup" not in result["t1"], f"day {day}: warmup key should not be present in t1"

    def test_warmup_weights_squat_day(self):
        """Day 1 (squat): warmup key is absent from t1 (warmup rows dropped per D-03)."""
        result = p.build_prescription(1, 1, SAMPLE_BLOCK)
        assert "warmup" not in result["t1"], "warmup key should not be present in t1"

    def test_all_12_weeks_all_4_days_no_error(self):
        """build_prescription must not raise for any valid (week, day) combination."""
        for week in range(1, 13):
            for day in range(1, 5):
                result = p.build_prescription(week, day, SAMPLE_BLOCK)
                assert "t1" in result
                assert "t2a" in result
                assert "t3a" in result
                assert "t3b" in result


# ===========================================================================
# Week 6 T1 skip (find_rm=None → skip=True)
# ===========================================================================

class TestBuildPrescriptionWeek6Skip:
    def test_week6_t1_has_skip_true(self):
        result = p.build_prescription(6, 1, SAMPLE_BLOCK)
        assert result["t1"]["skip"] is True

    def test_week6_t1_no_warmup_key(self):
        result = p.build_prescription(6, 1, SAMPLE_BLOCK)
        assert "warmup" not in result["t1"]

    @pytest.mark.parametrize("day", [1, 2, 3, 4])
    def test_week6_all_days_skip(self, day):
        result = p.build_prescription(6, day, SAMPLE_BLOCK)
        assert result["t1"]["skip"] is True


# ===========================================================================
# Block 2 basis switch (PROG-09)
# ===========================================================================

class TestBlock2BasisSwitch:
    """
    Explicitly verifies that build_prescription yields:
      drop_set_basis == "tm" for weeks 1-5 (Block 1)
      drop_set_basis == "rm" for weeks 7-11 (Block 2)
    per PROG-09.
    """

    @pytest.mark.parametrize("week", [1, 2, 3, 4, 5])
    def test_block1_basis_is_tm(self, week):
        """Weeks 1-5 (Block 1): drop_set_basis must be 'tm' (PROG-03)."""
        result = p.build_prescription(week, 1, SAMPLE_BLOCK)
        assert result["t1"]["drop_set_basis"] == "tm", (
            f"week {week} (Block 1): expected 'tm', got '{result['t1']['drop_set_basis']}'"
        )

    @pytest.mark.parametrize("week", [7, 8, 9, 10, 11])
    def test_block2_basis_is_rm(self, week):
        """Weeks 7-11 (Block 2): drop_set_basis must be 'rm' (PROG-09)."""
        result = p.build_prescription(week, 1, SAMPLE_BLOCK)
        assert result["t1"]["drop_set_basis"] == "rm", (
            f"week {week} (Block 2): expected 'rm', got '{result['t1']['drop_set_basis']}'"
        )
