# Phase 2: Workout Logging UI — Implementation Context

**Phase:** 2 · **Name:** Workout Logging UI  
**Goal:** Build the guided workout screen, set entry UI, rest timer, and integrate with Phase 1 prescription engine.

**Date:** 2026-05-15  
**Status:** Context captured, ready for research and planning

---

## Domain

Workout Logging UI is the primary user-facing feature. It delivers:

- Home screen: Current block/week, TM grid, 4 day buttons with completion tracking (checkmarks), TM settings
- Workout screen: Guided section flow (T1 warmup → T1 RM → T1 drops → T2a → T3A/3B → notes)
- Section collapse/expand: Auto-collapse on completion, manual toggle always available
- Set entry: Row-based UI with inline inputs [Weight] [Reps] [RPE] [Delete]; native keyboard on tap
- Rest timer: FAB in bottom right (configurable to turn off); tap to expand/collapse, always closeable
- PR celebration: Modal shown on new PRs after workout submit
- Settings screen: TM editing with warning during active block

Offline-first data (localStorage draft + write queue) is Phase 4. Phase 2 assumes online/server-connected operation for testing.

---

## Canonical References

Downstream agents must read before acting:

- `.planning/PROJECT.md` — Project context, core value, builder profile
- `.planning/REQUIREMENTS.md` — Full v1 requirements, including all UI/UX specs (UI-01 through UI-10)
- `.planning/ROADMAP.md` — Phase structure, Phase 2 success criteria
- `.planning/phases/1-prescription-engine/1-CONTEXT.md` — Phase 1 decisions (T2a calculation, error handling, block transition workflow)
- `requirements.md` (at repo root) — User's original detailed program spec

---

## Code Context

Phase 1 creates `api/main.py` with FastAPI endpoints. Phase 2 creates:

- `index.html` — Single-page application with all HTML/CSS/JS inline
- Sections: Home view, Workout view, Settings view, PR board view (v3), Block history (v3)
- localStorage for draft workout state (per Phase 4 design)
- Fetch calls to Phase 1 API endpoints (prescription, workout submit, block info)

**Key patterns from Phase 1 to use in Phase 2:**
- Response structure: JSON with ISO 8601 timestamps, clear field names
- Error codes: 4xx for client errors, 5xx for server
- Async/await for all API calls; graceful offline behavior (phase 4 escalates with service worker)

---

## Locked Decisions

### Section Collapse/Expand Behavior

**Decision:** Sections auto-collapse on completion; manual toggle always available.

**Behavior:**
- When section complete (all inputs valid and user submits), header collapses the section automatically
- User can tap section header anytime to toggle expanded/collapsed state
- Collapsed state shows section name + checkmark or summary (e.g., "T1 Warmup: 2x5@45%")
- All sections remain editable after collapse (no read-only state)

**Why:** Auto-collapse provides clear progression feedback while manual toggle allows user to re-visit/adjust earlier sections without friction.

### Set Input UI Pattern

**Decision:** Row-based structure with native keyboard interaction.

**Layout:**
```
Set 1: [Weight] [Reps] [RPE] [Delete]
Set 2: [Weight] [Reps] [RPE] [Delete]
Set 3: [Weight] [Reps] [RPE] [Delete]
```

**Interaction:**
- Tap any input field (weight, reps, RPE) → native numeric keyboard picker appears
- Input type `<input type="number" inputmode="decimal">` for weight; `inputmode="numeric"` for reps/RPE
- Browser/OS handles all picker UX (increment buttons, haptics, decimal support)
- Delete button removes set from UI; no undo

**Why:** Row-based is compact and scannable (aligns with gym notebook experience). Native keyboard is fast, familiar, and requires no custom code.

### Rest Timer Placement & Toggle

**Decision:** Floating Action Button (FAB) in bottom right, configurable to disable globally.

**Placement:**
- FAB appears bottom-right corner of workout screen
- Always visible when scrolling through sets
- 56px diameter (Material Design standard)
- Shows current timer state (stopped: "0:00", running: "2:45", done: checkmark)

**Toggle behavior:**
- Tap FAB to expand into full timer UI (start/pause/reset buttons, preset intervals 30s/1m/3m/4m, custom input)
- Tap again to collapse back to FAB
- Always closeable; timer doesn't auto-expand on set completion

**Global configuration:**
- Settings screen includes toggle: "Show rest timer FAB" (default: on)
- When disabled, FAB hidden entirely; user tracks rest manually

**Why:** FAB is minimal and doesn't interrupt workflow. Configurable means power users can disable if they prefer manual tracking. Tap-control gives user agency.

### Home Screen Day Tracking

**Decision:** Checkmarks on day buttons; allow restart with confirmation dialog.

**Visual indicator:**
- Each day button (Squat, Bench, Deadlift, OHP) displays a checkmark (✓) or filled circle when a workout exists for that day this week
- Checkmark overlaid on button or beside label (design details in Phase 2 planning)
- Non-logged days show no indicator

**Duplicate day (restart) behavior:**
- User can tap a day that's already logged this week
- Modal confirmation appears: "You already logged [Day] this week. Start again?"
  - "Cancel" → dismiss modal, stay on home screen
  - "Confirm" → navigate to workout screen with existing workout loaded (Phase 4: draft recovery) or blank form (Phase 2: fresh start)
- API accepts overwrites (no rejection); frontend provides UX guard

**Why:** Checkmarks are instant visual feedback. Confirmation dialog prevents accidental restarts while honoring permissive error handling from Phase 1.

---

## Open Questions for Research

Researcher should investigate and report back:

1. **Native keyboard behavior on iOS vs Android** — Do numeric pickers behave consistently? Any issues with decimal input for weights? Does inputmode work on all browsers/devices?

2. **PWA installation and native controls** — When app is installed as PWA (home screen icon), do native numeric keyboards still appear? Any differences vs. browser tab?

3. **Gym usability patterns** — Are row-based set inputs and checkmarks actually optimal for mobile under real conditions (sweat, gloves, one-handed use)? Any accessibility concerns?

---

## Deferred Ideas (Not Phase 2)

These came up during discussion but belong in later phases:

- **Per-movement weight history** — Show previous weights for reference; logged as v2 backlog
- **Exercise substitution UI** — Let users swap T2a/T3 exercises per day; out of scope for v1

---

## Integration Points with Phase 1

**API calls Phase 2 makes to Phase 1:**

1. `GET /api/v1/blocks/{block_id}` — Fetch current block info (week, day, TM values)
2. `GET /api/v1/prescription/{week}/{day}` — Fetch prescribed weights and structure for workout screen
3. `POST /api/v1/workouts` — Submit completed workout with all set data
4. `GET /api/v1/blocks/{block_id}/summary` — For block summary before Phase 4 PR board (Phase 3)
5. `PUT /api/v1/blocks/{block_id}/transition-to-block-2` — Called when user clicks "Start Block 2" on home screen

**Data structure expectations from Phase 1:**
- Block state includes: `block_number`, `current_week`, `status` (active/complete)
- Prescription includes: T1 RM target, drop set percentages, drop set counts, T2a prescribed weights per movement
- Response timestamps: ISO 8601 format
- Error responses: JSON `{"error": "message", "code": "ERROR_CODE"}`

---

## Summary for Downstream Agents

**Researcher:** Focus on native keyboard behavior across iOS/Android, PWA installation gotchas, and gym usability patterns for set entry UI.

**Planner:** Sections auto-collapse on completion with manual toggle. Set entry is row-based with native keyboard. Rest timer is FAB (configurable). Home screen shows checkmarks; duplicate day allows restart with confirmation. Design the UI with these contracts in mind.

---

*Last updated: 2026-05-15 — Phase 2 context captured*
