# JT2.0 Tracker — Self-Hosted Workout Logging PWA

## What This Is

A self-hosted Progressive Web App for tracking workouts on Cody Lefever's Jacked & Tan 2.0 (GZCL) strength training program, adapted for a home garage gym setup. Single user. Data persisted server-side in SQLite. Works identically across devices (desktop, mobile, PWA install). Offline-resilient: service worker + write queue + draft recovery ensure no data loss under poor connectivity.

The program spans 12 weeks across two 6-week blocks. Each block contains 4 training days per week (squat, bench, deadlift, OHP), each with:
- **T1**: Main lift with free-form work-up sets (bar to RM attempt, starred to mark RM), then drop/working sets (TM-based Block 1, RM-based Block 2). Week 6 is a full T1/T2a skip (rest week).
- **T2a**: Secondary movement with per-movement training max and TM-based percentages (distinct Block 1 and Block 2 progressions per Lefever source)
- **T3A/B**: Accessory work with max-rep-set structure; rep targets pre-filled as ghost values from prescription

**Source:** https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html

## Core Value

**Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.**

User logs sets, app calculates prescribed weights, tracks PRs automatically. Works offline if server unavailable. Resumes seamlessly when reconnected.

## Current State (v1.3 shipped — 2026-06-12)

- **Codebase:** ~6,100 LOC (Python FastAPI API + vanilla JS/HTML frontend + externalized app.js)
- **Tests:** 333+ parametrized pytest cases (endpoints + prescription logic + session_rpe validation)
- **Hosting:** EZServer (home) → VPS Traefik → lift.dufresne.fun
- **Status:** v1.3 Analytics & Resilience shipped — 1RM estimator, strength progression chart, workout notes/RPE, tonnage tracking, offline resume. Planning v2.0.

## Context

### Hosting & Infrastructure

| Layer | Technology | Notes |
|-------|-----------|-------|
| Hosting | EZServer (home) + VPS (reverse proxy) | Traefik for routing, CrowdSec for security |
| Domain | lift.dufresne.fun | Resolves internally via OPNsense + AdGuard Home, externally via VPS |
| Container | Docker + docker-compose | Two services: nginx (frontend) + FastAPI (API) |
| Database | SQLite | Single file, WAL mode, FK enforcement |
| Auth | HTTP Basic Auth | Via Traefik middleware |
| Frontend | Vanilla HTML/CSS/JS | No build step, single `index.html` |
| API | Python FastAPI | SQLite via stdlib, no ORM |
| PWA | Service worker (jt20-v1) | Cache-first static, write queue for offline |

### Builder Context

- Solo builder (DevOps/Product/Design background, not traditional developer)
- Personal use only (single user)
- Vertical MVP approach (end-to-end user capabilities per phase)

## Requirements

### Validated (v1.0)

- ✓ T1 rep-max attempts with prescribed drop sets (TM-based Block 1, RM-based Block 2) — v1.0
- ✓ T2a secondary movements with per-movement TM and week-by-week percentage progression — v1.0
- ✓ T3 accessory work with max-rep-set structure — v1.0
- ✓ Block 1→2 transition with T2a TM updates and drop-set basis switch — v1.0
- ✓ 12-week block completion and new block initialization — v1.0
- ✓ PR tracking (all-time, block, weekly) — v1.0
- ✓ Start new block with T1 TMs and T2a starting weights — v1.0
- ✓ Log workouts with all set data (warmup, RM, drop sets, T2a, T3) — v1.0
- ✓ View current week/day prescription before workout — v1.0
- ✓ Resume interrupted workout from localStorage (24h window) — v1.0
- ✓ View PR history by lift and rep target — v1.0
- ✓ View block summaries and progression — v1.0
- ✓ Service worker caching for offline app shell — v1.0
- ✓ Offline write queue with automatic retry on reconnect — v1.0
- ✓ Active workout draft in localStorage with 24h recovery window — v1.0
- ✓ Graceful offline state (no crashes, visible connection status) — v1.0
- ✓ Workout screen with guided section flow — v1.0
- ✓ Mobile-first responsive layout — v1.0
- ✓ Large tap targets and high contrast for garage gym use — v1.0
- ✓ PR celebration screen on new PRs — v1.0
- ✓ Block history and PR board screens — v1.0
- ✓ Settings screen with TM editing — v1.0

### Validated (v1.3)

- ✓ 1RM estimator — Epley-formula cards on PR Board; estimated 1RM from RM attempts, live update on completion — Phase 24
- ✓ Strength progression chart — rep-target pill tabs + Chart.js weight-over-time chart on PR Board — Phase 25
- ✓ Session RPE (1–10 tap row, toggle select/deselect, persisted to DB) — Phase 26
- ✓ Per-workout notes (textarea, draft restore, persisted to DB) — Phase 26
- ✓ Block History shows "RPE N" when session RPE recorded — Phase 26
- ✓ Workout Detail shows notes and RPE above set list — Phase 26
- ✓ Orphaned per-set RPE inputs removed from T1/T2a rows — Phase 26
- ✓ Per-workout tonnage computed server-side (SQL JOIN across t1_sets, t2a_sets, t3_sets; COALESCE-summed) — Phase 28
- ✓ Block History cards display "Tonnage · N,NNN lbs" when session tonnage > 0 — Phase 28
- ✓ Offline workout resume — write-queue post-submit, "Workout Pending Sync" draft modal, flush on reconnect with success toast — Phase 29
- ✓ handleSaveT1TMs consumes server response body (response.json()); falls back to local payload offline — Phase 30
- ✓ T1TmUpdate Pydantic model enforces int fields (rejects fractional TMs at API boundary) — Phase 30
- ✓ t2b_payload exercise field sends column value not column key — Phase 30
- ✓ Inline JS externalized to frontend/app.js; CSP script-src no longer needs unsafe-inline — Phase 30
- ✓ Docker healthcheck urlopen timeout=5 prevents indefinite blocking — Phase 30
- ✓ Set add/remove no longer unchecks completed set checkmarks — Phase 31
- ✓ T1 work-up and T2a reps fields ghost-fill prescribed rep target; saved values take precedence — Phase 32

### Validated (v1.1)

- ✓ Timer consolidation — T3 embedded timer removed, per-set [✓] complete button with auto-start FAB, delete buttons standardized — Phase 5
- ✓ Home screen dynamic day labels — two-line day buttons, dynamic TM labels, Week N of 12 header, rest-week callout — Phase 6
- ✓ Cycle/block/week restart with history preserved — week rewind, block restart, full-cycle restart; per-set edit/delete with PR recalculation — Phase 7
- ✓ Block lifecycle controls — Restart Training Block flow (new TMs), advance-week auto-modal, per-section + Add Set button — Phase 8
- ✓ T1 Work-Up Flow — free-form work-up section with star-RM toggle replaces 3-section UI; week 6 T1/T2a full skip — Phase 9
- ✓ Settings program blurb — About J&T 2.0 static section with program description and Lefever source link — Phase 10
- ✓ T2a prescription accuracy — T2A_TABLE Block 2 weeks 7–11 corrected to Lefever Block 2 values; parametrized regression tests — Phase 11
- ✓ T3 prescription accuracy — T3A/B set counts verified correct; ghost-value rep pre-fill in workout UI — Phase 11
- ✓ T1 drop set accuracy — T1_TABLE drop set counts verified correct; parametrized regression tests — Phase 12
- ✓ All prescription tables locked in regression test suites (233 tests) — Phases 11–12

### Active (v2.0 candidates)

- [ ] T2 TM Auto-Suggestion at Block Transition — pre-fill next block TMs based on performance (deferred from v1.3)
- [ ] Weight tracking (body weight, plate combinations)
- [ ] Data exports (CSV, JSON)
- [ ] Exercise swap UI (personalize lift selection per day)
- [ ] Settings: save T1 Training Max during active block (PUT endpoint)

### Out of Scope

- Multi-user support — personal use only
- Push notifications — polling-based offline detection is sufficient
- Export/backup UI — SQLite file directly accessible on server
- 5th training day — JT2.0 is 4-day
- Additional strength curves / reporting beyond progression chart — basic chart shipped in v1.3, deeper analytics deferred

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Vertical MVP structure | Solo builder, shipping working feature faster | All 4 v1.0 phases independently shippable and used ✓ Good |
| No build step (vanilla JS) | Simpler deployment, faster iteration, lower dependency count | Single `index.html`, no CI/CD needed ✓ Good |
| SQLite + no ORM | Personal use (no concurrency), simple data model | Direct Python stdlib sqlite3, no migrations ✓ Good |
| Offline-first in v1 | Garage gym = poor connectivity | Write queue + draft recovery built in, not deferred ✓ Good |
| FastAPI over Flask | Async support, built-in OpenAPI docs | Cleaner code, easier testing, faster iteration ✓ Good |
| Banker's rounding for T2a | Matches Lefever's program tables exactly | Verified with 181-test parametrized suite ✓ Good |
| Service worker cache-first | Static assets cached, API always fresh | No stale data bugs; SW does not cache API responses ✓ Good |
| Write queue + health polling | Reliable reconnect detection | 10s poll via /api/v1/health — simple and sufficient ✓ Good |
| JWT auth deferred | Traefik Basic Auth covers single-user case | No auth code in app; revisit if multi-user added — Pending |
| Settings "Save TM" informational | No PUT TM endpoint during active block | Minor UX gap; TMs updated via Block 1→2 transition flow ⚠️ Revisit |
| Star toggle for RM attempt | Simpler than a separate section; any row can be the RM | Works well in practice; drop section updates live as star moves ✓ Good |
| `set_type: 'work_up'` for pre-RM sets | Preserves historical 'warmup'/'rm_attempt' in DB; clean migration path | No migration needed; old data reads correctly ✓ Good |
| `VALID_SET_TYPES` allowlist in API | Input validation at system boundary | Prevents injection of arbitrary set_type values ✓ Good |
| Parametrized table reference dicts | Circular tests can't catch table errors; reference dict catches them | `_T2A_TABLE_REF`, `_T1_SETS_REF` pattern locks in correctness ✓ Good |
| Client-side T1/T2A table constants | Advance-week preview needs local calculation | Must be kept in sync with prescription.py manually — ⚠️ Revisit if tables change |
| Chart.js via CDN (progression chart) | No build step; CDN avoids bundling complexity | Loaded from cdnjs; works offline only if cached — acceptable for single-user home use ✓ Good |
| applyGhostRepBehavior for T1/T2a pre-fill | DRY: same ghost-fill pattern used for T3A/B rep pre-fill already exists | Consistent UX; else-if branch ensures saved values override ghost ✓ Good |
| Offline workout queuing (write-queue post-submit) | Garage gym = unreliable connectivity at workout completion | Distinguishes "pending sync" modal from "resume workout" modal; flush on reconnect ✓ Good |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition:**
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

---

*Last updated: 2026-06-12 after v1.3 milestone (Analytics & Resilience)*
