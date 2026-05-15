# Phase 1: Prescription Engine — Discussion Log

**Phase:** 1 · **Date:** 2026-05-15 · **Participants:** Edward (user), Claude (assistant)

---

## Areas Discussed

### 1. T2a Rounding & Calculation

**Gray area:** How should T2a weight calculations be structured and rounded?

**Options presented:**
- Structure: Single centralized function vs. per-movement functions
- Rounding tie-break: Always up vs. Always down vs. Round to nearest even

**User selections:**
- Structure: **Single centralized function** (easier testing, clear logic)
- Rounding: **Round to nearest even** (standard Python behavior, predictable)

**Rationale:**
- Centralized function keeps logic in one place, reduces duplication, easier to unit test
- Banker's rounding (nearest even) is standard and matches Python's built-in `round()`, which is already predictable for fitness tracking

**Implementation note:** Created `calculate_t2a_weight(tm, percentage, rounding_precision)` function signature in CONTEXT.md.

---

### 2. Block Transition Logic (Block 1 → Block 2)

**Gray area:** When and how does the transition from Block 1 to Block 2 happen?

**Options presented:**
- Trigger: Frontend-triggered (user clicks button) vs. Auto on week 7 (backend auto-detects)
- T2a TM updates: Same API call vs. Separate API call

**User selections:**
- Trigger: **Frontend-triggered** (user explicit control, summary screen workflow)
- Updates: **Same API call** (atomic operation, less error recovery needed)

**Rationale:**
- Frontend-triggered gives clear user control; block summary screen is a natural stopping point
- Single API call for both state transition and T2a TM updates reduces round-trips and error scenarios
- Atomic operation ensures consistency

**Implementation note:** Designed `PUT /blocks/{id}/transition-to-block-2` endpoint with T2a TM JSON payload.

---

### 3. Error Handling & Validation

**Gray area:** How permissive should the API be about workout logging errors and edge cases?

**Options presented:**
- Duplicate logging: Reject (409) vs. Allow overwrite
- RM validation: Strict (reject unreasonable RMs) vs. Trust user input
- Day order: Enforce sequential vs. Allow flexible order

**User selections:**
- Duplicate: **Allow overwrite, with frontend confirmation dialog** (user can restart day if needed)
- RM validation: **Trust user input** (bad days, deloads, form changes happen)
- Day order: **Flexible** (gym schedule varies, no enforced order)

**Rationale:**
- Solo user should not be frustrated by validation. Trust the user to know their own training.
- Confirmation dialog happens at frontend (UX), not API (logic).
- Flexible day order matches real-world gym flexibility.

**Implementation note:** API accepts overwrites; frontend responsible for confirmation UX.

---

## Deferred Ideas

- **API response shape optimization** — Not discussed in detail; planner can optimize after seeing Phase 2 frontend needs
- **RM strength trending** — User mentioned wanting graphs; noted in v2 backlog, not Phase 1

---

## Outstanding Questions for Research

1. SQLite connection handling with FastAPI (WAL mode? Pooling?)
2. Testing strategy for complex 12-week prescription logic
3. Performance baseline: is T2a calculation fast at scale (5+ years of workouts)?

---

## Next Steps

→ Run `/gsd:plan-phase 1` to create detailed PLAN.md with task breakdown

---

*Log generated: 2026-05-15*
