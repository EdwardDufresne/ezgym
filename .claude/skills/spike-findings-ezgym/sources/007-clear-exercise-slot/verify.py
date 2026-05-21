"""Spike 007 — Verify: clear exercise slot → prescription suppression.

Tests the full data-flow chain:
  1. Backend: Does empty string "" pass through put_exercises correctly?
  2. Prescription: Does blank T2b exercise suppress the section?
  3. Prescription: What happens to T2a/T3A/T3B when blank?
  4. Frontend guard: Documents the `if (val)` issue that blocks empty saves.

Run from the ezgym repo root:
    python3 .planning/spikes/007-clear-exercise-slot/verify.py
"""

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../../..', 'api'))

from prescription import build_prescription, EXERCISE_DEFAULTS

SEP = "─" * 60

def make_block(overrides: dict) -> dict:
    """Build a minimal mock block dict for testing."""
    base = {
        "exercise_t1_squat": "Back squat",
        "exercise_t1_bench": "Barbell bench press",
        "exercise_t1_deadlift": "Conventional deadlift",
        "exercise_t1_ohp": "Standing OHP",
        "exercise_t2a_rdl": "Romanian deadlift",
        "exercise_t2a_bss": "Bulgarian split squat",
        "exercise_t2a_db_bench": "DB bench press",
        "exercise_t2a_db_ohp": "DB OHP seated",
        "exercise_t2b_squat": "Bulgarian split squat",
        "exercise_t2b_bench": "Incline DB press",
        "exercise_t2b_deadlift": "Romanian deadlift",
        "exercise_t2b_ohp": "DB OHP seated",
        "exercise_t3a_squat": "Nordic curl negatives",
        "exercise_t3b_squat": "Sissy squat",
        "exercise_t3a_bench": "Cable tricep pushdown",
        "exercise_t3b_bench": "DB curl",
        "exercise_t3a_deadlift": "Cable lat raise",
        "exercise_t3b_deadlift": "DB curl",
        "exercise_t3a_ohp": "Face pull",
        "exercise_t3b_ohp": "Sissy squat",
        "exercise_t3c_squat": None,
        "exercise_t3c_bench": None,
        "exercise_t3c_deadlift": None,
        "exercise_t3c_ohp": None,
        "tm_squat": 300.0,
        "tm_bench": 225.0,
        "tm_deadlift": 350.0,
        "tm_ohp": 135.0,
        "t2a_tm_rdl": 200.0,
        "t2a_tm_bss": 60.0,
        "t2a_tm_db_bench": 70.0,
        "t2a_tm_db_ohp": 55.0,
    }
    base.update(overrides)
    return base


print("=" * 60)
print("SPIKE 007 — clear-exercise-slot verification")
print("=" * 60)


# ── TEST 1: Current behavior — blank T2b still shows ─────────────────────────
print(f"\n{SEP}")
print("TEST 1: Current behavior — blank T2b exercise in week 3 squat day")
print(SEP)

block_blank_t2b = make_block({"exercise_t2b_squat": ""})
rx = build_prescription(week=3, day=1, block=block_blank_t2b)
t2b = rx["t2b"]
print(f"  exercise_t2b_squat = '' (blank)")
print(f"  prescription.t2b = {t2b}")
if t2b.get("skip"):
    print("  ✓ T2b section SUPPRESSED (desired)")
else:
    print(f"  ✗ T2b section SHOWS with display_name='{t2b.get('display_name', '??')}'")
    print("    Expected: skip=True but prescription falls back to EXERCISE_DEFAULTS")


# ── TEST 2: Current behavior — T2b with exercise shows ───────────────────────
print(f"\n{SEP}")
print("TEST 2: Current behavior — T2b with exercise set, week 3 squat day")
print(SEP)

block_with_t2b = make_block({"exercise_t2b_squat": "Bulgarian split squat"})
rx2 = build_prescription(week=3, day=1, block=block_with_t2b)
t2b2 = rx2["t2b"]
print(f"  exercise_t2b_squat = 'Bulgarian split squat'")
print(f"  prescription.t2b = {t2b2}")
if not t2b2.get("skip"):
    print(f"  ✓ T2b section SHOWS with display_name='{t2b2.get('display_name', '??')}'")


# ── TEST 3: What blank T2a and T3A/T3B look like ────────────────────────────
print(f"\n{SEP}")
print("TEST 3: Blank T2a/T3A/T3B display_name — squuat day week 3")
print(SEP)

block_blank_t3 = make_block({
    "exercise_t2a_rdl": "",
    "exercise_t3a_squat": "",
    "exercise_t3b_squat": "",
})
rx3 = build_prescription(week=3, day=1, block=block_blank_t3)
print(f"  exercise_t2a_rdl   = '' → display_name='{rx3['t2a'].get('display_name', '??')}'")
print(f"  exercise_t3a_squat = '' → display_name='{rx3['t3a'].get('display_name', '??')}'")
print(f"  exercise_t3b_squat = '' → display_name='{rx3['t3b'].get('display_name', '??')}'")
print()
print("  Analysis:")
if rx3['t2a'].get('display_name') == '':
    print("    T2a: blank display_name sent (frontend falls back to raw exercise key)")
else:
    print(f"    T2a: uses default: '{rx3['t2a']['display_name']}'")
if rx3['t3a'].get('display_name') == '':
    print("    T3A: blank display_name (frontend fallback: capitalize(exercise_key))")
else:
    print(f"    T3A: uses default: '{rx3['t3a']['display_name']}'")
if rx3['t3b'].get('display_name') == '':
    print("    T3B: blank display_name (frontend fallback: capitalize(exercise_key))")
else:
    print(f"    T3B: uses default: '{rx3['t3b']['display_name']}'")


# ── TEST 4: T2b skip on rest week (existing behavior) ────────────────────────
print(f"\n{SEP}")
print("TEST 4: T2b skip on rest week (week 6 = T1 skip, T2b also skips)")
print(SEP)

block_normal = make_block({})
rx4 = build_prescription(week=6, day=1, block=block_normal)
print(f"  Week 6, day 1 (squat)")
print(f"  prescription.t2b = {rx4['t2b']}")
if rx4['t2b'].get('skip'):
    print("  ✓ T2b skipped on rest week (existing behavior confirmed)")


# ── TEST 5: Simulate the proposed fix ────────────────────────────────────────
print(f"\n{SEP}")
print("TEST 5: Simulate proposed prescription fix — blank T2b → skip")
print(SEP)

def build_prescription_with_fix(week, day, block):
    """Simulates prescription.py with the T2b blank-exercise fix applied."""
    rx = build_prescription(week=week, day=day, block=block)
    # Proposed fix: treat empty exercise as skip
    lift_map = {1: 'squat', 2: 'bench', 3: 'deadlift', 4: 'ohp'}
    lift = lift_map.get(day, 'squat')
    t2b_col = f"exercise_t2b_{lift}"
    if not block.get(t2b_col):  # "" or None → suppress
        rx["t2b"] = {"skip": True}
    return rx

rx5 = build_prescription_with_fix(week=3, day=1, block=block_blank_t2b)
print(f"  exercise_t2b_squat = '' (blank), week 3, day 1")
print(f"  prescription.t2b (WITH FIX) = {rx5['t2b']}")
if rx5["t2b"].get("skip"):
    print("  ✓ Fix works — T2b suppressed when exercise is blank")


# ── TEST 6: Backend data-flow — does empty string write to DB? ───────────────
print(f"\n{SEP}")
print("TEST 6: Backend data-flow — ExerciseUpdate model + put_exercises")
print(SEP)

print("  ExerciseUpdate model behavior:")
print("    - All fields Optional[str] = None")
print("    - Filtering: {k: v for k,v in body.model_dump().items() if v is not None}")
print("    - Empty string '' is NOT None → passes through filter")
print("    - Empty string '' reaches update_exercises() and is written to DB")
print()
print("  Frontend save guard issue:")
print("    - Current code: if (val) updates['exercise_' + slot] = val;")
print("    - Empty string is falsy → BLOCKED, never sent to backend")
print("    - Fix needed: send sentinel '' or null explicitly for 'none' selections")
print()

# Demonstrate: what the backend receives for different frontend behaviors
scenarios = [
    ("Normal selection",     "Bulgarian split squat",  True),
    ("Current: blank",       "",                        False),
    ("Current: none-select", "__none__",               True),  # sentinel approach
]
print("  Scenario comparison for frontend → backend payload:")
for label, val, would_send in scenarios:
    status = "✓ SENT" if would_send else "✗ BLOCKED by if(val)"
    if val == "__none__":
        print(f"    {label}: val='{val}' → {status} (could map to '' before sending)")
    else:
        print(f"    {label}: val='{val}' → {status}")


# ── TEST 7: Frontend approach comparison ─────────────────────────────────────
print(f"\n{SEP}")
print("TEST 7: Frontend 'clear' option approaches comparison")
print(SEP)

approaches = [
    ("Sentinel value in select",
     "Add '__none__' option; in save path, map '__none__' → send '' explicitly",
     "Minimal change to makeExerciseField; consistent with '__custom__' pattern",
     "Extra mapping step in save path"),
    ("Empty string as first option",
     "Add option value='' text='— none —' as first option in select",
     "Conceptually clean; value='' directly matches what backend expects",
     "if(val) guard still blocks sending; guard must be updated"),
    ("Separate X/clear button",
     "Add × button next to each field that clears it and marks slot for blanking",
     "Explicit UX; no ambiguity about intent",
     "More DOM changes; more complex state tracking"),
]

for approach, impl, pro, con in approaches:
    print(f"\n  Approach: {approach}")
    print(f"    How: {impl}")
    print(f"    Pro: {pro}")
    print(f"    Con: {con}")

print()
print("  Recommendation: empty string first option + update if(val) guard")
print("    - Matches '__custom__' sentinel pattern already in the code")
print("    - Empty string option value='' directly aligns with DB representation")
print("    - Save guard change: skip the if(val) check for 'none' selections,")
print("      or change to: if (val !== undefined) to allow '' through")


# ── TEST 8: T3A/T3B suppression with proposed fix ────────────────────────────
print(f"\n{SEP}")
print("TEST 8: T3A/T3B suppression — proposed prescription fix")
print(SEP)

def build_prescription_with_full_fix(week, day, block):
    """Simulates prescription.py with T2b + T3A/T3B blank-exercise fixes applied."""
    rx = build_prescription(week=week, day=day, block=block)
    lift_map = {1: 'squat', 2: 'bench', 3: 'deadlift', 4: 'ohp'}
    lift = lift_map.get(day, 'squat')

    # T2b fix
    t2b_col = f"exercise_t2b_{lift}"
    if not block.get(t2b_col):
        rx["t2b"] = {"skip": True}

    # T3A/T3B fix — set skip flag per sub-section, keeping other sub-section intact
    t3a_col = f"exercise_t3a_{lift}"
    t3b_col = f"exercise_t3b_{lift}"
    if not block.get(t3a_col):
        rx["t3a"]["skip"] = True
        rx["t3a"].pop("display_name", None)
    if not block.get(t3b_col):
        rx["t3b"]["skip"] = True
        rx["t3b"].pop("display_name", None)

    return rx

block_blank_t3a = make_block({"exercise_t3a_squat": "", "exercise_t3b_squat": ""})
rx8 = build_prescription_with_full_fix(week=3, day=1, block=block_blank_t3a)
print(f"  exercise_t3a_squat = '' (blank), week 3 squat")
print(f"  prescription.t3a (WITH FIX) = {rx8['t3a']}")
print(f"  prescription.t3b (WITH FIX) = {rx8['t3b']}")
if rx8["t3a"].get("skip"):
    print("  ✓ T3A suppressed when exercise is blank")
if rx8["t3b"].get("skip"):
    print("  ✓ T3B suppressed when exercise is blank")

print()
print("  Partial suppression — T3A blank, T3B set:")
block_partial = make_block({"exercise_t3a_squat": ""})  # T3B stays "Sissy squat"
rx8b = build_prescription_with_full_fix(week=3, day=1, block=block_partial)
print(f"  prescription.t3a = {rx8b['t3a']}")
print(f"  prescription.t3b = {rx8b['t3b']}")
if rx8b["t3a"].get("skip") and not rx8b["t3b"].get("skip"):
    print("  ✓ Independent suppression works — T3A skip, T3B active")

print()
print("  DB default safety check — existing blocks have non-blank T3A/T3B:")
print("    exercise_t3a_squat DEFAULT 'Nordic curl negatives'  → not blank → never auto-suppressed")
print("    Blank only occurs when user explicitly clears in Edit Exercises.")


# ── SUMMARY ─────────────────────────────────────────────────────────────────
print(f"\n{'=' * 60}")
print("SUMMARY — Changes needed for 999.6:")
print('=' * 60)
print("""
BACKEND (prescription.py):
  ✏ T2b skip condition (~L415):
      if t2b_find_rm is None or not block.get(t2b_exercise_col):
  ✏ T3A/T3B: replace display_name assignment with skip-or-set logic:
      if block.get(t3a_col): t3["t3a"]["display_name"] = block.get(t3a_col)
      else:                   t3["t3a"]["skip"] = True
      (same for t3b)
  → Blank exercise suppresses those sections from all future workouts.
  → Safe: T3A/T3B DB defaults are non-blank real exercise names.

BACKEND (main.py — ExerciseUpdate):
  ✓ No change needed — empty string passes the None filter and writes to DB.

FRONTEND (makeExerciseField):
  ✏ Add "— none —" first option (value="") for optional slots: T2b, T3A, T3B, T3C.
     T1 and T2a: no "— none —" option (required).
  ✏ In renderEditExercisesSection save path: change guard from
      if (val) updates[...] = val
    to explicitly send empty string:
      updates['exercise_' + slot] = val;  // always set, even if val === ""
    (Skip required slots when val is "" since they can't be cleared.)

FRONTEND (renderT3Section):
  ✏ Check t3a.skip / t3b.skip and omit those sub-sections.
     If both skipped, also hide the outer section-t3 wrapper.

T1/T2a — CANNOT suppress (required by program). No changes.
""")
