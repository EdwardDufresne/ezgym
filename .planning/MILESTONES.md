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
