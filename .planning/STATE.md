---
gsd_state_version: 1.0
milestone: v1.2
milestone_name: Supplemental Lift Customization
status: in_progress
last_updated: "2026-05-19T20:46:40.764Z"
progress:
  total_phases: 1
  completed_phases: 0
  total_plans: 4
  completed_plans: 2
  percent: 25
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

**Progress:** [████████████] 100%

## Project Reference

See: `.planning/PROJECT.md` (updated 2026-05-19 after v1.1)

**Core value:** Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.
**Current focus:** Phase 13 — mid-program-supplemental-lift-customization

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
- EXERCISE_DEFAULTS uses 'if v' guard to skip T3C empty-list slots (prevents KeyError)
- T2B_TABLE uses find_rm-only keys (no TM, no drop-set keys) — working sets at RM weight per D-04

## Next Steps

1. Execute Phase 13 Plan 02 — extend blocks.py/main.py for T2b/T3C column support

---

*Last updated: 2026-05-19 — Phase 13 Plan 01 complete (DB + prescription foundation)*
