# JT2.0 Tracker — Roadmap

## Milestones

- ✅ **v1.0 MVP** — Phases 1–4 (shipped 2026-05-17)
- ✅ **v1.1 Program Scheme Alignment** — Phases 5–12 (shipped 2026-05-19)
- 🔄 **v1.2 Supplemental Lift Customization** — Phases 13+ (in progress)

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

### v1.2 Supplemental Lift Customization (Phase 13+)

### Phase 13: Mid-Program Supplemental Lift Customization

**Goal:** Add T2b (second secondary lift) and T3C (optional third accessory slot) to the workout system, plus mid-block exercise swapping via the Manage Block screen.
**Plans:** 2/4 plans executed

Plans:

**Wave 1**
- [x] 013-01-PLAN.md — DB schema + T2B_TABLE + build_prescription() extension

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 013-02-PLAN.md — blocks.py/main.py: create_block, restart_block, update_exercises, PUT endpoint

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 013-03-PLAN.md — Frontend: T2b workout section + T3C inline add flow

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 013-04-PLAN.md — Frontend: Edit Exercises (Manage Block) + T2b block creation slots

**Cross-cutting constraints:**
- All 8 new exercise columns (`exercise_t2b_*` ×4, `exercise_t3c_*` ×4) must be in `_EXERCISE_COLUMNS`, `schema.sql`, `create_block()`, and `restart_block()` simultaneously (Plans 01–02)
- Both `sectionOrder` arrays in `markSectionComplete()` and `renderWorkout()` must be updated together (Plan 03)
- `section-t2b-working` uses `display:none` for locked state so `markSectionComplete()` skip logic works correctly (Plan 03)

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
| 13. Mid-program Supplemental Lift Customization | v1.2 | 2/4 | In Progress|  |

---

## Backlog

_(empty)_
