# Phase 1: Prescription Engine — Implementation Context

**Phase:** 1 · **Name:** Prescription Engine  
**Goal:** Build the core program logic layer — block initialization, week/day prescription calculation, T2a TM tracking.

**Date:** 2026-05-15  
**Status:** Context captured, ready for research and planning

---

## Domain

Prescription Engine is the backend logic foundation for JT2.0. It delivers:

- Block setup: accept T1 TMs (squat/bench/deadlift/OHP) and T2a starting weights per movement
- Week/day prescription: given week number and block number, calculate T1 RM target, drop set structure (percentage, reps, sets), T2a prescribed weights
- T2a TM tracking: store per-movement TMs, update them at Block 1→2 transition, maintain historical accuracy
- Block progression: advance weeks when all 4 days logged, trigger Block 2 workflow after week 6

No UI in Phase 1. Core API endpoints tested with curl or unit tests. Frontend integration happens in Phase 2.

---

## Canonical References

These are the exact docs downstream agents (researcher, planner) must read before acting:

- `.planning/PROJECT.md` — Project context, core value, builder profile, hosting infrastructure
- `.planning/REQUIREMENTS.md` — Full v1 requirements, including all API endpoints and data model
- `.planning/ROADMAP.md` — Phase structure, success criteria, dependencies between phases
- `requirements.md` (at repo root) — User's original detailed program specification (GZCL periodization, T2a TM rules, RM calculation logic)

---

## Code Context

No existing code in repo yet. Phase 1 creates:

- `api/main.py` — FastAPI application with all endpoints
- `api/requirements.txt` — FastAPI + uvicorn dependencies
- `api/Dockerfile` — Python 3.12 slim image
- `.planning/phases/1-prescription-engine/tests/` — Unit tests for prescription logic

**Key patterns to establish in Phase 1 (used by Phases 2-4):**
- SQLite schema design (single `sqlite3.connect()` in main.py, no ORM)
- API response structure (JSON with clear field names, ISO 8601 timestamps)
- Error codes (4xx for client errors, 5xx for server)

---

## Locked Decisions

### T2a Weight Calculation

**Decision:** Use a single centralized function for T2a weight calculation.

**Implementation detail:** 
```python
def calculate_t2a_weight(tm: float, percentage: float, rounding_precision: float) -> float:
    """Calculate T2a weight: tm * percentage, rounded to nearest rounding_precision.
    
    Args:
        tm: Training max (per hand for DB, total bar for barbell)
        percentage: Week percentage (0.50, 0.60, etc)
        rounding_precision: 5.0 for barbell (RDL), 2.5 for per-hand DB
    
    Returns: Calculated weight rounded to nearest even.
    """
    calculated = tm * percentage
    # Round to nearest even (banker's rounding)
    return round(calculated / rounding_precision) * rounding_precision
```

**Rounding tie-breaking:** Round to nearest even (e.g., 137.5 → 140, 142.5 → 140). This is standard Python `round()` behavior.

**Why:** Single function keeps logic centralized and testable. Banker's rounding is predictable and matches Python stdlib.

### Block 2 Transition Workflow

**Decision:** Frontend-triggered, single API call with T2a TMs included.

**Workflow:**
1. Frontend detects week 6 complete (all 4 days logged)
2. Frontend displays block summary screen
3. User enters updated T2a TMs per movement (reference: Block 1 week 5 prescribed weights)
4. User clicks "Start Block 2"
5. Frontend calls: `PUT /blocks/{id}/transition-to-block-2` with request body:
   ```json
   {
     "t2a_tm_rdl": 295,
     "t2a_tm_bss": 75,
     "t2a_tm_db_bench": 60,
     "t2a_tm_db_ohp": 45
   }
   ```
6. Backend atomically:
   - Updates block.block_number = 2
   - Updates block.current_week = 7
   - Updates all T2a TM fields
   - Resets "days logged this week" counter
7. Response includes: new block state, week 7 prescription (ready to display immediately)

**Why:** Atomic operation reduces error recovery complexity. Single round-trip includes both state transitions and immediate prescription data needed for week 7 workout screen.

### Error Handling & Validation

**Decision 1 — Duplicate day logging:**  
Allow overwrite, but prompt user first (frontend responsibility).

**Behavior:**
- If user taps "Day 3" and Day 3 already logged this week, show confirmation dialog: "You already logged Day 3 this week. Start again?"
  - "Cancel" → stay on home screen
  - "Confirm" → load existing workout draft or start fresh (depends on Phase 4 draft recovery)
- No API-level rejection; API happily overwrites when POST /workouts includes `workout_id` (update) vs omitting it (create)

**Decision 2 — RM weight validation:**  
Trust user input completely. No API validation of RM reasonableness.

**Rationale:** Bad days happen, deloads happen, form changes happen. Forcing validation would frustrate the solo user.

**Decision 3 — Day order:**  
Flexible. User can log any day, any order.

**Rationale:** Gym schedule varies week to week. Forcing sequential order is unnecessary friction.

**Decision 4 — T2a exercise swapping mid-block:**  
Not covered in Phase 1 (out of scope). T2a exercises are locked when block starts. Future phase or manual DB edit if needed.

---

## Open Questions for Research

Researcher should investigate and report back:

1. **SQLite concurrency handling** — Phase 1 assumes single-user (personal server), but how should `sqlite3` connection pooling work with FastAPI? WAL mode needed?

2. **API testing strategy** — How to test the complex prescription logic (all 12 weeks, both blocks, all lifts)? Unit tests cover calculation; should Phase 1 include integration tests for full workout flow?

3. **Performance of T2a calculation at scale** — If user logs 5 years of workouts (260 blocks), how fast is the `/prescription/{week}/{day}` endpoint? Any indexing needed on blocks table?

---

## Deferred Ideas (Not Phase 1)

These came up during discussion but belong in later phases:

- **API response shape optimization** — Discussed but deferred; planner can optimize based on Phase 2's frontend needs
- **RM strength trending** — User mentioned potentially wanting graphs; logged as v2 backlog (phase 3+)

---

## Summary for Downstream Agents

**Researcher:** Focus on SQLite connection handling with FastAPI, testing strategy for complex prescription logic, performance baseline for T2a calculations.

**Planner:** T2a calculation is centralized. Block 2 transition is frontend-triggered, single atomic call. Error handling is permissive (overwrite + flexible day order, no RM validation). Design the API with these constraints in mind.

---

*Last updated: 2026-05-15 — Phase 1 context captured*
