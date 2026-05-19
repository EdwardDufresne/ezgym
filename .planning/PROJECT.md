# JT2.0 Tracker — Self-Hosted Workout Logging PWA

## What This Is

A self-hosted Progressive Web App for tracking workouts on Cody Lefever's Jacked & Tan 2.0 (GZCL) strength training program, adapted for a home garage gym setup. Single user. Data persisted server-side in SQLite. Works identically across devices (desktop, mobile, PWA install). Offline-resilient: service worker + write queue + draft recovery ensure no data loss under poor connectivity.

The program spans 12 weeks across two 6-week blocks. Each block contains 4 training days per week (squat, bench, deadlift, OHP), each with:
- **T1**: Main lift with rep-max attempts and drop sets (TM-based Block 1, RM-based Block 2)
- **T2a**: Secondary movement with per-movement training max and TM-based percentages
- **T3A/B**: Accessory work with max-rep-set structure

**Source:** https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html

## Core Value

**Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.**

User logs sets, app calculates prescribed weights, tracks PRs automatically. Works offline if server unavailable. Resumes seamlessly when reconnected.

## Current Milestone: v1.1 Program Scheme Alignment

**Goal:** Audit the app's prescription tables against the original Lefever JT2.0 source and fix any mismatches in rep targets, set counts, and weight percentages.

**Target features:**
- T2a audit & fix — set counts, rep targets, and weight percentages per week vs. the blog post source
- T3 audit & fix — verify T3A/B max-rep set counts per week
- T1 drop set audit & fix — verify T1_TABLE drop set counts per week

## Current State (post-v1.0 — Phases 5–10 complete, 2026-05-19)

- **Codebase:** ~6,760 LOC (Python FastAPI API + vanilla JS/HTML frontend)
- **Tests:** 93-function pytest suite (endpoints + prescription logic)
- **Hosting:** EZServer (home) → VPS Traefik → lift.dufresne.fun
- **Status:** v1.0 shipped; phases 5–10 delivered workout UI polish, dynamic home screen, restart/history management, block lifecycle controls, T1 work-up flow redesign, and settings program blurb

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

### Validated (post-v1.0)

- ✓ Timer consolidation — T3 embedded timer removed, per-set [✓] complete button with auto-start FAB, delete buttons standardized — Phase 5
- ✓ Home screen dynamic day labels — two-line day buttons, dynamic TM labels, Week N of 12 header, rest-week callout — Phase 6
- ✓ Cycle/block/week restart with history preserved — week rewind, block restart, full-cycle restart; per-set edit/delete with PR recalculation — Phase 7
- ✓ Block lifecycle controls — Restart Training Block flow (new TMs), advance-week auto-modal, per-section + Add Set button — Phase 8

### Active (v1.1 — Program Scheme Alignment)

- [ ] Audit T2a set counts, rep targets, and weight percentages against Lefever source — v1.1
- [ ] Audit T3A/B max-rep set counts per week against Lefever source — v1.1
- [ ] Audit T1_TABLE drop set counts per week against Lefever source — v1.1
- [ ] Fix any prescription.py mismatches and update tests — v1.1

### Active (v2.0 candidates)

- [ ] Weight tracking (body weight, plate combinations)
- [ ] Graphs/charts/reports (strength curves, volume progression)
- [ ] Data exports (CSV, JSON)
- [ ] Exercise swap UI (personalize lift selection per day)
- [ ] Settings: save T1 Training Max during active block (PUT endpoint)

### Out of Scope

- Multi-user support — personal use only
- Push notifications — polling-based offline detection is sufficient
- Export/backup UI — SQLite file directly accessible on server
- 5th training day — JT2.0 is 4-day

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Vertical MVP structure | Solo builder, shipping working feature faster | All 4 phases independently shippable and used ✓ Good |
| No build step (vanilla JS) | Simpler deployment, faster iteration, lower dependency count | Single `index.html`, no CI/CD needed ✓ Good |
| SQLite + no ORM | Personal use (no concurrency), simple data model | Direct Python stdlib sqlite3, no migrations ✓ Good |
| Offline-first in v1 | Garage gym = poor connectivity | Write queue + draft recovery built in, not deferred ✓ Good |
| FastAPI over Flask | Async support, built-in OpenAPI docs | Cleaner code, easier testing, faster iteration ✓ Good |
| Banker's rounding for T2a | Matches Lefever's program tables exactly | Verified with 181-test parametrized suite ✓ Good |
| Service worker cache-first | Static assets cached, API always fresh | No stale data bugs; SW does not cache API responses ✓ Good |
| Write queue + health polling | Reliable reconnect detection | 10s poll via /api/v1/health — simple and sufficient ✓ Good |
| JWT auth deferred | Traefik Basic Auth covers single-user case | No auth code in app; revisit if multi-user added — Pending |
| Settings "Save TM" informational | No PUT TM endpoint during active block | Minor UX gap; TMs updated via Block 1→2 transition flow ⚠️ Revisit |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition:**
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

---

*Last updated: 2026-05-18 after phases 5–10; v1.1 milestone started 2026-05-18*
