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

### Phase 13: Mid-Program Supplemental Lift Customization ✅

**Goal:** Add T2b (second secondary lift) and T3C (optional third accessory slot) to the workout system, plus mid-block exercise swapping via the Manage Block screen.
**Plans:** 4/4 plans executed

Plans:

**Wave 1**
- [x] 013-01-PLAN.md — DB schema + T2B_TABLE + build_prescription() extension

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 013-02-PLAN.md — blocks.py/main.py: create_block, restart_block, update_exercises, PUT endpoint

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 013-03-PLAN.md — Frontend: T2b workout section + T3C inline add flow

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 013-04-PLAN.md — Frontend: Edit Exercises (Manage Block) + T2b block creation slots

---

### Phase 14: Bug Fixes & Quick Wins

**Goal:** Fix four UAT-identified bugs and UI polish items — confirm dialog positioning, T2b custom dropdown input bug, T3C slot visibility in Edit Exercises, day button CTA styling, and supersetting copy removal.
**Plans:** 2/2 plans complete

Plans:

**Wave 1** *(both plans parallel — no shared state)*
- [x] 014-01-PLAN.md — Dialog centering fix + day button CTA styling
- [x] 014-02-PLAN.md — T2b custom dropdown fix, T3C Edit Exercises slots, supersetting copy removal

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
| 16. PWA Installability Fix | v1.2 | 1/1 | Complete   | 2026-05-20 |
| 17. View Progression Button Color | v1.2 | 1/1 | Complete    | 2026-05-21 |
| 18. T2b/T2a Display Fixes + Edit Exercises Collapsible | v1.2 | 3/3 | Complete    | 2026-05-21 |
| 19. T2b Working Sets Display | v1.2 | 0/? | 🔲 Planned | — |
| 20. Workout Timer | v1.2 | 3/3 | Complete   | 2026-05-21 |

### Phase 15: Settings & UX Polish

**Goal:** Refactor Settings into collapsible sections, add T2 TM editing, move block management out of View Progress, and add Block History delete.
**Requirements:** D-01, D-02, D-03, D-04, D-05
**Depends on:** Phase 14
**Plans:** 4/4 plans complete

Plans:

**Wave 1**
- [x] 015-01-PLAN.md — T2 TM editable inputs + rename labels + split Save TM buttons (D-01, D-02)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 015-02-PLAN.md — Block History delete with confirmation dialog (D-04)
- [x] 015-03-PLAN.md — Collapsible Settings sections (D-03)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 015-04-PLAN.md — View Progress read-only + Active Block section in Settings (D-05)

---

### Phase 16: PWA Installability Fix

**Goal:** Replace 1×1 placeholder icons with correctly-dimensioned barbell SVG icons (192×192, 512×512, maskable) so browser PWA install criteria are met and the app installs as standalone on mobile.
**Depends on:** Phase 15
**Plans:** 1/1 plans complete

Plans:

- [x] 016-01-PLAN.md — Generate barbell icons, update manifest.json, update sw.js cache

---

### Phase 17: View Progression Button Color Consistency

**Goal:** Match the View Progression button color and style to the Block History and View PRs buttons for visual consistency.
**Depends on:** Phase 16
**Plans:** 1/1 plans complete

Items:
- The View Progression button should use the same color/style as the Block History and View PRs buttons

Plans:

**Wave 1**
- [x] 17-01-PLAN.md — Switch View progress button to btn-secondary styling (matches View PRs / Block History)

---

### Phase 18: T2b/T2a Display Fixes + Edit Exercises Collapsible

**Goal:** Fix T2b exercise name display on the active exercise page, add T2a visual rename when T2b exists for the day, and move Edit Exercises to its own collapsible section in Settings.
**Depends on:** Phase 16
**Plans:** 3/3 plans complete

Items:
- T2b isn't showing the exercise name on the active exercise page — should display it
- When a T2b exists for the day, label the T2 lift as "T2a" visually throughout
- Move the Edit Exercises section to its own collapsible section within Settings

Plans:

**Wave 1**
- [x] 018-01-PLAN.md — API: T2b display_name fallback to EXERCISE_DEFAULTS in build_prescription()

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 018-02-PLAN.md — Frontend: T2b title with name, T2a label toggle, Edit Exercises top-level collapsible

**Wave 3** *(design amendment from UAT)*
- [x] 018-03-PLAN.md — Frontend: T2b/T1 exercise name inside section body (T2a pattern); generic banners

---

### Phase 19: T2b Working Sets Display

**Goal:** T2b working sets on the mid-workout page use the same display logic as T1 working sets.
**Depends on:** Phase 18
**Plans:** 0 plans

Items:
- T2b working sets on the mid-workout page should use the same logic as T1 working sets for rendering/display

Plans:
- [ ] TBD

---

### Phase 20: Workout Timer

**Goal:** Add a pauseable, editable workout timer anchored at the top of the active workout page; save duration to DB and display it in Block History.
**Depends on:** Phase 16
**Plans:** 3/3 plans complete

Items:
- Timer starts on first set completion, ends when user ends workout
- Anchored at the top of the active workout page
- Pauseable during the workout
- Editable after the workout is complete
- Displayed per workout in the Block History page
- Workout duration saved to DB for future reporting

Plans:

**Wave 1** *(parallel — disjoint files: api/* vs frontend/index.html)*
- [x] 20-01-PLAN.md — Backend: duration_seconds column + migration, WorkoutCreate/save_workout/get_block_workouts, PATCH duration endpoint
- [x] 20-02-PLAN.md — Frontend: createElapsedTimer factory, sticky timer bar, work-up checkmark button, first-tap start trigger, pause/resume, draft persistence

**Wave 2** *(blocked on Wave 1 — uses backend API + timer core)*
- [x] 20-03-PLAN.md — Frontend: Complete Workout modal, duration in POST payload, Block History duration line + inline PATCH edit

---

## Backlog

- **Clear T2b exercise slot in Edit Exercises** — Allow users to blank out a T2b exercise assignment so the day reverts to T2b-absent state. Currently Edit Exercises has no way to remove a T2b selection once set. Required to support the T2a label toggle (T2a Accessory ↔ T2 Accessory) and to test that behavior.

### Phase 999.6: Remove T2b Exercise Assignment (BACKLOG)

**Goal:** Allow users to blank out optional supplemental exercise assignments (T2b, T3A, T3B) in the Edit Exercises section, reverting that slot to an absent state. Currently there is no way to remove a selection once set. Blanking an optional slot should also remove that section from the workout page for all future workouts. T3C clearability is deferred pending verification that "" vs NULL suppression is safe.
**Requirements:** TBD (backlog phase — no formal REQ-IDs)
**Plans:** 4 plans

Plans:

**Wave 1** *(parallel — disjoint files: api/prescription.py vs frontend/index.html)*
- [ ] 999.6-01-PLAN.md — Backend: T2b prescription skip when exercise_t2b column is blank
- [ ] 999.6-02-PLAN.md — Frontend: "— none —" option for T2b/T3A/T3B dropdowns + save-guard fix

**Wave 2** *(blocked on Wave 1 — shared files)*
- [ ] 999.6-03-PLAN.md — Backend: T3A/T3B prescription skip-or-set pattern (depends on 999.6-01)
- [ ] 999.6-04-PLAN.md — Frontend: renderT3Section skip-flag handler + outer guard (depends on 999.6-02, 999.6-03)

---

### Phase 999.2: Workout Stopwatch Pause Button Not Visible (BACKLOG)

**Goal:** Fix bug where the pause button does not appear on the workout stopwatch after the timer has been started.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd:review-backlog when ready)

---

### Phase 999.1: Editable Workout Duration Display (BACKLOG)

**Goal:** Replace the "Adjust duration (minutes)" input at the end of workout with a live elapsed-time display that is also directly editable — up/down arrows for incremental changes plus free-text input for manual entry.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd:review-backlog when ready)
