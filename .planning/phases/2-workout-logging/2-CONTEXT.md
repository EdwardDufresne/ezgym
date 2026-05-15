# Phase 2: Workout Logging UI — Implementation Context

**Phase:** 2 · **Name:** Workout Logging UI  
**Goal:** Build the guided workout screen, set entry UI, rest timer, and integrate with Phase 1 prescription engine.

**Date:** 2026-05-15  
**Status:** Context updated — ready for research and planning

---

<domain>
## Phase Boundary

Workout Logging UI is the primary user-facing feature. It delivers:

- Home screen: Current block/week, TM grid, 4 day buttons with completion tracking (checkmarks), TM settings
- Workout screen: Guided section flow (T1 warmup → T1 RM → T1 drops → T2a → T3A/T3B superset → notes)
- Section collapse/expand: Auto-collapse on completion, manual toggle always available
- Set entry: Row-based UI with inline inputs [Weight] [Reps] [RPE] [Delete]; native keyboard on tap
- Rest timer: FAB in bottom right (configurable to turn off); tap to expand/collapse
- PR celebration: Modal shown on new PRs after workout submit
- Settings screen: TM editing with warning during active block

Offline-first data (localStorage draft + write queue) is Phase 4. Phase 2 assumes online/server-connected operation for testing.

</domain>

<decisions>
## Implementation Decisions

### Visual Design Language

- **D-01:** Dark theme. Background `#111111`, primary text `#f0f0f0`, secondary text `#888888`.
- **D-02:** Accent color: electric blue `#3b82f6`. Used for buttons, active states, highlights, timer, PR badges.
- **D-03:** Typography: system font stack — `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`. No external font CDN (aligns with no-build-step decision).
- **D-04:** Minimum font size 14px everywhere (per UI-04). RM attempt display uses large text (32px+).
- **D-05:** All tap targets minimum 44px height (per UI-03).

### Empty State / First Load

- **D-06:** When no active block exists, home screen renders with `---` placeholders in block/week and TM grid.
- **D-07:** A single prominent "▶ Start Block 1" button (accent color) replaces the 4 day buttons.
- **D-08:** Tapping "Start Block 1" opens a TM entry form (T1 TMs + T2a starting weights); on submit calls `POST /api/v1/blocks` and transitions to the normal home screen.
- **D-09:** "View PRs" and "Block History" buttons remain visible in empty state (they gracefully show empty states).

### Section Collapse/Expand Behavior

- **D-10:** Sections auto-collapse on completion; manual toggle always available via section header tap.
- **D-11:** Collapsed state shows section name + checkmark and a brief summary (e.g., "T1 Warmup: 4 sets complete").
- **D-12:** All sections remain fully editable after collapse — no read-only lock.
- **D-13:** Sections render in order: T1 Warmup → T1 RM → T1 Drops → T2a → T3 Superset → Notes → Complete.

### Set Input UI Pattern

- **D-14:** Row-based structure: `Set N: [Weight] [Reps] [RPE] [Delete]` per row.
- **D-15:** `<input type="number" inputmode="decimal">` for weight; `inputmode="numeric"` for reps and RPE.
- **D-16:** Browser/OS handles all numeric keyboard UX. No custom number pickers.
- **D-17:** Delete removes the set row immediately; no undo.

### Drop Set Calculation UX

- **D-18:** After T1 RM weight+reps are logged, the T1 Drops section auto-expands below with calculated weights pre-filled.
- **D-19:** Pre-filled weight fields use the editable default pattern: focusing a weight field clears it for manual override; blurring without input restores the calculated value. This lets users quickly accept the calculation (just enter reps) or override any individual drop weight without friction.
- **D-20:** Final drop set is AMRAP — marked with an asterisk or "AMRAP" label; reps are required before the section can be marked complete.
- **D-21:** Calculation is client-side, real-time. No API round-trip needed (prescription data already loaded).

### T3 Superset Display

- **D-22:** T3A and T3B appear together in a single "T3 Superset" collapsible section.
- **D-23:** Inside the section: T3A exercise block, a visual divider ("⁓⁓ superset pair ⁓⁓"), then T3B exercise block.
- **D-24:** One shared rest timer at the bottom of the T3 Superset section (not the global FAB — within the section).
- **D-25:** Nordic curl negatives (T3A on squat day) use the quality-rating variant: `[reps] [slow/moderate/fast]` selector instead of weight field.

### Rest Timer (FAB)

- **D-26:** Floating Action Button (FAB), 56px diameter, bottom-right of workout screen.
- **D-27:** Shows current timer state: stopped ("0:00"), running ("2:45"), done (checkmark).
- **D-28:** Tap to expand: shows start/pause/reset, presets (30s, 1m, 3m, 4m), custom input.
- **D-29:** Global setting in Settings screen: "Show rest timer FAB" (default: on). When off, FAB hidden entirely.

### Home Screen Day Tracking

- **D-30:** Each day button (Squat, Bench, Deadlift, OHP) shows a checkmark (✓) or filled accent dot when logged this week.
- **D-31:** Tapping a logged day shows modal: "You already logged [Day] this week. Start again?" with Cancel / Confirm.
- **D-32:** Confirm navigates to fresh workout screen (Phase 4 will add draft recovery; Phase 2 starts fresh).

### Claude's Discretion

- Exact layout of the home screen TM grid (2×2 is implied by UI-01 but exact styling is open).
- Loading state treatment: simple spinner or skeleton is fine; no specific preference stated.
- Error display for API failures: standard alert/toast pattern; specifics left to planner.
- Navigation between Home / Workout / Settings: single-page view switching (show/hide) is consistent with the no-build-step, single `index.html` decision.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project Context
- `.planning/PROJECT.md` — Project context, core value, builder profile, hosting infrastructure
- `.planning/REQUIREMENTS.md` — Full v1 requirements, including all UI/UX specs (UI-01 through UI-10, LOG-01 through LOG-11)
- `.planning/ROADMAP.md` — Phase structure, Phase 2 success criteria, dependencies between phases

### Prior Phase Decisions
- `.planning/phases/1-prescription-engine/1-CONTEXT.md` — Phase 1 decisions: T2a calculation, error handling, block transition workflow, API response structure

### Program Specification
- `requirements.md` (at repo root) — User's original detailed program spec (T2a TM rules, RM calculation logic, T3 superset structure)

</canonical_refs>

<code_context>
## Existing Code Insights

### Phase 1 Creates (Phase 2 Consumes)
- `api/main.py` — FastAPI application with all endpoints; Phase 2 fetches from it
- Response structure: JSON with ISO 8601 timestamps, clear field names
- Error responses: JSON `{"error": "message", "code": "ERROR_CODE"}`

### Key API Calls Phase 2 Makes
1. `GET /api/v1/blocks/{block_id}` — Current block info (week, day, TM values) for home screen
2. `GET /api/v1/prescription/{week}/{day}` — Full workout prescription for workout screen
3. `POST /api/v1/workouts` — Submit completed workout; returns any new PRs
4. `PUT /api/v1/blocks/{block_id}/transition-to-block-2` — Called from home screen when user starts Block 2
5. `POST /api/v1/blocks` — Called on first-load TM entry to create the initial block

### Phase 2 Creates
- `index.html` — Single-page application with all HTML/CSS/JS inline; no build step
- Views: Home, Workout, Settings (PR board and Block History are Phase 3)

### Established Patterns
- No framework: vanilla HTML/CSS/JS — no React, no Vue, no bundler
- Single `index.html` — everything inline or referenced from nginx static serving
- Async/await for all API calls; graceful error display (offline resilience is Phase 4)

</code_context>

<specifics>
## Specific Ideas

- **Drop set editable defaults:** Focus a pre-filled weight field → clears for typing; blur without input → restores calculated weight. This is the key interaction for the drop set UX.
- **T3 Nordic curl quality:** Quality selector should be a button group or segmented control (`[slow] [moderate] [fast]`), not a text field — one-tap selection is faster in a garage gym.
- **FAB timer always visible:** Timer FAB should stay visible while scrolling through the workout screen (position: fixed or sticky).

</specifics>

<deferred>
## Deferred Ideas

- **Per-movement weight history** — Show previous weights for reference before logging; logged as v2 backlog
- **Exercise substitution UI** — Swap T2a/T3 exercises per day; out of scope for v1
- **Offline draft recovery** — localStorage draft restoration on reload is Phase 4, not Phase 2

</deferred>

---

## Open Questions for Research

Researcher should investigate and report back:

1. **Native keyboard behavior on iOS vs Android** — Do numeric pickers behave consistently? Any issues with decimal input for weights? Does `inputmode` work on all browsers/devices?
2. **PWA installation and native controls** — When app is installed as PWA, do native numeric keyboards still appear?
3. **Editable default input pattern** — What's the cleanest vanilla JS implementation of "clear on focus, restore on blur if empty"? Any gotchas with mobile keyboard events?

---

## Summary for Downstream Agents

**Researcher:** Focus on native keyboard behavior across iOS/Android/PWA, the editable default input pattern implementation, and any T3 superset UX patterns in other logging apps.

**Planner:** Dark theme with electric blue accent, system fonts. Empty state uses "Start Block 1" CTA. Sections auto-collapse. Set entry is row-based with native keyboard. Drop sets auto-expand with editable defaults. T3 is one unified superset section with shared timer. Rest timer is a FAB. Design the UI with these constraints in mind.

---

*Last updated: 2026-05-15 — Phase 2 context updated with visual design, empty state, drop set UX, and T3 superset decisions*
