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
| 8. Block Lifecycle Controls | — | 3/3 | Complete   | 2026-05-18 |
| 9. T1 Work-Up Flow | — | 2/2 | Complete   | 2026-05-18 |
| 10. Settings Program Blurb | — | 1/1 | Complete   | 2026-05-19 |
| 11. T2a & T3 Prescription Audit | v1.1 | 2/2 | ✅ Complete | 2026-05-19 |
| 12. T1 Drop Set Count Audit | v1.1 | 0/1 | Not started | - |

### Phase 8: Block Lifecycle Controls

**Goal:** Deliver the three remaining block lifecycle improvements validated by spikes 001–005 — a Restart Training Block flow (Settings Danger Zone entry → pre-populated TM form → confirm dialog → backend restart with new TMs), an advance-week auto-modal (fires after the 4th workout of a week, shows next-week T1/T2a preview, also accessible via Manage Block force path), and a per-section "+ Add set" button across T1 Drop Sets, T2a, and T3 sub-blocks (pre-fills from last logged set, stays anchored at bottom).
**Requirements:** Spike findings skill (`.claude/skills/spike-findings-ezgym/`)
**Plans:** 3/3 plans complete

Plans:
**Wave 1**
- [x] 08-01-PLAN.md — Restart Training Block flow: Danger Zone in Settings, view-restart DOM + 8-field form, dialog-restart-confirm, renderRestartScreen(), apiFetch restart

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 08-02-PLAN.md — Advance-week auto-modal: dialog-advance-week HTML, T1/T2A client-side tables, openAdvanceWeekDialog(), auto-trigger after 4th workout, Manage Block button, apiWrite confirm

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 08-03-PLAN.md — Per-section "+ Add set": makeAddSetRow() factory, btn-add-set CSS, T3 sub-block containers, wired to Drop Sets + T2a + T3a + T3b

### Phase 9: T1 Work-Up Flow

**Goal:** Replace the three-section T1 UI (Warm-Up / RM Attempt / Drop Sets) with two sections — a free-form "Work Up to NRM" section with a ★ star toggle to mark the RM attempt, and a Drop/Working Sets section that auto-calculates weight from the starred row. Fix T1_TABLE week 6 (`find_rm: None`) so week 6 suppresses all T1/T2a sections.
**Depends on:** Phase 8 (Block Lifecycle Controls)
**Requirements:** `.planning/phases/09-t1-work-up-flow/09-CONTEXT.md`
**Reference:** `.claude/skills/spike-findings-ezgym/references/t1-work-up-flow.md`
**Plans:** 2 plans

Plans:
**Wave 1** *(both plans are parallel — different files)*
- [x] 09-01-PLAN.md — Backend: T1_TABLE week 6 find_rm→None, build_prescription() skip guard, remove warmup assembly, update tests
- [x] 09-02-PLAN.md — Frontend: Replace #section-warmup/#section-rm with #section-work-up, makeWorkUpRow(), renderWorkUpSection(), updateDropSection(), payload assembly, T1_TABLE null

### Phase 10: Settings Program Blurb

**Goal:** Add a program description section to the Settings screen — a brief summary of what Jacked & Tan 2.0 is and how the 12-week block structure works, so users have in-app reference without leaving the screen.
**Depends on:** Independent (can run in parallel with Phase 9)
**Requirements:** `.planning/phases/10-settings-program-blurb/10-CONTEXT.md`
**Plans:** 1/1 plans complete

Plans:
**Wave 1**
- [x] 10-01-PLAN.md — Insert static "About J&T 2.0" settings-section into #view-settings (heading, 3 paragraphs, external program link)

## Phase Details

### Phase 11: T2a & T3 Prescription Audit
**Goal:** Every T2a and T3 set count, rep target, and weight percentage in prescription.py matches the Lefever JT2.0 source, verified by parametrized tests
**Depends on:** Phase 10 (codebase at current state)
**Requirements:** PRESC-01, PRESC-02, PRESC-03, PRESC-04, PRESC-05, TEST-01 (partial — T2a and T3 tables)
**Success Criteria** (what must be TRUE):
  1. T2A_TABLE in prescription.py has the correct set count, rep target, and weight percentage for each of weeks 1–12 (non-rest weeks) as read from the Lefever blog post
  2. T3_TABLE in prescription.py has the correct mrs_count for T3A and T3B for every active week as read from the Lefever blog post
  3. The pytest suite includes parametrized tests that assert every week's T2a (sets, reps, pct) and T3 (mrs_count) values individually — any future table regression fails a named test
  4. All existing tests still pass after changes
**Plans:** 2/2 plans complete

Plans:
**Wave 1** *(both plans are parallel — different files)*
- [x] 11-01-PLAN.md — Backend: correct T2A_TABLE weeks 7–11 to Lefever Block 2 values; update _T2A_PCT; add _T2A_TABLE_REF + TestT2aPrescriptionAll12Weeks
- [x] 11-02-PLAN.md — Frontend: applyGhostRepBehavior helper; wire T3A/T3B rep pre-fill in renderT3Section

### Phase 12: T1 Drop Set Count Audit
**Goal:** T1_TABLE drop set counts per week in prescription.py match the Lefever JT2.0 source, verified by a parametrized test covering all active weeks
**Depends on:** Phase 11 (or independent — different table)
**Requirements:** PRESC-06, TEST-01 (completion — T1 drop set count column)
**Success Criteria** (what must be TRUE):
  1. T1_TABLE `sets` field for every active week (1–5, 7–11) matches the drop/working set count in the Lefever blog post
  2. The pytest suite includes a parametrized test asserting the `sets` value for each active week individually — a wrong count fails a named, week-specific test case
  3. All existing tests still pass after changes
**Plans:** 1 plan

Plans:
**Wave 1**
- [x] 12-01-PLAN.md — Add Lefever-sourced _T1_SETS_REF dict + TestT1SetsAllActiveWeeks parametrized class (test-only; no prescription.py edits)

---

## Backlog

### Phase 999.1: Mid-program supplemental lift customization — additional T3 lifts and T2b slot (BACKLOG)

**Goal:** Allow users to add supplemental lifts mid-program: (1) extra T3 lifts scoped to a single day or the remainder of the program, and (2) a T2b slot; when a T2b is added, rename the existing T2 to "T2a" visually as an identifier throughout the workout screen.
**Requirements:** TBD
**Plans:** 0 plans

Plans:
- [ ] TBD (promote with /gsd:review-backlog when ready)
