# Phase 11: T2a & T3 Prescription Audit — Context

**Gathered:** 2026-05-18
**Status:** Ready for planning

<domain>
## Phase Boundary

Audit T2A_TABLE and T3_TABLE in `api/prescription.py` against the Lefever JT2.0 blog post source, fix any mismatches in rep targets, set counts, and weight percentages, add independent parametrized regression tests that will catch future table edits, and add T3 rep pre-fill UI behavior in the workout screen so users see the week's prescribed rep target before logging.

No DB schema changes. No new API endpoints. Files: `api/prescription.py`, `api/tests/test_prescription.py`, `frontend/index.html` (T3 rep input only).

</domain>

<decisions>
## Implementation Decisions

### Audit Approach
- **D-01:** Clean discovery audit — researcher fetches the Lefever blog post and reads the T2a and T3 tables directly. No pre-known discrepancies. Every value in T2A_TABLE and T3_TABLE is compared against the source.
- **D-02:** Both T2a and T3 tables must be checked. T2a: verify `reps`, `pct`, and `sets` per week. T3: verify `rep_target` and `mrs_count` per week.

### T2a Audit Scope
- **D-03:** Audit all 10 active T2a weeks (1–5, 7–11). Weeks 6 and 12 are confirmed rest weeks (pct=None, already correct) — verify they remain unchanged.
- **D-04:** Both blocks use the same T2a percentage table; TMs are updated at the Block 1→2 transition. Researcher should confirm the blog repeats the same table for Block 2 (not a different scheme).

### T3 Audit Scope
- **D-05:** Audit all 10 active T3 weeks (1–6, 8–11). Weeks 7 and 12 are rest weeks — verify they remain None.
- **D-06:** T3A and T3B currently share one `mrs_count` per week in T3_TABLE. Researcher must verify whether Lefever specifies the same count for both tiers or different. If different, the table structure needs a per-tier split (PRESC-04 and PRESC-05 are separate requirements for this reason).

### Test Structure
- **D-07:** Add a `_T2A_TABLE_REF` hardcoded reference dict in `test_prescription.py` (like `_T1_TABLE_REF`) populated with Lefever values. Add a parametrized test class that asserts each `T2A_TABLE[week]` field matches the reference — any future wrong value fails a named, week-specific test.
- **D-08:** The existing `_T3_TABLE_REF` dict in `test_prescription.py` was derived from `requirements.md`, not directly from Lefever. Researcher must update it if Lefever values differ.
- **D-09:** Do NOT remove or replace the existing circular T2a tests (`TestT2aWeightAllMovementsAllWeeks`). They test calculation correctness; the new `_T2A_TABLE_REF` tests add independent value assertions. Both serve different purposes.

### T3 Rep Pre-fill (UI)
- **D-10:** Pre-fill the reps input for ALL T3 set rows (RM find set + all MRS rows) with the week's `rep_target` from T3_TABLE.
- **D-11:** Focus-clear / blur-restore behavior: on focus → clear the input; on blur → if the user left the field empty (no new value entered), restore the programmed rep target. If the user typed a value, keep it.
- **D-12:** This behavior applies only to T3 rep fields in Phase 11. The same pattern for T1 and T2 pre-filled fields is deferred.

### Claude's Discretion
- Test class naming and parametrize ID format for the new `_T2A_TABLE_REF` tests — follow the existing `_T1_TABLE_REF` / `TestT1PrescriptionAll12Weeks` pattern exactly.
- If T3A/T3B mrs_count must be split into separate table keys, Claude chooses the field names (e.g., `mrs_count_t3a`, `mrs_count_t3b`) consistent with existing naming.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Source of Truth — Lefever Program
- `https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html` — Lefever JT2.0 blog post. **Researcher MUST fetch and read this.** T2a table and T3 table in this post are the ground truth for the audit.

### Prescription Tables (audit targets)
- `api/prescription.py` lines 59–72 — `T2A_TABLE`: current week-by-week reps/pct/sets values to be audited
- `api/prescription.py` lines 84–97 — `T3_TABLE`: current week-by-week rep_target/mrs_count values to be audited
- `api/prescription.py` lines 239–265 — `get_t2a_prescription()`: function that reads T2A_TABLE
- `api/prescription.py` lines 268–284 — `get_t3_prescription()`: function that reads T3_TABLE

### Existing Tests (extend, don't replace)
- `api/tests/test_prescription.py` lines 100–171 — existing T2a tests (circular; do NOT remove)
- `api/tests/test_prescription.py` lines 278–357 — existing T3 tests and `_T3_TABLE_REF` (may need update if Lefever values differ)
- `api/tests/test_prescription.py` lines 180–193 — `_T1_TABLE_REF` pattern to follow for `_T2A_TABLE_REF`

### Original Specification (for comparison context)
- `requirements.md` lines 107–120 — T2a table as originally specified (compare Lefever against this)
- `requirements.md` lines 151–164 — T3 table as originally specified (compare Lefever against this)

### Frontend (T3 UI target)
- `frontend/index.html` — T3 set rows and reps input fields (researcher should locate the T3A/T3B set rendering code to understand where to add focus/blur behavior)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `_T1_TABLE_REF` pattern in `api/tests/test_prescription.py:180` — authoritative reference dict with hardcoded values; `TestT1PrescriptionAll12Weeks` shows the exact parametrize-over-weeks pattern to replicate for T2a.
- `T2A_ROUNDING` dict in `api/prescription.py` — exercise-specific rounding precision; not under audit, leave unchanged.
- Banker's rounding in `calculate_t2a_weight()` — verified and locked; do not alter rounding behavior.

### Established Patterns
- Rest weeks use `None` values in both T2A_TABLE and T3_TABLE — week 6 T2a=rest, week 7 T3=rest. Guard logic already exists in `get_t2a_prescription()` and `get_t3_prescription()`.
- `_T2A_ACTIVE_WEEKS = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]` in test file — reuse for the new parametrized tests.

### Integration Points
- T3 rep pre-fill connects to the frontend T3 set rendering logic. The prescription endpoint already returns `rep_target` from `get_t3_prescription()` — the frontend has the data, it just needs to use it for pre-fill.
- No backend changes required for the T3 UI fix — `rep_target` is already in the API response.

</code_context>

<specifics>
## Specific Ideas

### T3 Rep Field UX
- Exact behavior requested: field displays week's rep target by default. On focus → clear input. On blur → if field is empty, restore the rep target. If the user typed a value, keep it.
- This is a "ghost value" pattern — feels like a pre-fill but clears on interaction. Similar to how placeholder text works, but with a real default that can be restored.

### Test Anchor Pattern
- New `_T2A_TABLE_REF` should follow `_T1_TABLE_REF` exactly: one dict entry per week with all fields, including None values for rest weeks. Test class asserts each field independently per week so failures name the specific week and field.

</specifics>

<deferred>
## Deferred Ideas

- **Global focus-clear/blur-restore for T1 and T2 pre-filled weight/rep fields** — user wants the same pattern across all pre-filled inputs in the workout screen. Captured here; belongs in a separate phase after Phase 11.

</deferred>

---

*Phase: 11-t2a-t3-prescription-audit*
*Context gathered: 2026-05-18*
