# JT2.0 Tracker — Self-Hosted Workout Logging PWA

## What This Is

A self-hosted Progressive Web App for tracking workouts on Cody Lefever's Jacked & Tan 2.0 (GZCL) strength training program, adapted for a home garage gym setup. Single user. Data persisted server-side. Works identically across devices (desktop, mobile, PWA install).

The program spans 12 weeks across two 6-week blocks. Each block contains 4 training days per week (squat, bench, deadlift, OHP), each with:
- **T1**: Main lift with rep-max attempts and drop sets
- **T2a**: Secondary movement with per-movement training max and TM-based percentages
- **T3A/B**: Accessory work with max-rep-set structure

**Source:** https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html

## Core Value

**Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.**

User logs sets, app calculates prescribed weights, tracks PRs automatically. Works offline if server unavailable. Resumes seamlessly when reconnected.

## Context

### Hosting & Infrastructure

| Layer | Technology | Notes |
|-------|-----------|-------|
| Hosting | EZServer (home) + VPS (reverse proxy) | Traefik for routing, CrowdSec for security |
| Domain | lift.dufresne.fun | Resolves internally via OPNsense + AdGuard Home, externally via VPS |
| Container | Docker + docker-compose | Two services: nginx (frontend) + FastAPI (API) |
| Database | SQLite | Single file, no external DB dependency |
| Auth | HTTP Basic Auth | Via Traefik middleware |
| Frontend | Vanilla HTML/CSS/JS | No build step, single `index.html` |
| API | Python FastAPI | SQLite via stdlib, no ORM |
| Repository | Private GitHub (future) | Source code and configuration tracked post-v1 |

### Builder Context

- Solo builder (DevOps/Product/Design background, not traditional developer)
- Personal use only (single user)
- Vertical MVP approach (end-to-end user capabilities per phase)

## Requirements

### Validated

(None yet — ship to validate)

### Active

**Program Logic (Auto-Prescribed):**
- [ ] T1 rep-max attempts with prescribed drop sets (TM-based Block 1, RM-based Block 2)
- [ ] T2a secondary movements with per-movement TM and week-by-week percentage progression
- [ ] T3 accessory work with max-rep-set structure
- [ ] Block 1→2 transition with T2a TM updates and drop-set basis switch
- [ ] 12-week block completion and new block initialization
- [ ] PR tracking (all-time, block, weekly)

**User Flows:**
- [ ] Start new block with T1 TMs and T2a starting weights
- [ ] Log workouts with all set data (warmup, RM, drop sets, T2a, T3)
- [ ] View current week/day prescription before workout
- [ ] Resume interrupted workout from localStorage
- [ ] View PR history by lift and rep target
- [ ] View block summaries and progression

**Data Resilience:**
- [ ] Service worker caching for offline app shell
- [ ] Offline write queue with automatic retry on reconnect
- [ ] Active workout draft in localStorage with 24h recovery window
- [ ] Graceful offline state (no crashes, visible connection status)

**UI/UX:**
- [ ] Workout screen with guided section flow (warmup → RM → drops → T2a → T3)
- [ ] Mobile-first responsive layout (primary: <600px, secondary: ≥600px)
- [ ] Large tap targets and high contrast for garage gym use
- [ ] PR celebration screen on new PRs
- [ ] Block history and PR board screens
- [ ] Settings screen with TM editing

### Out of Scope (v1)

- Multi-user support
- Push notifications
- Data export/backup UI
- 5th training day
- Body weight tracking
- Graphs/charts/reports
- Exercise substitution UI

### v2 Backlog

- Weight tracking (body weight, plate combinations)
- Graphs/charts/reports (strength curves, volume progression)
- Data exports (CSV, JSON)
- Exercise swap UI (personalize lift selection per day)

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Vertical MVP structure | Solo builder, shipping working feature faster than backend-first | Ship home → workout → PR board in phases |
| No build step (vanilla JS) | Simpler deployment, faster iteration, lower dependency count | Single `index.html`, inline CSS/JS or nginx serving static files |
| SQLite + no ORM | Personal use (no concurrency), simple data model, single-file persistence | Direct Python stdlib sqlite3, no migrations needed |
| Offline-first architecture | Garage gym = poor connectivity sometimes | Write queue + draft recovery layer built into v1, not deferred |
| FastAPI over Flask | Async support, built-in OpenAPI docs, better structure for JSON APIs | Cleaner code, easier testing, faster iteration |
| Private GitHub repo | Source code + configuration versioning for backup and future multi-device setup | Post-v1: create private repo and sync |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition:**
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

---

*Last updated: 2026-05-15 after initialization*
