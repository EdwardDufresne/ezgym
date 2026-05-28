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
| 19. T2b Working Sets Display | v1.2 | 1/1 | Complete   | 2026-05-22 |
| 20. Workout Timer | v1.2 | 3/3 | Complete   | 2026-05-21 |
| 21. Remove T2b Exercise Assignment | v1.2 | 4/4 | Complete    | 2026-05-22 |
| 22. Workout Stopwatch Pause Button Fix | v1.2 | 1/1 | Complete | 2026-05-28 |
| 23. Editable Workout Duration Display | v1.2 | 1/1 | Complete | 2026-05-28 |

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
**Plans:** 1/1 plans complete

Items:
- T2b working sets on the mid-workout page should use the same logic as T1 working sets for rendering/display

Plans:

**Wave 1**
- [x] 19-01-PLAN.md — Frontend: add editableDefault option to makeSetRow + wire updateT2bWorkingSection (editableDefault + makeAddSetRow)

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

### Phase 21: Remove T2b Exercise Assignment

**Goal:** Allow users to blank out optional supplemental exercise assignments (T2b, T3A, T3B) in the Edit Exercises section, reverting that slot to an absent state. Currently there is no way to remove a selection once set. Blanking an optional slot should also remove that section from the workout page for all future workouts. T3C clearability is deferred pending verification that "" vs NULL suppression is safe.
**Depends on:** Phase 20
**Plans:** 4/4 plans complete

Plans:

**Wave 1** *(parallel — disjoint files: api/prescription.py vs frontend/index.html)*
- [x] 21-01-PLAN.md — Backend: T2b prescription skip when exercise_t2b column is blank
- [x] 21-02-PLAN.md — Frontend: "— none —" option for T2b/T3A/T3B dropdowns + save-guard fix

**Wave 2** *(blocked on Wave 1 — shared files)*
- [x] 21-03-PLAN.md — Backend: T3A/T3B prescription skip-or-set pattern (depends on 21-01)
- [x] 21-04-PLAN.md — Frontend: renderT3Section skip-flag handler + outer guard (depends on 21-02, 21-03)

---

### Phase 22: Workout Stopwatch Pause Button Fix

**Goal:** Fix bug where the pause button does not appear on the workout stopwatch after the timer has been started.
**Depends on:** Phase 20
**Plans:** 1 plan

Plans:

**Wave 1**
- [x] 22-01-PLAN.md — Frontend: fix `pauseBtn.style.display = ''` → `'inline-block'` at two locations

---

### Phase 23: Editable Workout Duration Display

**Goal:** Replace the "Adjust duration (minutes)" input at the end of workout with a live elapsed-time display that is also directly editable — up/down arrows for incremental changes plus free-text input for manual entry.
**Depends on:** Phase 20
**Plans:** 1 plan

Plans:

**Wave 1**
- [x] 23-01-PLAN.md — Frontend: Replace minutes input with MM:SS display + −/+ buttons + free-text in Complete Workout modal

---

## Backlog

### 999.1 — 1RM Estimator

**Goal:** After the user stars their RM attempt in the T1 work-up section, compute and display an estimated 1RM inline using the Brzycki formula (`weight × 36 / (37 - reps)`).

- Pure frontend JS — no API changes required
- Display estimated 1RM below the starred row in the work-up section
- Update in real time when the starred row's weight or reps change
- Handle edge case: reps ≥ 37 (formula breaks down) — show nothing or a warning

---

### 999.2 — Strength Progression Chart

**Goal:** A chart view showing T1 RM weights across weeks and both blocks for all three main lifts (squat, bench, deadlift) as trend lines.

- Use Chart.js via CDN — no build step, consistent with vanilla JS architecture
- Data already exists in DB via workout history endpoints
- Accessible from home screen or Block History
- Each lift as a separate line; x-axis = week number; y-axis = RM weight
- Show both blocks on same chart (continuity across 12 weeks + beyond)

---

### 999.3 — Workout Notes / Session RPE

**Goal:** At "End Workout," capture an optional free-text notes field and a 1–5 fatigue/RPE rating, then surface both in Block History.

- Add `notes TEXT` and `rpe INTEGER` columns to `workouts` table (migration)
- Add optional notes textarea + 1–5 RPE selector to Complete Workout modal
- Include notes snippet and RPE badge in Block History workout rows
- Both fields fully optional — no validation required

---

### 999.4 — T2 TM Auto-Suggestion at Block Transition

**Goal:** At the Block 1→2 TM update form, pre-populate each T2a TM field with the Block 1 ending prescribed weight plus a small increment as a non-binding suggestion.

- Increment: +5 lbs for barbell movements (RDL), +2.5 lbs for dumbbell movements (per hand)
- Reference weight = Block 1 Week 5 prescribed weight for that movement
- User can freely override — suggestion is advisory only
- No change to how the form submits or how TMs are stored

---

### 999.5 — Volume Tracking (Tonnage)

**Goal:** Calculate and display total tonnage (weight × reps × sets) per workout as a summary stat in Block History, alongside duration.

- Derived from existing logged sets — no new logging required
- Compute server-side in the block workouts endpoint (or client-side from existing set data)
- Display as a compact number (e.g., `12,450 lbs`) next to duration in Block History
- Optionally show a running weekly tonnage total in Block Summary

---

### 999.6 — Offline Workout Resume (Save Prescription into Draft)

**Goal:** Allow resuming a workout after a mid-session disconnect or PWA backgrounding without needing to re-fetch the prescription from the server.

- When `startWorkout` succeeds online, serialize `appState.prescription` into the draft object
- If the prescription fetch fails (offline/network error) and the draft already has a `prescription` field matching the current week/day, use it instead of failing
- Covers mid-session disconnects and backgrounded PWA sessions where the page was unloaded
- Does not require replicating prescription math client-side — server remains single source of truth
- ~10 line change in `startWorkout` + offline fallback path in the catch block

---

### 999.7 — Fix: handleSaveT1TMs discards server response body

**Goal:** Make the T1 TM save path consistent with T2a — parse the server's full block response and merge it into `appState.block`.

- `handleSaveT1TMs` (index.html:5242) calls `apiWrite` but never calls `.json()` on the response
- `Object.assign(appState.block, payload)` patches only the 4 TM fields; any other field the server returns or modifies is silently dropped
- `handleSaveT2TMs` uses `putT2aTMs()` which does `response.json()` and merges the full block — match that pattern
- Fix: either add a `putT1TMs()` wrapper or inline `const result = await response.json(); Object.assign(appState.block, result)`

---

### 999.8 — Fix: T1TmUpdate model should use int not float

**Goal:** Align the T1 TM update endpoint's Pydantic model with `BlockCreate` and the DB schema so fractional TM values are rejected at the API boundary.

- `T1TmUpdate` (main.py:127) declares `tm_squat`, `tm_bench`, `tm_deadlift`, `tm_ohp` as `float = Field(gt=0)`
- `BlockCreate` declares the same fields as `int`; DB schema columns are `INTEGER NOT NULL`
- Fractional values like `225.5` pass validation, persist as REAL in INTEGER-affinity columns, and return as floats inconsistently with block-creation values
- Fix: change `T1TmUpdate` field types from `float` to `int` (T2a TMs stay `float` — they derive from percentage calculations)

---

### 999.9 — Fix: t2b_payload["exercise"] set to column key instead of exercise name

**Goal:** Correct a latent data bug in `build_prescription` where `t2b_payload["exercise"]` holds the DB column name string rather than the actual exercise name.

- `prescription.py:440` sets `"exercise": t2b_exercise_col` where `t2b_exercise_col` is `"exercise_t2b_squat"` (the key), not `block.get(t2b_exercise_col)` (the value)
- `display_name` is correct; frontend currently never reads `t2b.exercise` so no visible symptom today
- Any future consumer of `prescription.t2b.exercise` (logging, history, API client) receives the column name string
- Fix: change to `"exercise": block.get(t2b_exercise_col)` — one-character fix

---

### 999.10 — Fix: CSP script-src unsafe-inline — externalize inline JS

**Goal:** Remove `'unsafe-inline'` from `script-src` by moving the monolithic inline `<script>` block in `index.html` to an external `.js` file.

- `nginx.conf:8` adds `'unsafe-inline'` to `script-src`; the comment attributes this to inline `<style>` blocks (WR-03) but that's covered by `style-src` — the actual driver is the large inline `<script>` at `index.html:1680`
- `'unsafe-inline'` in `script-src` defeats CSP's XSS protection: any injected inline script executes without restriction
- Correct fix is extracting the script to `app.js` and serving it as a static asset — `script-src 'self'` then covers it without `unsafe-inline`
- A nonce-based approach is an alternative but requires nginx templating; static file extraction is simpler

---

### 999.11 — Fix: healthcheck urlopen has no Python-level timeout

**Goal:** Add an explicit timeout to the `urllib.request.urlopen` call in the Docker healthcheck so the probe fails fast instead of relying entirely on Docker's SIGKILL.

- `docker-compose.yml:10` uses `urlopen('http://localhost:8000/api/v1/health')` with no timeout
- Default socket timeout is `None` (blocking indefinitely); Docker's `timeout: 5s` provides the only bound via SIGKILL
- If the API is alive but a handler is deadlocked, the probe hangs for 5s before Docker kills it and the subprocess holds an open socket during that window
- Fix: `urlopen('http://localhost:8000/api/v1/health', timeout=4)` — raises `socket.timeout` cleanly before Docker's kill fires
