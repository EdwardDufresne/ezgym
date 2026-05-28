# JT2.0 Tracker — Milestones

## v1.0 MVP — Shipped 2026-05-17

**Phases:** 1–4 | **Plans:** 15 | **Commits:** 94
**Timeline:** 2026-05-15 → 2026-05-17 (2 days)
**Git range:** ae98a88 → 661b3a4
**LOC shipped:** ~5,490 (Python FastAPI + vanilla HTML/JS)

### Delivered

Complete offline-first PWA for Jacked & Tan 2.0 strength training. Automatic prescription calculation, guided workout logging with real-time drop-set math, PR tracking with historical visibility, and a service-worker / write-queue / draft-recovery offline resilience layer.

### Key Accomplishments

1. **Prescription Engine + 213-test suite** — Full 12-week / 2-block prescription logic with banker's rounding, all T1/T2a/T3 calculations, block lifecycle endpoints, and 181 unit + 32 integration tests covering every week, lift, and edge case
2. **Guided workout PWA** — Vanilla JS single-file app with guided T1→T2a→T3 section flow, real-time drop-set calculation, FAB timer with drift correction, collapsible sections, and PR celebration modal
3. **PR tracking & history screens** — Automatic all-time and block PRs on every workout, PR Board (4-tab, 8-row rep-max table), Block Summary (T1+T2a progression), Block History with tap-to-summary
4. **Offline resilience layer** — Versioned service worker (cache-first), FIFO write queue with apiWrite wrapper, 10s health polling (paused on visibility change), 24h workout draft with blocking recovery modal

### Stats

| Metric | Value |
|--------|-------|
| Phases | 4 |
| Plans | 15 |
| Commits | 94 |
| Files changed | 82 |
| Lines added | ~20,900 |
| Source LOC | ~5,490 |
| Test count | 219 |
| Timeline | 2 days |

### Known Gaps at Close

None. All 81 v1 requirements implemented. Minor accepted gaps:
- Settings "Save TM" button informational only during active block (TM update via Block 1→2 transition flow)
- PWA icons are canvas-generated 1×1 placeholders (loads correctly, no visual design assets)

### Archive

- `.planning/milestones/v1.0-ROADMAP.md` — Full phase details and milestone summary
- `.planning/milestones/v1.0-REQUIREMENTS.md` — All 81 requirements marked complete with phase references

---

## v1.1 Program Scheme Alignment — Shipped 2026-05-19

**Phases:** 5–12 | **Plans:** 16 | **Commits:** 99
**Timeline:** 2026-05-17 → 2026-05-19 (2 days)
**Git range:** 8eb75b2 → 74843eb
**LOC shipped:** ~6,823 (Python FastAPI + vanilla HTML/JS)

### Delivered

Completed two development tracks: (1) UX and lifecycle improvements across Phases 5–10 — timer consolidation, dynamic home screen, full restart/history management with PR recalculation, block lifecycle controls (restart flow, advance-week modal, + Add Set), T1 work-up flow redesign with starred RM, and Settings program blurb; (2) prescription accuracy audit in Phases 11–12 — corrected T2A_TABLE Block 2 weeks 7–11, verified T3 and T1 drop set counts, and locked all three tables in parametrized regression test classes. All 7 v1.1 requirements satisfied; 233 tests passing.

### Key Accomplishments

1. **T1 Work-Up Flow redesign (Phase 9)** — Replaced 3-section T1 UI (Warm-Up / RM Attempt / Drop Sets) with a single free-form "Work Up to NRM" section with ★ star toggle to identify the RM attempt; drop section auto-calculates weight from starred row; Week 6 T1 skip implemented (`find_rm: None` sentinel)
2. **Restart & History Management (Phase 7)** — Week rewind, block restart, and full-cycle restart with all history preserved (abandoned status); Workout Detail view with per-set inline edit/delete and PR recalculation on any T1 set mutation
3. **Block Lifecycle Controls (Phase 8)** — Restart Training Block flow (Settings Danger Zone → TM form → confirm), advance-week auto-modal with next-week preview (auto-fires after 4th workout + chains from PR dismiss), per-section + Add Set button across all sub-blocks
4. **Prescription accuracy audit + regression tests (Phases 11–12)** — Fixed T2A_TABLE Block 2 (weeks 7–11 were mirroring Block 1); verified T3 and T1 drop set counts correct; added `TestT2aPrescriptionAll12Weeks` and `TestT1SetsAllActiveWeeks` parametrized classes — any future table regression fails a named week-specific test
5. **Home Screen Dynamic Labels (Phase 6)** — Two-line day buttons, dynamic TM grid labels, Week N of 12 header, rest-week inline callout

### Stats

| Metric | Value |
|--------|-------|
| Phases | 8 (5–12) |
| Plans | 16 |
| Commits | 99 |
| Files changed | 97 |
| Lines added | ~17,952 |
| Lines removed | ~821 |
| Source LOC | ~6,823 |
| Test count | 233 |
| Timeline | 2 days |

### Known Gaps at Close

- Settings "Save TM" button informational only during active block (no PUT endpoint; TMs updated via Block 1→2 transition)
- PWA icons remain canvas-generated 1×1 placeholders
- Client-side T1_TABLE/T2A_TABLE constants in `frontend/index.html` must be kept in sync with `prescription.py` manually

### Archive

- `.planning/milestones/v1.1-ROADMAP.md` — Full phase details and milestone summary
- `.planning/milestones/v1.1-REQUIREMENTS.md` — All 7 v1.1 requirements marked complete with phase references

---

## v1.2 Supplemental Lift Customization — Shipped 2026-05-28

**Phases:** 13–23 | **Plans:** 25 | **Commits:** 163
**Timeline:** 2026-05-19 → 2026-05-28 (9 days)
**Git range:** 2007f80 → 10bb027
**LOC shipped:** ~8,347 (Python FastAPI + vanilla HTML/JS)

### Delivered

Added T2b (second secondary lift) and T3C (optional third accessory slot) as fully configurable supplemental slots — DB schema, prescription engine, workout sections, Edit Exercises management, and clearable blank-state support. Rebuilt Settings as collapsible UX sections with T2 TM editable at any time. Added a full workout timer (pauseable, saved to DB, displayed in Block History with inline MM:SS edit). Made the PWA properly installable with correct barbell icons. Shipped display/accuracy fixes: T2b exercise names, T2a/T2b label disambiguation, T2b working-sets UX parity with T1, pause button visibility fix.

### Key Accomplishments

1. **T2b + T3C supplemental lift system (Phase 13)** — End-to-end: `T2B_TABLE` prescription constants, `build_prescription()` extension, DB schema (`exercise_t2b_*`, `exercise_t3c` columns), frontend workout sections, Edit Exercises dropdowns
2. **Settings UX overhaul (Phase 15)** — Collapsible 4-section Settings (Active Block / Edit Exercises / Display / About); T2 TM editable at any time with split Save buttons; View Progress made fully read-only
3. **Workout timer system (Phases 20, 22, 23)** — `createElapsedTimer` factory; sticky timer bar; `duration_seconds` in DB; Block History duration display; inline MM:SS PATCH edit; pause button fix; editable MM:SS widget in Complete Workout modal
4. **PWA installability (Phase 16)** — `tools/generate-icons.py` generates 192×192, 512×512, maskable barbell SVG icons; manifest updated; app meets browser install criteria
5. **Clearable optional exercise slots (Phase 21)** — T2b/T3A/T3B can be blanked to "— none —"; backend prescription skip propagated through to frontend section rendering
6. **T2b display accuracy + T2b UX parity (Phases 18, 19)** — Exercise name shown in section header and body; T2a/T2b label disambiguation; T2b working sets use `editableDefault` (same as T1, not ghost-value read-only)

### Stats

| Metric | Value |
|--------|-------|
| Phases | 11 (13–23) |
| Plans | 25 |
| Commits | 163 |
| Files changed | 234 |
| Lines added | ~19,518 |
| Lines removed | ~524 |
| Source LOC | ~8,347 |
| Timeline | 9 days |

### Known Gaps at Close

- `handleSaveT1TMs` discards server response body (999.7)
- `T1TmUpdate` model uses `float` instead of `int` (999.8)
- `t2b_payload["exercise"]` holds column key not exercise name (999.9)
- CSP `script-src unsafe-inline` not yet removed (999.10)
- Docker healthcheck has no Python-level timeout (999.11)

### Archive

- `.planning/milestones/v1.2-ROADMAP.md` — Full phase details and milestone summary
- `.planning/milestones/v1.2-REQUIREMENTS.md` — All 13 v1.2 requirements marked complete with phase references
