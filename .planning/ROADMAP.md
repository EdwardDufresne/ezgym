# JT2.0 Tracker — Roadmap

## Phase Structure

7 phases, vertical MVP approach. Each phase delivers an end-to-end user capability:
1. **Prescription Engine** — Block setup, week/day prescription, T2a weight calculation (backend-heavy)
2. **Workout Logging** — Guided workout UI, set entry, RM/drop-set calculation (UI + API integration)
3. **PR Tracking & History** — Auto-calculate PRs, PR board, block summaries (data layer + display)
4. **Data Resilience & Offline** — Service worker, write queue, draft recovery, graceful offline (infrastructure layer)
5. **Workout UI Polish** — Timer consolidation, auto-start setting, set delete UX, set resequencing
6. **Home Screen Dynamic Labels** — Dynamic day labels with lift names, TM grid from API data
7. **Restart & History Management** — Block/week/cycle restart with history preserved, delete/edit entries

Each phase is shippable and immediately valuable. Phase 1 allows manual testing of prescription logic. Phase 2 enables full workout logging. Phase 3 provides visibility into progress. Phase 4 adds reliability under poor connectivity.

**Note on ordering:** Phases 1-3 can be prototyped/tested with hardcoded offline data. Phase 4 (offline layer) ships once all API endpoints are stable, preventing rework of write patterns.

---

## Phase 1: Prescription Engine

**Goal:** Build the core program logic layer — block initialization, week/day prescription calculation, T2a TM tracking.

**Success Criteria:**
1. User can create a new 12-week block with T1 TMs and T2a starting weights via API
2. Prescription endpoint returns correct T1 RM target, drop set percentage, drop set count per week/day
3. T2a weights calculated accurately (TM × week % rounded correctly) for all movements
4. Block 1→Block 2 transition workflow executes correctly (T2a TM update, drop-set basis switch)
5. Week advancement logic prevents skipping days; automatic when all 4 days logged
6. Unit tests cover prescription calculation for all 12 weeks, both blocks, all 4 lifts

**Requirements Mapped:**
- PROG-01 through PROG-10 (all program logic)
- API-01 (healthcheck — Phase 4 infra prep, built with the scaffold)
- API-02, API-03, API-04, API-06, API-07, API-08, API-09 (block management endpoints)
- API-10 (workout logging — needed for rep-max maintenance and prescription PR data)
- API-15 (prescription endpoint)

**Key Decisions:**
- Prescription endpoint is most complex; build and test first before frontend integration
- Block 2 drop-set calculation must happen client-side (real-time after RM logged)
- T2a percentage table and rounding rules (5 lbs for barbell, 2.5 lbs for per-hand DB) centralized on server

**Plans:** 5/5 plans complete
- [ ] 1-01-PLAN.md — API scaffold, SQLite schema (six tables), DB connection layer, health endpoint
- [ ] 1-02-PLAN.md — Pure prescription layer: program tables, calculate_t2a_weight, prescription assembly
- [ ] 1-03-PLAN.md — Block lifecycle endpoints (create, current, by-id, advance-week, complete, t2a-tms)
- [ ] 1-04-PLAN.md — Prescription, t2a-weights, workout-logging, and atomic Block 1→2 transition endpoints
- [ ] 1-05-PLAN.md — Exhaustive unit + integration test suite (all 12 weeks, both blocks, 4 lifts)

---

## Phase 2: Workout Logging UI

**Goal:** Build the guided workout screen and integrate logging with prescription engine.

**Success Criteria:**
1. Home screen displays current block/week, TM grid, 4 day buttons with completion tracking
2. Workout screen renders in order: T1 warmup → T1 RM → T1 drops → T2a → T3A/3B → notes → complete
3. Each section collapsible and independently submittable (partial save capability)
4. T1 drop sets calculated and displayed in real-time after RM is logged
5. Rest timer works (30s, 60s, 3min, 4min presets + manual countdown)
6. All set inputs validated client-side; submit via POST /api/v1/workouts
7. Mobile-first responsive layout: <600px single column, ≥600px features (PR board layout)
8. All tap targets ≥44px, font sizes ≥14px
9. PR celebration modal shown on new PRs
10. Settings screen allows TM editing (with warning during active block)

**Requirements Mapped:**
- LOG-01 through LOG-11 (workout logging)
- UI-01 through UI-10 (all UI/UX requirements)
- API-10, API-15 (workout submission, prescription fetch)

**Key Decisions:**
- No framework; vanilla HTML/CSS/JS with single index.html
- Workout draft saved to localStorage on every input change (no debouncing)
- Sections collapsible but not required to be submitted atomically (entire workout posts on complete)

**Plans:** 3/4 plans executed
- [x] 02-01-PLAN.md — Scaffold + home view: CSS foundation, HTML skeleton, State/API/Navigation modules, home view, docker-compose, nginx, manifest
- [x] 02-02-PLAN.md — Workout screen: all section HTML templates, render functions, section accordion, workout submission
- [x] 02-03-PLAN.md — Drop sets + FAB timer + PR modal: editable defaults, createTimer with drift correction, showPRModal
- [ ] 02-04-PLAN.md — Settings screen + PWA icons + human verification checkpoint

---

## Phase 3: PR Tracking & History

**Goal:** Automatically calculate and display PRs, provide historical visibility into block progression.

**Success Criteria:**
1. App automatically identifies new all-time RMs after each workout
2. App identifies new block RMs and compares to Block 1 equivalents in Block 2
3. PR celebration modal correctly displays all new PRs set in session
4. PR board screen shows all-time maxes per lift, sortable by rep target
5. Block summary screen shows: T1 progression (starting TM → week 6 1RM → week 12 1RM), T2a progression per exercise
6. Block history accessible from home screen, shows all completed blocks
7. All-time RM displayed before each RM attempt as reference
8. Block 1 RM displayed as "target to beat" for equivalent Block 2 weeks
9. rep_maxes table tracks all-time, block-level, and weekly maxes with correct is_alltime flag

**Requirements Mapped:**
- PR-01 through PR-08 (PR tracking and display)
- API-13, API-14 (rep-maxes endpoints)

**Key Decisions:**
- rep_maxes table updated automatically after POST /api/v1/workouts (no manual PR entry)
- PR board is view-only; no editing of historical data

**Plans:** 3 plans
- [x] 03-01-PLAN.md — Backend: split PR response + rep-maxes, blocks-list, block-summary endpoints
- [x] 03-02-PLAN.md — Frontend: View progress button, T1 RM PR reference lines, PR celebration modal wiring
- [x] 03-03-PLAN.md — Frontend: PR Board, Block Summary, Block History screens + navigation

---

## Phase 4: Data Resilience & Offline

**Goal:** Build offline-first architecture — service worker, write queue, draft recovery, graceful offline state.

**Success Criteria:**
1. Service worker caches index.html, manifest.json, and static assets on first load
2. App shell loads and renders even when offline (no crash)
3. Failed API writes queued to localStorage with request metadata
4. Offline banner displayed while queue is non-empty
5. Connectivity polling runs every 10 seconds; stops when page hidden (document.visibilitychange)
6. On reconnect, pendingWrites flushed in FIFO order, one at a time, with exponential backoff on transient failures
7. Workout draft mirrors to localStorage on every set change
8. On app load, if draft exists and started within 24h, recovery banner shown
9. "Resume" restores exact state; "Discard" clears draft
10. Timer state persisted every 5 seconds (not every tick)
11. Read operations during offline use last-fetched in-memory data
12. Fresh offline load shows "Unable to reach server" message with draft recovery option
13. No UI crashes or error dialogs during offline state; all writes are fire-and-queue

**Requirements Mapped:**
- DATA-01 through DATA-14 (all data persistence and offline requirements)

**Key Decisions:**
- Write queue separate from draft — draft is full snapshot of workout state, queue is failed requests
- Connectivity polling uses `/api/v1/health` as lightweight signal (not full data fetch)
- No exponential backoff coded (simple 1-per-10s poll); user can manually retry if transient failures
- Service worker does NOT cache API responses (data freshness handled by app, not SW)

**Infrastructure Prep (Phase 1):**
- Healthcheck endpoint (`/api/v1/health`) included in Phase 1 API to support Phase 4 polling
- Database schema finalized in Phase 1 to prevent migration churn in Phase 4

**Plans:** 3 plans
- [ ] 04-01-PLAN.md — Service worker (sw.js), nginx no-store header, SW registration
- [ ] 04-02-PLAN.md — Write queue, connectivity polling, offline/error banners
- [ ] 04-03-PLAN.md — Workout draft persistence, 24h recovery modal, timer persistence

---

## Timeline & Dependencies

**Phase 1** (Prescription Engine)
- Backend only; no UI dependency
- Prerequisite for Phases 2-4
- ~3-5 days for solo builder (core logic + unit tests)

**Phase 2** (Workout Logging UI)
- Depends on Phase 1 API stability
- Parallel with Phase 1 final testing
- ~4-7 days (guided UI + responsive layout)

**Phase 3** (PR Tracking & History)
- Depends on Phase 2 (needs workout logging working)
- Can start after Phase 2 home/workout screens done
- ~2-3 days (PR logic + views)

**Phase 4** (Offline & Resilience)
- Depends on all Phases 1-3 API endpoints stable
- Start after Phase 3 complete
- ~3-4 days (service worker + queue + draft logic)

**Total estimate:** 12-19 days for solo builder working part-time, with research and plan-check gates.

---

## Phase 5: Workout UI Polish

**Goal:** Clean up workout screen UX — consolidate timer, standardize set management controls.

**Depends on:** Phase 2 (Workout Logging UI)

**Ideas captured:**
- Remove T3 embedded timer; FAB global timer is the only rest timer
- Add setting to auto-start FAB timer after completing a set
- Standardize all set delete buttons to a red X symbol (consistent across T1/T2/T3 sections)
- Resequence set numbers after deletion (deleting Set 1 of 3 renumbers remaining as Set 1, Set 2)

**Plans:** 0 plans — run /gsd:discuss-phase 5 to plan

---

## Phase 6: Home Screen Dynamic Labels

**Goal:** Replace hardcoded home screen text with dynamic data pulled from the block/API.

**Depends on:** Phase 1 (Prescription Engine)

**Ideas captured:**
- Day buttons display "Day 1 - <T1 lift name>", "Day 2 - <T1 lift name>", etc. rather than just the lift name
- TM grid uses dynamic lift names pulled from API/block data, not hardcoded strings (Squat/Bench/Deadlift/OHP)

**Plans:** 0 plans — run /gsd:discuss-phase 6 to plan

---

## Phase 7: Restart & History Management

**Goal:** Allow users to restart cycles/blocks/weeks with full history preserved; support editing and deleting history entries.

**Depends on:** Phase 3 (PR Tracking & History)

**Ideas captured:**
- Restart a block, week, or full 12-week cycle — all accumulated history preserved (not deleted)
- Delete individual history entries
- Edit existing history entries

**Plans:** 0 plans — run /gsd:discuss-phase 7 to plan

---

## v2 Backlog

These are deferred to post-v1:
- Weight tracking (body weight, plate combinations)
- Graphs/charts (strength curves, volume progress)
- Data exports (CSV, JSON)
- Exercise swap UI
- Multi-user support
- Push notifications

---

*Last updated: 2026-05-17 — Promoted 999.1/999.2/999.3 to Phases 5/6/7*
