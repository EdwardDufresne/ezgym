---
gsd_state_version: 1.0
milestone: v1.3
milestone_name: Analytics & Resilience
status: Awaiting next milestone
last_updated: "2026-06-12T00:00:00.000Z"
last_activity: 2026-06-12 — Milestone v1.3 Analytics & Resilience archived
progress:
  total_phases: 8
  completed_phases: 8
  total_plans: 15
  completed_plans: 15
  percent: 100
---

# JT2.0 Tracker — Project State

## Current Status

**Milestone:** v1.3 Analytics & Resilience — ✅ COMPLETE (archived 2026-06-12)

**Milestones:**

- [x] v1.0 MVP archived (2026-05-17) — Phases 1–4
- [x] v1.1 Program Scheme Alignment archived (2026-05-19) — Phases 5–12
- [x] v1.2 Supplemental Lift Customization archived (2026-05-28) — Phases 13–23
- [x] v1.3 Analytics & Resilience archived (2026-06-12) — Phases 24–32

**Progress:** [████████████████████] 100% — 4 milestones shipped

## Project Reference

See: `.planning/PROJECT.md` (updated 2026-06-12 after v1.3)

**Core value:** Enable garage-gym strength training with automatic program periodization, real-time drop-set calculation, and offline-first data resilience.
**Current focus:** Planning v2.0

## Key Artifacts

| Artifact | Status | Last Updated |
|----------|--------|--------------|
| PROJECT.md | ✓ Updated (v1.3) | 2026-06-12 |
| ROADMAP.md | ✓ v1.3 collapsed, v2.0 planned | 2026-06-12 |
| MILESTONES.md | ✓ v1.3 entry added | 2026-06-12 |
| REQUIREMENTS.md | ✗ Archived → milestones/ (removed at v1.1) | 2026-05-19 |
| milestones/v1.3-ROADMAP.md | ✓ Created | 2026-06-12 |
| RETROSPECTIVE.md | ✓ v1.3 section added | 2026-06-12 |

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
- Settings collapsibles use .settings-details CSS class (not IDs) so all 4 sections share one triangle rule set
- renderSettings() no longer returns early when appState.block is null — Display/About sections work without active block
- _summaryBlockId and _summaryCurrentWeek set from appState.block in renderSettings()
- T3C excluded from isOptional clear-slot feature — T3C uses NULL absent-state signal
- REQUIRED_EXERCISE_SLOTS allowlist (T1 + T2a keys) gates save guard
- T3A/T3B skip-or-set pattern: blank exercise column sets skip:True; non-blank sets display_name
- T3B divider suppressed when T3A is skipped
- T1 TM fields use int (not float) — T1 training maxes are whole numbers; T2a TM fields remain float (30-02)
- t2b_payload exercise field uses block.get(t2b_exercise_col) — same as display_name (30-03)
- Inline JS extracted to frontend/app.js; nginx CSP script-src 'unsafe-inline' removed (30-04)
- Docker healthcheck urlopen uses timeout=5 to prevent Python-level hang (30-05)
- Chart.js loaded from CDN for progression chart — acceptable for single-user home use (25)
- applyGhostRepBehavior for T1/T2a reps ghost-fill — else-if ensures saved values override (32)
- Offline workout queuing via write-queue post-submit; "status:queued" draft distinguishes pending-sync from resume-workout (29)

## Deferred Items

Items acknowledged and deferred at milestone close on 2026-06-12:

| Category | Item | Status |
|----------|------|--------|
| uat_gap | Phase 29: 29-HUMAN-UAT.md — offline workout resume flow (5 scenarios require live browser + DevTools offline) | partial |
| verification_gap | Phase 29: 29-VERIFICATION.md — offline workflow verification (4 checks require live browser session) | human_needed |

Known deferred items at close: 2

## Next Steps

1. `/gsd:new-milestone` — define v2.0 scope, requirements, roadmap
