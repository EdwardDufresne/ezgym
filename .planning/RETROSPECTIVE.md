# JT2.0 Tracker — Retrospective

## Milestone: v1.0 MVP

**Shipped:** 2026-05-17
**Phases:** 4 | **Plans:** 15 | **Timeline:** 2 days (2026-05-15 → 2026-05-17)

### What Was Built

1. **Prescription Engine** — Full 12-week / 2-block JT2.0 prescription logic in Python FastAPI. All T1/T2a/T3 calculations, block lifecycle endpoints, banker's rounding. 213-test suite (181 unit + 32 integration) covering all 12 weeks, both blocks, all 4 lifts.
2. **Workout Logging PWA** — Vanilla JS single-file SPA with guided T1→T2a→T3 workout flow. Real-time drop-set calculation post-RM, FAB rest timer with drift correction, PR celebration modal. Docker Compose stack with Traefik + CrowdSec labels.
3. **PR Tracking & History** — Automatic all-time and block PRs on every workout. PR Board (4-tab, 8-row), Block Summary (T1+T2a progression), Block History with tap-to-summary navigation.
4. **Offline Resilience** — Versioned service worker (cache-first static assets), FIFO write queue with `apiWrite` wrapper, 10s health polling (visibility-paused), 24h workout draft with blocking recovery modal on app load.

### What Worked

- **Vertical MVP phasing** — each phase was independently runnable and useful. Phase 1 (prescription engine) was testable via API before any UI. Phase 2 added the UI on top of a stable API. No rework.
- **Vanilla JS single-file architecture** — zero build tooling, instant iteration, deployed by file copy. No dependency hell. `index.html` grew large but remained navigable.
- **Exhaustive test suite first** — building 213 tests in Phase 1 before the UI meant the prescription math was rock-solid before any frontend touched it. No prescription bugs in Phases 2-4.
- **YOLO mode** — for a solo personal project, the auto-approve workflow was the right call. No gates, no waiting. Execution was fast.

### What Was Inefficient

- **REQUIREMENTS.md checkboxes not maintained** — in YOLO mode, checkbox maintenance was skipped. All requirements were implemented but only ~17/81 were checked off. Had to reconstruct completion status at milestone close from phase summaries rather than the requirements file.
- **STATE.md frontmatter went stale** — `total_phases: 7` and `percent: 57` in the frontmatter while the body correctly said Phase 4 complete. State file body and frontmatter drifted apart during execution.
- **Dockerfile missing COPY instructions** — `prescription.py`, `blocks.py`, `workouts.py` were added in Phase 1 but not added to the Dockerfile `COPY` list. Caught at milestone close. Image would have failed to start in production.

### Patterns Established

- **Per-request SQLite connection** (`get_connection()`) — no global module-level connection, no ORM, no connection pool. Works perfectly for single-user personal use.
- **`importlib.reload()` for test isolation** — avoids FastAPI `dependency_overrides` complexity; each test gets a fresh database path and reloaded module.
- **Banker's rounding explicit test cases** — test values sourced literally from CONTEXT.md tables, not re-derived by calling the function. Caught float precision edge cases.
- **`apiWrite()` wrapper pattern** — all write operations go through a single function that handles offline queuing transparently. Clean separation from read operations.
- **Versioned service worker** — `jt20-v1` cache name enables clean cache invalidation on next version. `skipWaiting + clients.claim` for immediate activation.

### Key Lessons

1. **Maintain REQUIREMENTS.md checkboxes even in YOLO mode** — or accept that milestone close requires reconstructing status from summaries. The checkbox friction is worth it for traceability.
2. **Dockerfile COPY list is part of "Phase complete"** — a module added to the codebase must be added to its Dockerfile COPY. Make this part of the plan's verification step.
3. **2-day end-to-end for a personal project** — with good planning artifacts and YOLO mode, a complete offline-first PWA with prescription logic, guided UI, PR tracking, and a test suite shipped in 48 hours.
4. **Vertical MVP phases prevent rework** — starting with the prescription engine and stabilizing it before any UI means the API contract never changes under the frontend. Phase ordering matters.

### Cost Observations

- Model mix: balanced profile (Sonnet 4.6 primary)
- Sessions: ~15 sessions across 2 days
- Notable: Planning artifacts (CONTEXT.md, RESEARCH.md, PATTERNS.md per phase) were higher cost but prevented rework. Net positive for a 2-day project.

---

## Cross-Milestone Trends

| Metric | v1.0 |
|--------|------|
| Timeline | 2 days |
| Phases | 4 |
| Plans | 15 |
| Source LOC | ~5,490 |
| Tests | 219 |
| Rework | Low |
| Open bugs at close | 0 |
