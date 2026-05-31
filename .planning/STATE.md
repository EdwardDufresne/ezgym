---
gsd_state_version: 1.0
milestone: v1.3
milestone_name: Supplemental Lift Customization
status: ready_to_plan
last_updated: 2026-05-31T22:19:38.087Z
progress:
  total_phases: 17
  completed_phases: 15
  total_plans: 37
  completed_plans: 38
  percent: 88
stopped_at: Phase 28 complete (1/1) — ready to discuss Phase 29
---

# JT2.0 Tracker — Project State

## Current Status

**Milestone:** v1.2 Supplemental Lift Customization — ✅ COMPLETE (archived 2026-05-28)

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
- [x] Phase 13 execution — T2b/T3C supplemental lift system
- [x] Phase 14 execution — Bug Fixes & Quick Wins
- [x] Phase 15 execution — Settings & UX Polish
- [x] Phase 16 execution — PWA Installability Fix
- [x] Phase 17 execution — View Progression Button Color
- [x] Phase 18 execution — T2b/T2a Display Fixes + Edit Exercises Collapsible
- [x] Phase 19 execution — T2b Working Sets Display
- [x] Phase 20 execution — Workout Timer
- [x] Phase 21 execution — Remove T2b Exercise Assignment
- [x] Phase 22 execution — Workout Stopwatch Pause Button Fix
- [x] Phase 23 execution — Editable Workout Duration Display
- [x] v1.2 milestone archived (2026-05-28)

**Progress:** [          ] 0% (v1.3 not yet scoped)

## Project Reference

See: `.planning/PROJECT.md` (updated 2026-05-28 after v1.2)

**Core value:** Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.
**Current focus:** Phase 29 — offline workout resume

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
- T1 TM fields use int (not float) — T1 training maxes are whole numbers; T2a TM fields remain float (fractional dumbbell/BSS weights valid) (30-02)
- t2b_payload exercise field uses block.get(t2b_exercise_col) — same as display_name (30-03)
- Inline JS extracted to frontend/app.js; nginx CSP script-src 'unsafe-inline' removed; style-src 'unsafe-inline' preserved (30-04)
- Docker healthcheck urlopen uses timeout=5 to prevent Python-level hang when FastAPI service is degraded (30-05)

## Roadmap Evolution

- Phase 15 added: Settings & UX Polish

## Next Steps

1. Execute Phase 28 — Volume Tracking (Tonnage) — 1 plan, ready to execute
2. Define v1.3 requirements — promote items from backlog (999.1–999.11)
3. Create v1.3 roadmap

---

### Completed (v1.2) ✅

- T2b + T3C supplemental lift system (Phases 13–14)
- Settings UX overhaul: collapsible sections, T2 TM editable, View Progress read-only (Phase 15)
- PWA installability: correct barbell icons (Phase 16)
- View Progression button color consistency (Phase 17)
- T2b/T2a display fixes + Edit Exercises collapsible (Phase 18)
- T2b working sets UX parity with T1 (Phase 19)
- Workout timer: pauseable, saved to DB, Block History display + MM:SS edit (Phases 20, 23)
- Clearable optional exercise slots: T2b/T3A/T3B "— none —" (Phase 21)
- Pause button visibility fix (Phase 22)

*Last updated: 2026-05-31 — Phase 28 planned: 1 plan (028-01) covering tonnage LEFT JOINs in get_block_workouts and Block History card render*
