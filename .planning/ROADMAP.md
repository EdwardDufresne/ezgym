# JT2.0 Tracker — Roadmap

## Milestones

- ✅ **v1.0 MVP** — Phases 1–4 (shipped 2026-05-17)
- ✅ **v1.1 Program Scheme Alignment** — Phases 5–12 (shipped 2026-05-19)
- ✅ **v1.2 Supplemental Lift Customization** — Phases 13–23 (shipped 2026-05-28)
- 🔄 **v1.3** — in progress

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

<details>
<summary>✅ v1.1 Program Scheme Alignment (Phases 5–12) — SHIPPED 2026-05-19</summary>

- [x] Phase 5: Workout UI Polish (2/2 plans) — completed 2026-05-18
- [x] Phase 6: Home Screen Dynamic Labels (1/1 plans) — completed 2026-05-18
- [x] Phase 7: Restart & History Management (4/4 plans) — completed 2026-05-18
- [x] Phase 8: Block Lifecycle Controls (3/3 plans) — completed 2026-05-18
- [x] Phase 9: T1 Work-Up Flow (2/2 plans) — completed 2026-05-18
- [x] Phase 10: Settings Program Blurb (1/1 plans) — completed 2026-05-19
- [x] Phase 11: T2a & T3 Prescription Audit (2/2 plans) — completed 2026-05-19
- [x] Phase 12: T1 Drop Set Count Audit (1/1 plans) — completed 2026-05-19

Full details: `.planning/milestones/v1.1-ROADMAP.md`

</details>

<details>
<summary>✅ v1.2 Supplemental Lift Customization (Phases 13–23) — SHIPPED 2026-05-28</summary>

- [x] Phase 13: Mid-Program Supplemental Lift Customization (4/4 plans) — completed 2026-05-20
- [x] Phase 14: Bug Fixes & Quick Wins (2/2 plans) — completed 2026-05-20
- [x] Phase 15: Settings & UX Polish (4/4 plans) — completed 2026-05-20
- [x] Phase 16: PWA Installability Fix (1/1 plans) — completed 2026-05-20
- [x] Phase 17: View Progression Button Color (1/1 plans) — completed 2026-05-21
- [x] Phase 18: T2b/T2a Display Fixes + Edit Exercises Collapsible (3/3 plans) — completed 2026-05-21
- [x] Phase 19: T2b Working Sets Display (1/1 plans) — completed 2026-05-22
- [x] Phase 20: Workout Timer (3/3 plans) — completed 2026-05-21
- [x] Phase 21: Remove T2b Exercise Assignment (4/4 plans) — completed 2026-05-22
- [x] Phase 22: Workout Stopwatch Pause Button Fix (1/1 plans) — completed 2026-05-28
- [x] Phase 23: Editable Workout Duration Display (1/1 plans) — completed 2026-05-28

Full details: `.planning/milestones/v1.2-ROADMAP.md`

</details>

### v1.3 (Phases 24–32)

- [x] Phase 24: 1RM Estimator (completed 2026-05-29)
- [x] Phase 25: Strength Progression Chart (2 plans) (completed 2026-05-30)
  - [x] 025-01-PLAN.md — HTML containers, .rep-tab CSS, getProgressionData helper, currentRepTarget
  - [x] 025-02-PLAN.md — renderProgressionChart, renderRepTargetPills, renderPRBoard wiring
- [x] Phase 26: Workout Notes / Session RPE (2 plans) (completed 2026-05-30)
  - [x] 026-01-PLAN.md — DB migration, WorkoutCreate model + validator, save_workout INSERT/UPDATE, get_block_workouts SELECT expansion
  - [x] 026-02-PLAN.md — RPE button row, section rename, notes draft restoration, Block History + Workout Detail display, orphaned .input-rpe removal
- [ ] Phase 27: T2 TM Auto-Suggestion at Block Transition
- [x] Phase 28: Volume Tracking (Tonnage) (1 plan) (completed 2026-05-31)
  - [x] 028-01-PLAN.md — Extend get_block_workouts SQL with tonnage LEFT JOINs; render tonnage stat line on Block History cards
- [x] Phase 29: Offline Workout Resume (completed 2026-05-30)
- [x] Phase 30: Bug Fixes (5 plans) (completed 2026-05-31)
  - [x] 030-01-PLAN.md — Fix: handleSaveT1TMs discards server response body
  - [x] 030-02-PLAN.md — Fix: T1TmUpdate model should use int not float
  - [x] 030-03-PLAN.md — Fix: t2b_payload["exercise"] set to column key instead of exercise name
  - [x] 030-04-PLAN.md — Fix: CSP script-src unsafe-inline — externalize inline JS
  - [x] 030-05-PLAN.md — Fix: healthcheck urlopen has no Python-level timeout
- [x] Phase 31: Bug Fix — Set Add/Remove Unchecks Completed Checkmarks (1 plan) (completed 2026-06-02)
  - [x] 031-01-PLAN.md — Persist work-up set completion state in workUpSets array
### Phase 32: UX — Prescribed Reps Default in Reps Field (T1/T2a)

**Goal:** Pre-fill the reps input field with the prescribed rep target when a user opens a T1 or T2a set for logging, reducing manual data entry for the common case where the user performs exactly the prescribed reps.

**Plans:** 1/1 plans complete

Plans:
- [x] 032-01-PLAN.md — Apply applyGhostRepBehavior to makeWorkUpRow (T1) and renderT2aSection (T2a)

---

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1. Prescription Engine | v1.0 | 5/5 | ✅ Complete | 2026-05-16 |
| 2. Workout Logging UI | v1.0 | 4/4 | ✅ Complete | 2026-05-16 |
| 3. PR Tracking & History | v1.0 | 3/3 | ✅ Complete | 2026-05-16 |
| 4. Data Resilience & Offline | v1.0 | 3/3 | ✅ Complete | 2026-05-17 |
| 5. Workout UI Polish | v1.1 | 2/2 | ✅ Complete | 2026-05-18 |
| 6. Home Screen Dynamic Labels | v1.1 | 1/1 | ✅ Complete | 2026-05-18 |
| 7. Restart & History Management | v1.1 | 4/4 | ✅ Complete | 2026-05-18 |
| 8. Block Lifecycle Controls | v1.1 | 3/3 | ✅ Complete | 2026-05-18 |
| 9. T1 Work-Up Flow | v1.1 | 2/2 | ✅ Complete | 2026-05-18 |
| 10. Settings Program Blurb | v1.1 | 1/1 | ✅ Complete | 2026-05-19 |
| 11. T2a & T3 Prescription Audit | v1.1 | 2/2 | ✅ Complete | 2026-05-19 |
| 12. T1 Drop Set Count Audit | v1.1 | 1/1 | ✅ Complete | 2026-05-19 |
| 13. Mid-program Supplemental Lift Customization | v1.2 | 4/4 | ✅ Complete | 2026-05-20 |
| 14. Bug Fixes & Quick Wins | v1.2 | 2/2 | ✅ Complete | 2026-05-20 |
| 15. Settings & UX Polish | v1.2 | 4/4 | ✅ Complete | 2026-05-20 |
| 16. PWA Installability Fix | v1.2 | 1/1 | ✅ Complete | 2026-05-20 |
| 17. View Progression Button Color | v1.2 | 1/1 | ✅ Complete | 2026-05-21 |
| 18. T2b/T2a Display Fixes + Edit Exercises Collapsible | v1.2 | 3/3 | ✅ Complete | 2026-05-21 |
| 19. T2b Working Sets Display | v1.2 | 1/1 | ✅ Complete | 2026-05-22 |
| 20. Workout Timer | v1.2 | 3/3 | ✅ Complete | 2026-05-21 |
| 21. Remove T2b Exercise Assignment | v1.2 | 4/4 | ✅ Complete | 2026-05-22 |
| 22. Workout Stopwatch Pause Button Fix | v1.2 | 1/1 | ✅ Complete | 2026-05-28 |
| 23. Editable Workout Duration Display | v1.2 | 1/1 | ✅ Complete | 2026-05-28 |
| 24. 1RM Estimator | v1.3 | 1/1 | Complete    | 2026-05-29 |
| 25. Strength Progression Chart | v1.3 | 2/2 | Complete    | 2026-05-30 |
| 26. Workout Notes / Session RPE | v1.3 | 2/2 | Complete    | 2026-05-30 |
| 27. T2 TM Auto-Suggestion at Block Transition | v1.3 | 0/? | 🔲 Not started | — |
| 28. Volume Tracking (Tonnage) | v1.3 | 1/1 | Complete    | 2026-05-31 |
| 29. Offline Workout Resume | v1.3 | 2/2 | Complete    | 2026-05-30 |
| 30. Bug Fixes (5 fixes) | v1.3 | 5/5 | Complete    | 2026-05-31 |
| 31. Bug Fix — Set Add/Remove Unchecks Completed Checkmarks | v1.3 | 1/1 | Complete    | 2026-06-02 |
| 32. UX — Prescribed Reps Default in Reps Field (T1/T2a) | v1.3 | 1/1 | Complete    | 2026-06-02 |
