# Phase 999: T1 Work-Up Flow — Context

**Status:** BACKLOG
**Source:** Spikes 001-work-up-rm-ux, 002-program-table-corrections, 003-drop-weight-rm-linkage (all VALIDATED 2026-05-18)
**Reference:** `.claude/skills/spike-findings-ezgym/references/t1-work-up-flow.md`

## Goal

Replace the current three-section T1 UI (Warm-Up / RM Attempt / Drop Sets) with two sections:
1. **T1 — Work Up to NRM** — fully free-form, unlimited rows, star toggle identifies the RM attempt
2. **T1 Drop/Working Sets** — auto-calculates weight from starred RM (Block 2) or TM (Block 1)

Fix T1_TABLE week 6 (`find_rm` must be `None`) so week 6 suppresses all T1/T2a sections.

## Decisions

- D-01: Star toggle (★) identifies RM attempt — explicit, not auto-detected
- D-02: `set_type: 'work_up'` for non-starred rows; `'rm_attempt'` for starred — backward-compatible with historical data
- D-03: Pre-filled warmup rows (40/55/70% TM) are dropped entirely — user enters weights manually
- D-04: Delete requires centered confirmation modal (Cancel / Remove)
- D-05: Week 6 — hide both `#section-work-up` and `#section-drops` (pure T3 rest week)
- D-06: Week 12 — show work-up section with "1RM TEST" pill, no drop section
- D-07: Client-side T1_TABLE week 6 must be `null` (mirrors prescription.py fix)

## Scope

**Backend (prescription.py):**
- Set week 6 `find_rm` to `None` in T1_TABLE
- Guard `build_prescription()` to skip T1 assembly when `find_rm is None`

**Frontend (index.html):**
- Remove `#section-warmup` and `#section-rm` HTML
- Add `#section-work-up` with dynamic title and add-set button
- `makeWorkUpRow()` — 5-col grid: set-num / weight / reps / ★ star / ✕ delete
- `renderWorkUpSection()` — handles skip, week-12 pill, hide drops
- `updateDropSection()` — reads starred row weight for Block 2 drop calc
- Update client-side T1_TABLE week 6 constant to `null`

## Estimated Size

Medium — 2 plans (backend wave + frontend wave), ~1 day implementation.
