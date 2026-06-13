# JT2.0 Tracker — Retrospective

## Milestone: v1.0 MVP

**Shipped:** 2026-05-17
**Phases:** 4 | **Plans:** 15 | **Timeline:** 2 days (2026-05-15 → 2026-05-17)

### What Was Built

1. **Prescription Engine** — Full 12-week / 2-block JT2.0 prescription logic in Python FastAPI. All T1/T2a/T3 calculations, block lifecycle endpoints, banker's rounding. 213-test suite (181 unit + 32 integration) covering all 12 weeks, both blocks, all 4 lifts.
2. **Workout Logging PWA** — Vanilla JS single-file SPA with guided T1→T2a→T3 workout flow. Real-time drop-set calculation post-RM, FAB rest timer with drift correction, PR celebration modal. Docker Compose stack with Traefik + CrowdSec labels.
3. **PR Tracking & History** — Automatic all-time and block PRs on every workout. PR Board (4-tab, 8-row), Block Summary (T1+T2a progression), Block History with tap-to-summary navigation.
4. **Offline Resilience** — Versioned service worker (cache-first static assets), FIFO write queue with `apiWrite` wrapper, 10s health polling (visibility-paused), 24h workout draft with blocking recovery modal on app load.

### What Worked

- **Vertical MVP phasing** — each phase was independently runnable and useful. Phase 1 (prescription engine) was testable via API before any UI. Phase 2 added the UI on top of a stable API. No rework.
- **Vanilla JS single-file architecture** — zero build tooling, instant iteration, deployed by file copy. No dependency hell. `index.html` grew large but remained navigable.
- **Exhaustive test suite first** — building 213 tests in Phase 1 before the UI meant the prescription math was rock-solid before any frontend touched it. No prescription bugs in Phases 2-4.
- **YOLO mode** — for a solo personal project, the auto-approve workflow was the right call. No gates, no waiting. Execution was fast.

### What Was Inefficient

- **REQUIREMENTS.md checkboxes not maintained** — in YOLO mode, checkbox maintenance was skipped. All requirements were implemented but only ~17/81 were checked off. Had to reconstruct completion status at milestone close from phase summaries rather than the requirements file.
- **STATE.md frontmatter went stale** — `total_phases: 7` and `percent: 57` in the frontmatter while the body correctly said Phase 4 complete. State file body and frontmatter drifted apart during execution.
- **Dockerfile missing COPY instructions** — `prescription.py`, `blocks.py`, `workouts.py` were added in Phase 1 but not added to the Dockerfile `COPY` list. Caught at milestone close. Image would have failed to start in production.

### Patterns Established

- **Per-request SQLite connection** (`get_connection()`) — no global module-level connection, no ORM, no connection pool. Works perfectly for single-user personal use.
- **`importlib.reload()` for test isolation** — avoids FastAPI `dependency_overrides` complexity; each test gets a fresh database path and reloaded module.
- **Banker's rounding explicit test cases** — test values sourced literally from CONTEXT.md tables, not re-derived by calling the function. Caught float precision edge cases.
- **`apiWrite()` wrapper pattern** — all write operations go through a single function that handles offline queuing transparently. Clean separation from read operations.
- **Versioned service worker** — `jt20-v1` cache name enables clean cache invalidation on next version. `skipWaiting + clients.claim` for immediate activation.

### Key Lessons

1. **Maintain REQUIREMENTS.md checkboxes even in YOLO mode** — or accept that milestone close requires reconstructing status from summaries. The checkbox friction is worth it for traceability.
2. **Dockerfile COPY list is part of "Phase complete"** — a module added to the codebase must be added to its Dockerfile COPY. Make this part of the plan's verification step.
3. **2-day end-to-end for a personal project** — with good planning artifacts and YOLO mode, a complete offline-first PWA with prescription logic, guided UI, PR tracking, and a test suite shipped in 48 hours.
4. **Vertical MVP phases prevent rework** — starting with the prescription engine and stabilizing it before any UI means the API contract never changes under the frontend. Phase ordering matters.

### Cost Observations

- Model mix: balanced profile (Sonnet 4.6 primary)
- Sessions: ~15 sessions across 2 days
- Notable: Planning artifacts (CONTEXT.md, RESEARCH.md, PATTERNS.md per phase) were higher cost but prevented rework. Net positive for a 2-day project.

---

## Milestone: v1.1 — Program Scheme Alignment

**Shipped:** 2026-05-19
**Phases:** 8 (5–12) | **Plans:** 16 | **Timeline:** 2 days (2026-05-17 → 2026-05-19)

### What Was Built

1. **Workout UI Polish (Phase 5)** — Per-set [✓] complete button with auto-start FAB wiring, timer consolidation (T3 embedded timer removed), standardized delete buttons.
2. **Home Screen Dynamic Labels (Phase 6)** — Two-line day buttons, dynamic TM grid labels, "Block N — Week N of 12" header, inline "(Rest Week)" callout on weeks 6 and 12.
3. **Restart & History Management (Phase 7)** — Week rewind, block restart, full-cycle restart (history always preserved as `abandoned`); Workout Detail view with per-set inline edit/delete and `_recalculate_rep_maxes()` on any T1 mutation.
4. **Block Lifecycle Controls (Phase 8)** — Restart Training Block (Settings Danger Zone → 8-field TM form → confirm), advance-week auto-modal with T1/T2A preview (auto-fires after 4th workout, chains from PR dismiss), per-section + Add Set button.
5. **T1 Work-Up Flow (Phase 9)** — Free-form work-up sets with ★ star toggle for RM identification replaces 3-section UI; drop section auto-calculates from starred weight; week 6 T1/T2a full skip via `find_rm: None`.
6. **Settings Program Blurb (Phase 10)** — Static "About J&T 2.0" section with program description and Lefever source link.
7. **Prescription Audit (Phases 11–12)** — T2A_TABLE Block 2 weeks 7–11 corrected; T3 ghost-rep pre-fill; T1 drop set counts verified; `TestT2aPrescriptionAll12Weeks` + `TestT1SetsAllActiveWeeks` regression classes added. 233 tests total.

### What Worked

- **Spike-first for novel flows** — the T1 work-up UX and advance-week modal were both validated in spikes before planning. No wasted planning or rework on the interaction model.
- **Reference dict + parametrized class pattern** — `_T2A_TABLE_REF` / `_T1_SETS_REF` dicts make the Lefever source the explicit test oracle. Caught T2A Block 2 discrepancy cleanly; T1 audit confirmed correct.
- **Post-UAT inline fixes** — two issues found during Phase 9 UAT (work-up pre-fill, delete confirmation for T2a/T3 rows) were fixed immediately in the same session without disrupting momentum.
- **Wave-based plan sequencing for Phase 7** — four sequential waves (backend restart, backend set-edit, frontend detail view, frontend manage section) kept each plan focused and the dependency chain clean.

### What Was Inefficient

- **Phases 5–10 shipped without formal v1.1 scoping** — they were done "between milestones" and retroactively folded into v1.1 at archive time. Starting the milestone with `/gsd:new-milestone` first would have given cleaner scope from day one.
- **REQUIREMENTS.md checkbox (PRESC-06) not updated after Phase 12 execution** — caught at milestone close. Phase SUMMARY.md's `requirements_closed` field is more reliable than REQUIREMENTS.md checkboxes in YOLO mode.
- **Client-side table constants** — `T1_TABLE` and `T2A_TABLE` duplicated in `frontend/index.html` for the advance-week preview; must be manually synced with `prescription.py`. Noted as tech debt but not addressed.

### Patterns Established

- **`_TABLE_REF` + `Test*AllXWeeks` parametrized class** — canonical pattern for locking any prescription table against source-of-truth regressions. Established in Phase 11, extended in Phase 12.
- **Danger Zone settings pattern** — hidden section in Settings revealed only when `appState.block` exists; two-step destructive confirm flow.
- **`btn.onclick` assignment for reusable dialogs** — prevents stale event handler stacking on dialog re-open.
- **Auto-modal chaining** — navigate home first (refresh state) → check condition → `setTimeout(300ms)` → open dialog. Required for any post-workout modal trigger.
- **`makeAddSetRow()` factory** — closure over anchor element for `insertBefore`; factory pattern enables scoped add-set zones per section.

### Key Lessons

1. **Source-against-code audits belong at feature completion, not in a separate milestone** — T2A Block 2 discrepancy existed from Phase 1; catching it in Phase 11 meant it was live in production for the entire v1.0 window. Audit the source at the time you implement the table.
2. **For state-dependent UI flows, the sequence of state refresh → condition check → modal open matters more than the modal itself** — the advance-week auto-trigger required navigating home first to refresh `appState.block.completedDays`, otherwise stale data caused the modal to never fire.
3. **Star toggle > dedicated section for RM identification** — simpler DOM, simpler state, and more flexible. The old 3-section T1 UI was conceptually wrong; real lifting doesn't separate warm-up from RM attempt into discrete sections.
4. **REQUIREMENTS.md is a write-once artifact in YOLO mode** — rely on `requirements_closed` in SUMMARY.md frontmatter for traceability, not checkboxes.

### Cost Observations

- Model mix: balanced profile (Sonnet 4.6 primary)
- Sessions: ~20 sessions across 2 days
- Notable: Spike skill loaded automatically (`.claude/skills/spike-findings-ezgym/`) reduced research time for T1 work-up and advance-week planning significantly.

---

## Milestone: v1.3 — Analytics & Resilience

**Shipped:** 2026-06-12
**Phases:** 8 (24, 25, 26, 28, 29, 30, 31, 32) | **Plans:** 15

### What Was Built

1. 1RM estimator — Epley-formula cards on PR Board with live RM updates
2. Strength progression chart — Chart.js weight-over-time visualization with rep-target tabs
3. Workout notes and session RPE — persisted to DB, shown in Block History and Workout Detail
4. Volume tracking / tonnage — SQL JOINs across set tables, Block History display
5. Offline workout resume — write-queue queuing, "Workout Pending Sync" modal, flush on reconnect
6. Bug fixes and stability — 7 targeted fixes (response body, int TMs, t2b payload, CSP, healthcheck timeout, set-uncheck, ghost reps)

### What Worked

- **Atomic plan scoping** — small focused plans (most 1–2 files changed) kept execution clean and commits reviewable. No plans required rework.
- **Pattern reuse for ghost-fill** — Phase 32 reused the existing `applyGhostRepBehavior` function already used for T3 rep pre-fill. Recognized the pattern immediately, implementation was ~2 hours.
- **SQL-side tonnage** — computing tonnage in the DB query (LEFT JOINs + COALESCE SUM) rather than in the frontend avoided a state management problem entirely.
- **Bug fixes batched in Phase 30** — grouping 5 small fixes into one phase kept the planning overhead low; each fix was 1 plan = 1 commit = verifiable in isolation.

### What Was Inefficient

- **Phase 27 never started** — T2 TM Auto-Suggestion was scoped in the roadmap but never kicked off. The analytics phases took longer than expected; Phase 27 should have been deprioritized explicitly rather than left as a dangling "not started" entry.
- **Phase 29 offline UAT deferred at close** — the offline flow tests require a live browser + DevTools offline session. This should have been done during execution while the code was fresh, not deferred to milestone close.
- **MILESTONES.md stub from SDK** — `gsd-sdk query milestone.complete` only saw 1 phase/plan because the ROADMAP.md active section had already been mostly collapsed. Required manual fix. The SDK's roadmap.analyze doesn't traverse `<details>` archived sections.

### Patterns Established

- **Write-queue post-submit** — `apiWrite()` for POST /workouts at completion time, same queue mechanism as mid-workout saves. "status:queued" draft signals pending sync vs. resume-workout path.
- **Chart.js CDN for analytics** — avoids bundling; acceptable for single-user home use; loaded lazily on PR Board open.
- **applyGhostRepBehavior** — canonical ghost-fill for any numeric input that has a prescribed target. T1 work-up reps, T2a reps, T3 reps all use the same function.

### Key Lessons

1. **Phase 29 offline flow needs a real browser session immediately after implementation** — static grep/read verification can confirm code paths exist but cannot confirm modal state, localStorage state, or network-triggered flush behavior. Book the 20-minute browser session at plan time.
2. **Deferred phases should be removed from the active roadmap, not left as "not started"** — Phase 27 sat in the v1.3 section for the whole milestone, creating noise in progress reports. Either build it or move it to Backlog explicitly.
3. **SDK roadmap.analyze only sees the active (non-details) ROADMAP section** — when doing milestone close, manually provide phase/plan counts rather than relying on SDK stats if earlier phases have been collapsed.

### Cost Observations

- Model mix: balanced profile (Sonnet 4.6 primary)
- Sessions: ~12 sessions across 14 days
- Notable: v1.3 was more spread out than prior milestones — analytics features required more research (Chart.js patterns, Epley formula edge cases)

---

## Cross-Milestone Trends

| Metric | v1.0 | v1.1 | v1.2 | v1.3 |
|--------|------|------|------|------|
| Timeline | 2 days | 2 days | 9 days | 14 days |
| Phases | 4 | 8 | 11 | 8 |
| Plans | 15 | 16 | 25 | 15 |
| Source LOC | ~5,490 | ~6,823 | ~8,347 | ~6,100 |
| Tests | 219 | 233 | 333 | 333 |
| Rework | Low | Low | Low | None |
| Open bugs at close | 0 | 0 | 5 (fixed in v1.3) | 2 (deferred UAT) |

**Observations:**
- v1.3 timeline stretched to 14 days — analytics + chart features require more design iteration than pure CRUD phases
- Plan count decreased v1.2→v1.3 despite similar phase count — more focused scoping, fewer mid-phase splits
- LOC appears to drop v1.2→v1.3 because v1.3 includes the app.js externalization (moving code, not adding) and the CSP fix; net new feature code is ~1,000 LOC
- Test count flat at 333 — all new v1.3 features are frontend-only; backend endpoints tested in Phase 26 (RPE validation) added to existing suite
- Deferred UAT pattern emerging — Phase 29 offline flow requires live browser testing that keeps being skipped. Address in v2.0 by flagging offline scenarios as "must test during execution, not at milestone close"
