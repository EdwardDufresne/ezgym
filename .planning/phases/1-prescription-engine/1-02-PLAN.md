---
phase: 1-prescription-engine
plan: 02
type: execute
wave: 2
depends_on: ["1-01"]
files_modified:
  - api/prescription.py
autonomous: true
requirements: [PROG-02, PROG-03, PROG-04, PROG-05, PROG-06, PROG-07, PROG-09]
must_haves:
  truths:
    - "calculate_t2a_weight returns TM x percentage rounded to the precision with banker's rounding"
    - "Given any week 1-12, the prescription module returns the correct T1 RM target, drop-set basis, percentage, reps, and set count"
    - "Drop-set basis is 'tm' for weeks 1-5 and 'rm' for weeks 7-11; weeks 6 and 12 have no drop sets"
    - "Per-movement T2a weights are returned per week using the per-movement TM and that week's percentage"
    - "T3 rep targets and MRS counts are returned per week, with Nordic curl flagged as unprescribed"
  artifacts:
    - path: api/prescription.py
      provides: "Pure prescription calculation functions and program constant tables"
      min_lines: 120
      contains: "def calculate_t2a_weight"
  key_links:
    - from: api/prescription.py
      to: "T1_TABLE / T2A_TABLE / T3_TABLE constants"
      via: "module-level dicts keyed by week number"
      pattern: "T1_TABLE|T2A_TABLE"
---

<objective>
Build the pure prescription calculation layer: the program constant tables (T1/T2a/T3 by
week), the centralized `calculate_t2a_weight()` function, and the functions that assemble
a full week/day prescription. No database access, no FastAPI — pure, deterministic,
unit-testable Python. This module is the heart of the Prescription Engine.

Purpose: Centralize all JT2.0 program rules in one tested module so endpoints (plan 03/04)
and the test suite (plan 04) consume a single source of truth. CONTEXT.md locks
`calculate_t2a_weight` as a single centralized function with banker's rounding.
Output: `api/prescription.py` — program tables and calculation functions, zero side effects.
</objective>

<execution_context>
@$HOME/.claude/get-shit-done/workflows/execute-plan.md
@$HOME/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@.planning/ROADMAP.md
@.planning/REQUIREMENTS.md
@requirements.md
@.planning/phases/1-prescription-engine/1-CONTEXT.md
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Build program constant tables and calculate_t2a_weight</name>
  <files>api/prescription.py</files>
  <read_first>
    - requirements.md (lines 66-172: T1 prescription by week table, T2a TM percentage table, T3 prescription by week table, garage-adapted exercise selection)
    - .planning/phases/1-prescription-engine/1-CONTEXT.md (lines 53-77: T2a Weight Calculation locked decision — exact function signature and banker's rounding rule)
  </read_first>
  <behavior>
    - calculate_t2a_weight(275, 0.70, 5.0) returns 195.0 (192.5 rounds to nearest even -> 195 is wrong; verify: round(192.5/5)*5 = round(38.5)*5 = 38*5 = 190.0). Expected: 190.0
    - calculate_t2a_weight(295, 0.50, 5.0) returns 145.0 (147.5 -> round(29.5)*5 = 30*5 = 150.0). Expected: 150.0
    - calculate_t2a_weight(60, 0.60, 2.5) returns 35.0 (36.0 -> round(14.4)*2.5 = 14*2.5 = 35.0)
    - calculate_t2a_weight(75, 0.80, 2.5) returns 60.0 (60.0 -> round(24.0)*2.5 = 60.0)
    - T1_TABLE[6] has drop_set_pct = None and find_rm = 1 (week 6 is a 1RM with no drops)
    - T1_TABLE[7] has drop_set_basis = "rm", find_rm = 6, drop_set_pct = 0.85, reps_per_set = 3, sets = 5
    - T2A_TABLE[5] has pct = 0.80, reps = 2, sets = 7
    - T2A_TABLE[6] is a rest week (pct = None)
    - T3_TABLE[1] has rep_target = 20, mrs_count = 3
    - T3_TABLE[7] is a rest week
  </behavior>
  <action>
    Write `api/prescription.py`. Define module-level constant tables keyed by week number
    (1-12), copying values VERBATIM from requirements.md:

    `T1_TABLE`: dict {week -> {find_rm, drop_set_basis, drop_set_pct, reps_per_set, sets}}
    from the table at requirements.md lines 70-81. drop_set_basis is "tm" weeks 1-5,
    "rm" weeks 7-11, None weeks 6 and 12. drop_set_pct values: wk1 0.70, wk2 0.75, wk3 0.80,
    wk4 0.825, wk5 0.85, wk6 None, wk7 0.85, wk8 0.85, wk9 0.85, wk10 0.90, wk11 0.90,
    wk12 None. The `+` on sets means the last drop set is AMRAP — store a boolean
    `last_set_amrap: True` whenever sets is present (satisfies PROG-04).

    `T2A_TABLE`: dict {week -> {reps, pct, sets}} from requirements.md lines 109-120.
    Weeks 6 and 12 are rest weeks (pct None). pct values: wk1 0.50, wk2 0.60, wk3 0.70,
    wk4 0.75, wk5 0.80, then 7-11 mirror 1-5.

    `T3_TABLE`: dict {week -> {rep_target, mrs_count}} from requirements.md lines 151-164.
    Weeks 7 and 12 are rest weeks. mrs_count is 3 for all active weeks.

    `DAY_EXERCISES`: dict {day(1-4) -> {lift, t1_name, t2a_exercise, t2a_unit, t3a, t3b}}
    from requirements.md lines 174-210. Day 1 squat (t2a rdl, total bar, t3a nordic),
    Day 2 bench (t2a db_bench per hand, t3a tricep pushdown), Day 3 deadlift (t2a bss per
    hand, t3a lat raise), Day 4 ohp (t2a db_ohp per hand, t3a face pull). Nordic curl on
    day 1 t3a must carry a flag `prescribed: False` (PROG-07 — reps + quality only).

    `T2A_ROUNDING`: dict mapping each t2a exercise to its rounding precision — 5.0 for
    `rdl` (barbell), 2.5 for `bss`/`db_bench`/`db_ohp` (per-hand DB).

    Implement `calculate_t2a_weight(tm: float, percentage: float, rounding_precision: float)
    -> float` EXACTLY as the CONTEXT.md locked signature: `calculated = tm * percentage;
    return round(calculated / rounding_precision) * rounding_precision`. Python's built-in
    `round()` already does banker's rounding (round-half-to-even) — do not import Decimal,
    do not reimplement rounding. Add the docstring from CONTEXT.md lines 60-69.
  </behavior_note>
  <verify>
    <automated>cd api && python3 -c "import prescription as p; assert p.calculate_t2a_weight(275,0.70,5.0)==190.0; assert p.calculate_t2a_weight(295,0.50,5.0)==150.0; assert p.calculate_t2a_weight(60,0.60,2.5)==35.0; assert p.T1_TABLE[7]['drop_set_basis']=='rm'; assert p.T1_TABLE[6]['drop_set_pct'] is None; assert p.T2A_TABLE[5]['sets']==7; assert p.T3_TABLE[1]['rep_target']==20; print('OK')"</automated>
  </verify>
  <acceptance_criteria>
    - `api/prescription.py` defines `T1_TABLE`, `T2A_TABLE`, `T3_TABLE`, `DAY_EXERCISES`, `T2A_ROUNDING`
    - All 12 weeks present in T1_TABLE/T2A_TABLE/T3_TABLE with values matching requirements.md
    - `calculate_t2a_weight` exists with the exact CONTEXT.md signature and uses stdlib `round()`
    - Verify command passes with no assertion error
    - Nordic curl entry on day 1 t3a carries `prescribed: False`
  </acceptance_criteria>
  <done>Program tables encode the full JT2.0 schedule; calculate_t2a_weight produces banker's-rounded weights.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 2: Build prescription assembly functions</name>
  <files>api/prescription.py</files>
  <read_first>
    - api/prescription.py (the tables and calculate_t2a_weight from Task 1)
    - requirements.md (lines 370-395: GET /prescription behavior contract, what the endpoint must return; lines 412-470: workout screen section breakdown)
    - .planning/REQUIREMENTS.md (PROG-02, PROG-03, PROG-05, PROG-06, PROG-09, API-15)
  </read_first>
  <behavior>
    - get_t1_prescription(week=1) returns {find_rm:10, drop_set_basis:"tm", drop_set_pct:0.70, reps_per_set:6, sets:3, last_set_amrap:True}
    - get_t1_prescription(week=6) returns find_rm:1 and drop sets absent/None (no drops on 1RM weeks)
    - get_t2a_prescription(week=3, t2a_tm=295, exercise="rdl") returns weight calculated via calculate_t2a_weight(295,0.70,5.0)=205.0, reps:6, sets:4
    - get_t2a_prescription(week=6, ...) returns a rest-week marker (None/rest), not a weight
    - get_t3_prescription(week=1, day=1) for t3a returns nordic with prescribed:False; t3b returns sissy squat rep_target:20
    - build_prescription(week=2, day=2, block) returns a dict with t1, t2a, t3a, t3b keys; t1.lift == "bench"
    - For a Block 2 week (week>=7), build_prescription's t1 drop_set_basis is "rm" (PROG-09 basis switch)
  </behavior>
  <action>
    Extend `api/prescription.py` with the assembly functions that endpoints will call.
    All functions are pure — they accept primitives or a block dict, never touch the DB.

    `get_t1_prescription(week: int) -> dict`: looks up T1_TABLE[week], returns the T1
    prescription. For weeks 6/12 (1RM weeks) omit drop-set fields or set them None.
    Satisfies PROG-02. The drop-set BASIS (tm vs rm) is included so the frontend knows
    which value to multiply (PROG-03/PROG-09 — frontend does the Block 2 real-time math
    per CONTEXT.md, the server only states the basis and percentage).

    `get_t2a_prescription(week: int, t2a_tm: float, exercise: str) -> dict`: looks up
    T2A_TABLE[week]; if rest week return `{"rest": True}`. Otherwise compute weight via
    `calculate_t2a_weight(t2a_tm, T2A_TABLE[week]["pct"], T2A_ROUNDING[exercise])` and
    return `{weight, reps, sets, pct, tm_used: t2a_tm}`. Satisfies PROG-05. `tm_used` and
    `pct` are returned so the workout-logging endpoint can persist them for historical
    accuracy (requirements.md t2a_sets columns).

    `get_t3_prescription(week: int, day: int) -> dict`: returns t3a and t3b prescriptions
    from T3_TABLE and DAY_EXERCISES. For day 1 t3a (Nordic), return
    `{exercise, prescribed: False, structure: "negatives+quality"}` with no rep target.
    All other T3 entries get `{exercise, rep_target, mrs_count}`. Satisfies PROG-06/PROG-07.

    `build_prescription(week: int, day: int, block: dict) -> dict`: the top-level assembler.
    `block` is a dict-like row with t1 TMs and t2a TMs. Resolve the day's lift and exercises
    from DAY_EXERCISES, then assemble: `t1` (from get_t1_prescription, plus t1_name and the
    correct TM from block by lift), `t2a` (from get_t2a_prescription using the block's
    matching t2a TM field — t2a_tm_rdl/t2a_tm_bss/t2a_tm_db_bench/t2a_tm_db_ohp), and
    `t3a`/`t3b`. Also compute and include T1 warm-up sets (40%x5, 55%x3, 70%x1 of the T1 TM,
    rounded to nearest 5 via `calculate_t2a_weight(tm, pct, 5.0)`) — requirements.md lines
    414-419. The function is the core of API-15; the endpoint in plan 04 wraps it and adds
    DB-sourced PR data.

    Do NOT add PR/rep-max lookups here — those require DB access and belong to plan 04's
    endpoint wrapper. Keep this module DB-free.
  </action>
  <verify>
    <automated>cd api && python3 -c "import prescription as p; t1=p.get_t1_prescription(1); assert t1['find_rm']==10 and t1['drop_set_pct']==0.70; t2=p.get_t2a_prescription(3,295,'rdl'); assert t2['weight']==205.0, t2; assert p.get_t2a_prescription(6,295,'rdl').get('rest'); blk={'tm_squat':315,'tm_bench':225,'tm_deadlift':405,'tm_ohp':155,'t2a_tm_rdl':295,'t2a_tm_bss':75,'t2a_tm_db_bench':60,'t2a_tm_db_ohp':45}; pr=p.build_prescription(8,2,blk); assert pr['t1']['drop_set_basis']=='rm', pr['t1']; assert 't2a' in pr and 't3a' in pr and 't3b' in pr; print('OK')"</automated>
  </verify>
  <acceptance_criteria>
    - `prescription.py` exposes `get_t1_prescription`, `get_t2a_prescription`, `get_t3_prescription`, `build_prescription`
    - `build_prescription` returns a dict with `t1`, `t2a`, `t3a`, `t3b` keys plus T1 warm-up sets
    - Block 2 weeks (7-12) produce `drop_set_basis == "rm"`; Block 1 weeks produce `"tm"`
    - Rest weeks (6/12 for T2a) return a rest marker, not a weight
    - All functions are pure (no `sqlite3`, no `import db`)
    - Verify command passes
  </acceptance_criteria>
  <done>Assembly functions produce a complete week/day prescription from a block dict, with no DB dependency.</done>
</task>

</tasks>

<verification>
- `cd api && python3 -c "import prescription"` imports with no error
- `calculate_t2a_weight` produces banker's-rounded values for barbell (5.0) and DB (2.5) precision
- `build_prescription` returns a complete structured prescription for any week 1-12 / day 1-4
- Block 2 basis switch (tm -> rm) verified via week 8 prescription
- Module contains no `sqlite3` or `db` import (purity check)
</verification>

<success_criteria>
- All JT2.0 program tables encoded verbatim from requirements.md
- Centralized `calculate_t2a_weight` matches CONTEXT.md locked signature exactly
- Prescription assembly is pure and deterministic — ready for unit testing in plan 04
- PROG-02/03/04/05/06/07/09 logic implemented in this module
</success_criteria>

<output>
Create `.planning/phases/1-prescription-engine/1-02-SUMMARY.md` when done
</output>
