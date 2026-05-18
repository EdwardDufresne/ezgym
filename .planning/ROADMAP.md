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
**Plans:** 1/1 plans complete

Plans:
- [x] 06-01-PLAN.md — Day-number HTML/CSS, dynamic TM labels, week-of-12 header, rest week callout, empty-state resets

### Phase 7: Restart & History Management

**Goal:** Deliver three restart controls (week rewind, block restart, full-cycle restart) and a full per-set history management system (drill-in Workout Detail view with inline edit/delete, confirmation dialogs on all destructive actions). History is always preserved — restarts close/duplicate blocks as `abandoned`, never delete data. Any T1 set mutation triggers PR recalculation from remaining history.
**Requirements:** CONTEXT.md decisions D-01–D-16
**Plans:** 4 plans

Plans:
**Wave 1**
- [x] 07-01-PLAN.md — Backend: rewind-week + restart-block endpoints, abandoned block status

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 07-02-PLAN.md — Backend: set edit/delete + delete-workout endpoints, PR recalculation helper

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 07-03-PLAN.md — Frontend: Workout Detail view, inline edit/delete, reusable confirm dialog, Block History drill-in

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 07-04-PLAN.md — Frontend: "Manage this block" collapsible section with confirmation-gated restart controls

**Cross-cutting constraints:**
- All mutating frontend calls route through `apiWrite()` (write queue integration, Phase 4)
- All destructive actions require `showConfirmDialog` confirmation before execution (D-10)
- Any T1 set mutation must trigger `_recalculate_rep_maxes()` within the same transaction (D-11–D-13)

---

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1. Prescription Engine | v1.0 | 5/5 | ✅ Complete | 2026-05-16 |
| 2. Workout Logging UI | v1.0 | 4/4 | ✅ Complete | 2026-05-16 |
| 3. PR Tracking & History | v1.0 | 3/3 | ✅ Complete | 2026-05-16 |
| 4. Data Resilience & Offline | v1.0 | 3/3 | ✅ Complete | 2026-05-17 |
| 5. Workout UI Polish | — | 2/2 | Complete   | 2026-05-18 |
| 6. Home Screen Dynamic Labels | — | 1/1 | Complete   | 2026-05-18 |
| 7. Restart & History Management | — | 4/4 | Complete   | 2026-05-18 |

---

## Backlog

_(empty — Phase 999.3 promoted to Phase 7)_
