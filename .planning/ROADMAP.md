# JT2.0 Tracker — Roadmap

## Milestones

- ✅ **v1.0 MVP** — Phases 1–4 (shipped 2026-05-17)

---

## Phases

<details>
<summary>✅ v1.0 MVP (Phases 1–4) — SHIPPED 2026-05-17</summary>

- [x] Phase 1: Prescription Engine (5/5 plans) — completed 2026-05-16
- [x] Phase 2: Workout Logging UI (4/4 plans) — completed 2026-05-16
- [x] Phase 3: PR Tracking & History (3/3 plans) — completed 2026-05-16
- [x] Phase 4: Data Resilience & Offline (3/3 plans) — completed 2026-05-17

Full details: `.planning/milestones/v1.0-ROADMAP.md`

</details>

### Phase 5: Workout UI Polish

**Goal:** Deliver four targeted workout-screen UX improvements — remove the T3 embedded rest timer in favor of the global FAB timer, add a per-set [✓] complete button with optional auto-start timer, standardize all set delete buttons to a red ✕, and resequence set numbers immediately on deletion.
**Requirements:** CONTEXT.md decisions D-01–D-17
**Plans:** 2/2 plans complete

Plans:
- [x] 05-01-PLAN.md — Remove T3 embedded timer; standardize delete buttons to red ✕; resequence sets on delete
- [x] 05-02-PLAN.md — Per-set [✓] complete button with auto-start FAB wiring; Auto-start Settings toggle

### Phase 6: Home Screen Dynamic Labels

**Goal:** Make the home screen reflect the block's real configuration — two-line day buttons ("Day N" above the lift name), dynamic TM grid labels from block exercise data, a "Week N of 12" header, and an inline "(Rest Week)" callout on weeks 6 and 12.
**Requirements:** CONTEXT.md decisions D-01–D-10
**Plans:** 1 plan

Plans:
- [ ] 06-01-PLAN.md — Day-number HTML/CSS, dynamic TM labels, week-of-12 header, rest week callout, empty-state resets

---

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1. Prescription Engine | v1.0 | 5/5 | ✅ Complete | 2026-05-16 |
| 2. Workout Logging UI | v1.0 | 4/4 | ✅ Complete | 2026-05-16 |
| 3. PR Tracking & History | v1.0 | 3/3 | ✅ Complete | 2026-05-16 |
| 4. Data Resilience & Offline | v1.0 | 3/3 | ✅ Complete | 2026-05-17 |
| 5. Workout UI Polish | — | 2/2 | Complete   | 2026-05-18 |
| 6. Home Screen Dynamic Labels | — | 0/1 | 📋 Planned | — |

---

## Backlog

### Phase 999.3: Cycle/Block/Week Restart & History Management (BACKLOG)

**Goal:** [Captured for future planning]
**Requirements:** TBD
**Plans:** 0 plans

Ideas captured:
- Restart a block, week, or full 12-week cycle — all accumulated history preserved (not deleted)
- Delete individual history entries
- Edit existing history entries

Plans:
- [ ] TBD (promote with /gsd:review-backlog when ready)
