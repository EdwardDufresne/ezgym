---
gsd_state_version: 1.0
milestone: v1.2
milestone_name: Supplemental Lift Customization
status: ready_to_plan
last_updated: 2026-05-22T23:32:03.558Z
progress:
  total_phases: 11
  completed_phases: 8
  total_plans: 23
  completed_plans: 22
  percent: 73
stopped_at: Phase 21 complete (4/4) — ready to discuss Phase 22
---

# JT2.0 Tracker — Project State

## Current Status

**Milestone:** v1.1 Program Scheme Alignment — ✅ COMPLETE (archived 2026-05-19)

**Milestones:**

- [x] Project context defined (PROJECT.md)
- [x] v1.0 requirements scoped + archived
- [x] v1.0 Roadmap created + archived
- [x] Phase 1 execution — Prescription Engine complete
- [x] Phase 2 execution — Workout Logging UI
- [x] Phase 3 execution — PR Tracking & History
- [x] Phase 4 execution — Data Resilience & Offline
- [x] v1.0 milestone archived (2026-05-17)
- [x] Phase 5–10 execution — UX & lifecycle improvements
- [x] Phase 11 execution — T2a & T3 Prescription Audit
- [x] Phase 12 execution — T1 Drop Set Count Audit
- [x] v1.1 milestone archived (2026-05-19)

**Progress:** [██████████] 96%

## Project Reference

See: `.planning/PROJECT.md` (updated 2026-05-19 after v1.1)

**Core value:** Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.
**Current focus:** Phase 22 — workout stopwatch pause button not visible

## Key Artifacts

| Artifact | Status | Last Updated |
|----------|--------|--------------|
| PROJECT.md | ✓ Updated (v1.1) | 2026-05-19 |
| ROADMAP.md | ✓ Collapsed to milestone view | 2026-05-19 |
| MILESTONES.md | ✓ v1.1 entry added | 2026-05-19 |
| REQUIREMENTS.md | ✗ Archived → milestones/ | 2026-05-19 |
| milestones/v1.1-ROADMAP.md | ✓ Created | 2026-05-19 |
| milestones/v1.1-REQUIREMENTS.md | ✓ Created | 2026-05-19 |

## Environment

- **Working directory:** `/home/edward/git_repos/ezgym`
- **Hosting:** EZServer (home) + VPS (reverse proxy)
- **Domain:** lift.dufresne.fun
- **Traefik:** External network `traefik_proxy` available
- **CrowdSec:** Enabled on VPS
- **Git repo:** Initialized, all planning docs tracked

## Workflow Mode

- Mode: YOLO (auto-approve)
- Granularity: Coarse
- Execution: Parallel
- Git tracking: Yes (planning docs committed)
- Quality gates: Research, Plan Check
- Verifier: Disabled (solo builder)

## Decisions (Persistent)

- JWT auth deferred; Traefik Basic Auth covers single-user case
- Write queue separate from draft — draft is full snapshot, queue is failed requests
- Service worker does NOT cache API responses (data freshness handled by app)
- Banker's rounding verified against Lefever's program tables (banker's tie cases)
- Settings "Save TM" informational only — PUT TM endpoint not built during active block
- `set_type: 'work_up'` for pre-RM sets; historical 'warmup'/'rm_attempt' preserved
- Parametrized reference dict pattern for prescription table regression testing
- Client-side T1/T2A table constants in frontend must be kept in sync with prescription.py
- T2b columns default to empty string; T3C columns default to NULL — distinguishes unconfigured from empty
- T2b skip condition extended to cover blank exercise column — no EXERCISE_DEFAULTS fallback for T2b display_name (21-01)
- EXERCISE_DEFAULTS uses 'if v' guard to skip T3C empty-list slots (prevents KeyError)
- T2B_TABLE uses find_rm-only keys (no TM, no drop-set keys) — working sets at RM weight per D-04
- updateT2bWorkingSection hides section-t2b-working (display=none) in locked state — enables markSectionComplete skip-when-hidden behavior
- T3C save-future API call is non-fatal; T3C renders for current workout even if PUT fails
- T3C sets use set_type='rm' in payload (same as T3A/T3B; Pitfall 7)
- Settings collapsibles use .settings-details CSS class (not IDs) so all 4 sections share one triangle rule set; h3 elements removed, heading text in summary elements
- renderSettings() no longer returns early when appState.block is null — Display/About sections work without an active block; Active Block section shown/hidden based on appState.block
- _summaryBlockId and _summaryCurrentWeek set from appState.block in renderSettings() so rewind/restart handlers work when Settings opened without prior View Progress visit
- T3C excluded from isOptional clear-slot feature — T3C uses NULL absent-state signal; '' suppression path unverified in prescription.py (21-02)
- REQUIRED_EXERCISE_SLOTS allowlist (T1 + T2a keys) gates save guard so optional slots send "" to API while required slots skip blank (21-02)
- T3A/T3B skip-or-set pattern: blank exercise column sets skip:True; non-blank sets display_name from column value; no EXERCISE_DEFAULTS fallback (21-03)
- T3B divider suppressed when T3A is skipped — avoids orphaned label in partial-T3 render (21-04)

## Roadmap Evolution

- Phase 15 added: Settings & UX Polish

## Next Steps

1. Execute Phase 15 (Settings & UX Polish) — 4 plans, 3 waves

---

### Pending Todos (3)

- Make T2 TM editable at any time + rename from "Starting Weight" to "T2 TM"
- Refactor View Progress to read-only — move Edit Exercises + block controls to Settings
- Fix PWA installability (app opens as browser tab)

### Completed (Phase 14) ✅

- Fix Custom… dropdown in Edit Exercises (T2b — no text input appears) → already working; confirmed
- Show T3C slots in Edit Exercises so user can add T3C to block → already working; confirmed
- Fix confirm dialog top-left positioning on mobile → already correct from Phase 7; confirmed
- Style day buttons as primary CTAs on home screen → `.day-btn` accent styling applied
- Remove supersetting mentions from T3 section → 6 string replacements; 0 superset references remain

*Last updated: 2026-05-22 — Phase 21 plan 04 executed: renderT3Section skip-flag handling + outer render guard update*
