"""
JT2.0 Tracker — Prescription calculation module.

This module holds ALL JT2.0 program constants as static Python module-level dicts.
These are PROGRAM CONSTANTS, not user data — they MUST NOT be stored in SQLite.
(RESEARCH.md Anti-Patterns: "Storing prescription tables in the database" is explicitly
prohibited; see also CONTEXT.md locked decision on calculate_t2a_weight.)

No database access. No side effects. Pure, deterministic, unit-testable Python.

Decision checkpoint (01-02 plan): Drop-set count interpretation is Option A (three-total).
"3+" means N sets TOTAL where the last set is AMRAP. This matches requirements.md:
"The `+` on sets means the last drop set has an optional AMRAP."

Implements: PROG-02, PROG-03, PROG-04, PROG-05, PROG-06, PROG-07, PROG-09
"""

from __future__ import annotations


# ---------------------------------------------------------------------------
# T1 Prescription Table
# Source: requirements.md lines 70-81 (T1 prescription by week table)
# Cross-checked against RESEARCH.md Pattern 2 (lines 286-343)
#
# Keys: find_rm, drop_set_basis, drop_set_pct, reps_per_set, sets, last_set_amrap
# - drop_set_basis: "tm" (Block 1, weeks 1-5) or "rm" (Block 2, weeks 7-11)
# - drop_set_pct / reps_per_set / sets: None for weeks 6 and 12 (no drop sets)
# - last_set_amrap: True whenever drop sets are prescribed (PROG-04)
#
# Sets interpretation: Option A (three-total) — "3+" = 3 sets total, last is AMRAP.
# ---------------------------------------------------------------------------
T1_TABLE: dict[int, dict] = {
    #  week: {find_rm, drop_set_basis, drop_set_pct, reps_per_set, sets, last_set_amrap}
    1:  {"find_rm": 10, "drop_set_basis": "tm",  "drop_set_pct": 0.70,  "reps_per_set": 6, "sets": 3, "last_set_amrap": True},
    2:  {"find_rm":  8, "drop_set_basis": "tm",  "drop_set_pct": 0.75,  "reps_per_set": 5, "sets": 3, "last_set_amrap": True},
    3:  {"find_rm":  6, "drop_set_basis": "tm",  "drop_set_pct": 0.80,  "reps_per_set": 4, "sets": 3, "last_set_amrap": True},
    4:  {"find_rm":  4, "drop_set_basis": "tm",  "drop_set_pct": 0.825, "reps_per_set": 3, "sets": 3, "last_set_amrap": True},
    5:  {"find_rm":  2, "drop_set_basis": "tm",  "drop_set_pct": 0.85,  "reps_per_set": 2, "sets": 4, "last_set_amrap": True},
    6:  {"find_rm": None, "drop_set_basis": None,  "drop_set_pct": None,  "reps_per_set": None, "sets": None, "last_set_amrap": False},
    7:  {"find_rm":  6, "drop_set_basis": "rm",  "drop_set_pct": 0.85,  "reps_per_set": 3, "sets": 5, "last_set_amrap": True},
    8:  {"find_rm":  4, "drop_set_basis": "rm",  "drop_set_pct": 0.85,  "reps_per_set": 2, "sets": 5, "last_set_amrap": True},
    9:  {"find_rm":  2, "drop_set_basis": "rm",  "drop_set_pct": 0.85,  "reps_per_set": 1, "sets": 5, "last_set_amrap": True},
    10: {"find_rm":  5, "drop_set_basis": "rm",  "drop_set_pct": 0.90,  "reps_per_set": 2, "sets": 3, "last_set_amrap": True},
    11: {"find_rm":  3, "drop_set_basis": "rm",  "drop_set_pct": 0.90,  "reps_per_set": 1, "sets": 3, "last_set_amrap": True},
    12: {"find_rm":  1, "drop_set_basis": None,  "drop_set_pct": None,  "reps_per_set": None, "sets": None, "last_set_amrap": False},
}


# ---------------------------------------------------------------------------
# T2a Prescription Table
# Source: Lefever JT2.0 blog post — https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html
# Cross-checked against RESEARCH.md Pattern 2 T2A_PRESCRIPTION
#
# Keys: reps, pct, sets
# Weeks 6 and 12 are rest weeks: pct is None.
# Block 2 (weeks 7–11) uses a distinct higher-intensity progression from Block 1.
# ---------------------------------------------------------------------------
T2A_TABLE: dict[int, dict] = {
    1:  {"reps": 10, "pct": 0.50,  "sets": 4},
    2:  {"reps":  8, "pct": 0.60,  "sets": 4},
    3:  {"reps":  6, "pct": 0.70,  "sets": 4},
    4:  {"reps":  4, "pct": 0.75,  "sets": 5},
    5:  {"reps":  2, "pct": 0.80,  "sets": 7},
    6:  {"reps": None, "pct": None, "sets": None},   # Rest week
    7:  {"reps":  6, "pct": 0.70,  "sets": 5},
    8:  {"reps":  5, "pct": 0.75,  "sets": 5},
    9:  {"reps":  4, "pct": 0.80,  "sets": 5},
    10: {"reps":  3, "pct": 0.825, "sets": 6},
    11: {"reps":  2, "pct": 0.85,  "sets": 7},
    12: {"reps": None, "pct": None, "sets": None},   # Rest week
}


# ---------------------------------------------------------------------------
# T2b Prescription Table
# Source: CONTEXT.md D-02 (week-by-week RM targets)
#
# Keys: find_rm only — no TM, no drop sets (D-04).
# After finding the RM weight, user does 3 AMRAP working sets at that same weight (D-03).
# Weeks 6 and 11: rest — suppress T2b section entirely (D-05).
# Week 12: 1RM test — work-up section only, no working sets (D-05).
# ---------------------------------------------------------------------------
T2B_TABLE: dict[int, dict] = {
    1:  {"find_rm": 15},
    2:  {"find_rm": 12},
    3:  {"find_rm": 10},
    4:  {"find_rm":  8},
    5:  {"find_rm":  6},
    6:  {"find_rm": None},   # Rest week — suppress T2b entirely (D-05)
    7:  {"find_rm": 12},
    8:  {"find_rm": 10},
    9:  {"find_rm":  8},
    10: {"find_rm":  6},
    11: {"find_rm": None},   # Rest week — suppress T2b entirely (D-05)
    12: {"find_rm":  1},     # 1RM test — work-up only, no working sets (D-05)
}


# ---------------------------------------------------------------------------
# T3 Prescription Table
# Source: requirements.md lines 151-164 (T3 prescription by week)
# Cross-checked against RESEARCH.md Pattern 2 T3_PRESCRIPTION
#
# Keys: rep_target, mrs_count
# Week 7 and 12 are rest weeks: rep_target is None.
# NOTE: Week 6 is NOT a T3 rest week (T3 continues during T1 test week).
# ---------------------------------------------------------------------------
T3_TABLE: dict[int, dict] = {
    1:  {"rep_target": 20, "mrs_count": 3},
    2:  {"rep_target": 18, "mrs_count": 3},
    3:  {"rep_target": 16, "mrs_count": 3},
    4:  {"rep_target": 14, "mrs_count": 3},
    5:  {"rep_target": 12, "mrs_count": 3},
    6:  {"rep_target": 10, "mrs_count": 3},
    7:  {"rep_target": None, "mrs_count": None},     # Rest week
    8:  {"rep_target": 18, "mrs_count": 3},
    9:  {"rep_target": 16, "mrs_count": 3},
    10: {"rep_target": 14, "mrs_count": 3},
    11: {"rep_target": 12, "mrs_count": 3},
    12: {"rep_target": None, "mrs_count": None},     # Rest week
}


# ---------------------------------------------------------------------------
# Day Exercise Roster
# Source: requirements.md lines 174-210 (garage-adapted exercise selection)
#
# Keys per day: lift, t1_name, t2a_exercise, t2a_unit, t3a, t3b, t3a_prescribed
# - t2a_unit: "total" for barbell (rdl), "per_hand" for DB movements
# - t3a_prescribed: False for Nordic curl (PROG-07 — quality-only, no rep target)
# ---------------------------------------------------------------------------
DAY_EXERCISES: dict[int, dict] = {
    1: {
        "lift": "squat",
        "t1_name": "barbell_back_squat",
        "t2a_exercise": "rdl",
        "t2a_unit": "total",         # barbell: total bar weight
        "t3a": "nordic",
        "t3a_prescribed": False,     # PROG-07: Nordic curl — quality+reps only, no prescription
        "t3b": "sissy_squat",
    },
    2: {
        "lift": "bench",
        "t1_name": "barbell_bench_press",
        "t2a_exercise": "db_bench",
        "t2a_unit": "per_hand",      # DB: per-hand weight
        "t3a": "tricep_pushdown",
        "t3a_prescribed": True,
        "t3b": "db_curl",
    },
    3: {
        "lift": "deadlift",
        "t1_name": "barbell_deadlift",
        "t2a_exercise": "bss",
        "t2a_unit": "per_hand",      # DB: per-hand weight
        "t3a": "lat_raise",
        "t3a_prescribed": True,
        "t3b": "db_curl",
    },
    4: {
        "lift": "ohp",
        "t1_name": "barbell_ohp",
        "t2a_exercise": "db_ohp",
        "t2a_unit": "per_hand",      # DB: per-hand weight
        "t3a": "face_pull",
        "t3a_prescribed": True,
        "t3b": "sissy_squat",
    },
}


# ---------------------------------------------------------------------------
# Exercise Options Registry
# Source: requirements.md exercise roster + garage-adapted alternatives.
#
# Keys match the block column suffix: exercise_{key}
# First entry in each list is the default (garage-adapted exercise).
# Exposed via GET /api/v1/exercise-options for the block creation UI.
# ---------------------------------------------------------------------------
EXERCISE_OPTIONS: dict[str, list[str]] = {
    "t1_squat":      ["Back squat", "Front squat", "Safety bar squat", "Pause squat"],
    "t1_bench":      ["Barbell bench press", "Close-grip bench press", "Incline barbell bench", "Pause bench"],
    "t1_deadlift":   ["Conventional deadlift", "Sumo deadlift", "Stiff-leg deadlift"],
    "t1_ohp":        ["Standing OHP", "Seated barbell OHP", "Push press"],
    "t2a_rdl":       ["Romanian deadlift", "Good mornings", "Single-leg RDL", "Stiff-leg deadlift"],
    "t2a_bss":       ["Bulgarian split squat", "DB lunges", "DB step-ups", "Goblet squat"],
    "t2a_db_bench":  ["DB bench press", "Incline DB press", "DB floor press"],
    "t2a_db_ohp":    ["DB OHP seated", "Arnold press", "DB push press", "Z-press"],
    "t3a_squat":     ["Nordic curl negatives", "GHD back extension", "Lying leg curl"],
    "t3b_squat":     ["Sissy squat", "Slow eccentric squat", "Spanish squat"],
    "t3a_bench":     ["Cable tricep pushdown", "Overhead cable extension", "DB skull crusher"],
    "t3b_bench":     ["DB curl", "Hammer curl", "Cable curl", "Barbell curl"],
    "t3a_deadlift":  ["Cable lat raise", "DB lateral raise", "Band lateral raise"],
    "t3b_deadlift":  ["DB curl", "Hammer curl", "Cable curl", "Barbell curl"],
    "t3a_ohp":       ["Face pull", "DB rear delt fly", "Band pull-apart"],
    "t3b_ohp":       ["Sissy squat", "Slow eccentric squat", "Spanish squat"],
    # T2b slots: 3 curated alternatives per day (D-06); user can also type freely
    "t2b_squat":    ["Bulgarian split squat", "Barbell back squat", "Front squat"],
    "t2b_bench":    ["Incline DB press", "DB floor press", "Cable fly"],
    "t2b_deadlift": ["Romanian deadlift", "Single-leg RDL", "Good mornings"],
    "t2b_ohp":      ["DB OHP seated", "Arnold press", "Cable lateral raise"],
    # T3C slots: no predefined options — user enters exercise name freely (D-13, D-17)
    "t3c_squat":    [],
    "t3c_bench":    [],
    "t3c_deadlift": [],
    "t3c_ohp":      [],
}

# Guard against empty lists (T3C slots have no predefined options) — skip those keys.
EXERCISE_DEFAULTS: dict[str, str] = {k: v[0] for k, v in EXERCISE_OPTIONS.items() if v}


# ---------------------------------------------------------------------------
# T2a Rounding Precision
# Source: requirements.md lines 122, 140-143
#
# Barbell (rdl): round to nearest 5.0 lbs (total bar weight)
# Dumbbell (bss, db_bench, db_ohp): round to nearest 2.5 lbs (per hand)
# ---------------------------------------------------------------------------
T2A_ROUNDING: dict[str, float] = {
    "rdl":      5.0,   # barbell — total bar weight
    "bss":      2.5,   # DB — per hand
    "db_bench": 2.5,   # DB — per hand
    "db_ohp":   2.5,   # DB — per hand
}


# ---------------------------------------------------------------------------
# Core calculation function (LOCKED — CONTEXT.md decision)
# ---------------------------------------------------------------------------

def calculate_t2a_weight(tm: float, percentage: float, rounding_precision: float) -> float:
    """Calculate T2a weight: tm * percentage, rounded to nearest even multiple of precision.

    Args:
        tm: Training max (per hand for DB, total bar for barbell)
        percentage: Week percentage (0.50, 0.60, etc.)
        rounding_precision: 5.0 for barbell (RDL), 2.5 for per-hand DB

    Returns: Calculated weight rounded to nearest even (banker's rounding).

    Examples:
        >>> calculate_t2a_weight(275, 0.70, 5.0)
        190.0  # 192.5 → round(38.5) = 38 (banker's) → 38*5 = 190
        >>> calculate_t2a_weight(295, 0.50, 5.0)
        150.0  # 147.5 → round(29.5) = 30 (banker's) → 30*5 = 150

    Python's built-in round() performs banker's rounding (round-half-to-even).
    Do NOT use Decimal, do NOT reimplement — Python stdlib is correct and locked.
    (RESEARCH.md "Don't Hand-Roll": "Python `round()` (banker's rounding is the default)")
    """
    calculated = tm * percentage
    # Round to nearest even (banker's rounding — Python stdlib default)
    return round(calculated / rounding_precision) * rounding_precision


# ---------------------------------------------------------------------------
# Assembly functions — pure, no DB access
# ---------------------------------------------------------------------------

def get_t1_prescription(week: int) -> dict:
    """Return T1 prescription for a given week (1-12).

    Raises KeyError for week out of range [1, 12].
    Satisfies PROG-02.

    The drop_set_basis field ("tm" or "rm") tells the frontend which weight
    to multiply by drop_set_pct for Block 2 real-time calculation (PROG-03/PROG-09).
    """
    row = T1_TABLE[week]
    return dict(row)


def get_t2a_prescription(week: int, t2a_tm: float, exercise: str) -> dict:
    """Return T2a prescription for a given week, T2a training max, and exercise.

    Returns {"rest": True} for rest weeks (6 and 12).
    Returns calculated weight, reps, sets, pct, tm_used for active weeks.
    Satisfies PROG-05.

    Args:
        week: Program week (1-12)
        t2a_tm: Per-movement training max (per hand for DB, total bar for RDL)
        exercise: Exercise key matching T2A_ROUNDING (rdl, bss, db_bench, db_ohp)

    Returns dict with: weight, reps, sets, pct, tm_used  (or {"rest": True})
    """
    row = T2A_TABLE[week]
    if row["pct"] is None:
        return {"rest": True}

    precision = T2A_ROUNDING[exercise]
    weight = calculate_t2a_weight(t2a_tm, row["pct"], precision)
    return {
        "weight": weight,
        "reps": row["reps"],
        "sets": row["sets"],
        "pct": row["pct"],
        "tm_used": t2a_tm,
    }


def get_t3_prescription(week: int, day: int) -> dict:
    """Return T3 prescription (t3a + t3b) for a given week and day.

    Returns rest markers for rest weeks (7 and 12).
    Nordic curl (day 1 t3a) returns prescribed=False with no rep target (PROG-07).
    Satisfies PROG-06/PROG-07.

    Args:
        week: Program week (1-12)
        day: Training day (1-4)

    Returns dict with keys: t3a, t3b (each sub-dict with exercise + prescription)
    """
    t3_row = T3_TABLE[week]
    day_row = DAY_EXERCISES[day]

    is_rest = (t3_row["rep_target"] is None)

    # T3a
    t3a_exercise = day_row["t3a"]
    t3a_prescribed = day_row.get("t3a_prescribed", True)

    if is_rest:
        t3a = {"exercise": t3a_exercise, "rest": True}
        t3b = {"exercise": day_row["t3b"], "rest": True}
    elif not t3a_prescribed:
        # Nordic curl — no rep target, quality+reps logging only (PROG-07)
        t3a = {
            "exercise": t3a_exercise,
            "prescribed": False,
            "structure": "negatives+quality",
        }
        t3b = {
            "exercise": day_row["t3b"],
            "rep_target": t3_row["rep_target"],
            "mrs_count": t3_row["mrs_count"],
        }
    else:
        t3a = {
            "exercise": t3a_exercise,
            "rep_target": t3_row["rep_target"],
            "mrs_count": t3_row["mrs_count"],
        }
        t3b = {
            "exercise": day_row["t3b"],
            "rep_target": t3_row["rep_target"],
            "mrs_count": t3_row["mrs_count"],
        }

    return {"t3a": t3a, "t3b": t3b}


def build_prescription(week: int, day: int, block: dict) -> dict:
    """Assemble a complete workout prescription for a given week, day, and block.

    This is the top-level assembler called by the prescription endpoint (API-15).
    Pure function — accepts a block dict (or sqlite3.Row), never touches the DB.

    Args:
        week: Program week (1-12)
        day: Training day (1-4)
        block: Dict-like object with T1 TMs (tm_squat, tm_bench, tm_deadlift, tm_ohp)
               and T2a TMs (t2a_tm_rdl, t2a_tm_bss, t2a_tm_db_bench, t2a_tm_db_ohp)

    Returns dict with keys: t1, t2a, t3a, t3b

    Warm-up sets (requirements.md lines 414-419, RESEARCH.md lines 804-806):
        40% × 5, 55% × 3, 70% × 1 of the T1 TM, rounded to nearest 5 lbs.
    """
    day_row = DAY_EXERCISES[day]
    lift = day_row["lift"]

    # --- T1 TM by lift ---
    t1_tm_key = f"tm_{lift}"
    t1_tm = block[t1_tm_key]

    # --- T1 prescription ---
    t1 = get_t1_prescription(week)
    if t1["find_rm"] is None:
        t1_payload = {
            "skip": True,
            "lift": lift,
            "t1_name": day_row["t1_name"],
            "tm": t1_tm,
            "display_name": block.get(f"exercise_t1_{lift}", EXERCISE_DEFAULTS[f"t1_{lift}"]),
        }
    else:
        t1["lift"] = lift
        t1["t1_name"] = day_row["t1_name"]
        t1["tm"] = t1_tm
        t1["display_name"] = block.get(f"exercise_t1_{lift}", EXERCISE_DEFAULTS[f"t1_{lift}"])
        t1_payload = t1

    # --- T2a prescription ---
    t2a_exercise = day_row["t2a_exercise"]
    t2a_tm_key = f"t2a_tm_{t2a_exercise}"
    t2a_tm = block[t2a_tm_key]
    t2a = get_t2a_prescription(week, t2a_tm, t2a_exercise)
    t2a["exercise"] = t2a_exercise
    t2a["unit"] = day_row["t2a_unit"]
    t2a["display_name"] = block.get(f"exercise_t2a_{t2a_exercise}", EXERCISE_DEFAULTS[f"t2a_{t2a_exercise}"])

    # --- T3 prescription ---
    t3 = get_t3_prescription(week, day)
    t3a_col = f"exercise_t3a_{lift}"
    t3b_col = f"exercise_t3b_{lift}"

    if block.get(t3a_col):
        custom_exercise = block.get(t3a_col)
        t3["t3a"]["display_name"] = custom_exercise
        # PROG-07 only applies to actual nordic curls. If a non-nordic exercise is
        # configured on a day that defaults to nordic, apply normal weight+rep prescription.
        if t3["t3a"].get("prescribed") is False and "nordic" not in custom_exercise.lower():
            t3_row = T3_TABLE[week]
            t3["t3a"].pop("prescribed", None)
            t3["t3a"].pop("structure", None)
            if t3_row["rep_target"] is not None:
                t3["t3a"]["rep_target"] = t3_row["rep_target"]
                t3["t3a"]["mrs_count"] = t3_row["mrs_count"]
    else:
        t3["t3a"]["skip"] = True

    if block.get(t3b_col):
        t3["t3b"]["display_name"] = block.get(t3b_col)
    else:
        t3["t3b"]["skip"] = True

    # --- T2b prescription (D-02 through D-12) ---
    t2b_row = T2B_TABLE[week]
    t2b_find_rm = t2b_row["find_rm"]
    t2b_exercise_col = f"exercise_t2b_{lift}"
    if t2b_find_rm is None or not block.get(t2b_exercise_col):
        t2b_payload = {"skip": True}
    else:
        t2b_payload = {
            "find_rm": t2b_find_rm,
            "exercise": block.get(t2b_exercise_col),
            "display_name": block.get(t2b_exercise_col),
        }

    # --- T3C lookup (no new prescription table — reuses T3_TABLE per D-14) ---
    t3c_exercise_col = f"exercise_t3c_{lift}"
    t3c_name = block.get(t3c_exercise_col)   # None if column is NULL (not configured)

    return {
        "t1": t1_payload,
        "t2a": t2a,
        "t3a": t3["t3a"],
        "t3b": t3["t3b"],
        "t2b": t2b_payload,       # NEW — suppressed on rest weeks (D-05)
        "t3c_exercise": t3c_name, # NEW — None if no T3C configured for this day (D-13)
    }
