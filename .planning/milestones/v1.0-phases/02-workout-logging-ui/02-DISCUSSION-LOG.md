# Phase 2: Workout Logging UI — Discussion Log

**Phase:** 2 · **Date:** 2026-05-15 · **Participants:** Edward (user), Claude (assistant)

---

## Areas Discussed

### 1. Workout Section Collapse/Expand

**Gray area:** How should sections (T1 warmup, T1 RM, T1 drops, T2a, T3A/3B, notes) behave when complete?

**Options presented:**
- Auto-behavior: Auto-collapse vs. Stay open vs. Manual only
- Toggle: Allow manual toggle vs. Read-only after complete

**User selections:**
- Auto-behavior: **Auto-collapse when section complete** (clear progression through workout)
- Toggle: **Allow manual collapse/expand** (user can re-open any section, anytime)

**Rationale:**
- Auto-collapse provides clear guidance and visual feedback that a section is done
- Manual toggle allows user to review/adjust earlier sections without friction
- Balances guided workflow with user control

**Implementation note:** Each section has an auto-collapse trigger when all inputs valid and submitted; user can always tap section header to toggle collapsed/expanded state.

---

### 2. Set Input UI Pattern

**Gray area:** How should users enter reps, weight, and RPE per set (rows vs cards vs inline)?

**Options presented:**
- Structure: Row-based (horizontal) vs. Card-based (vertical per set) vs. Inline-edit (tap to edit)
- Interaction: Native keyboard vs. Custom picker vs. Text-only

**User selections:**
- Structure: **Row-based** (inputs in horizontal row per set)
- Interaction: **Native keyboard** (system numeric picker)

**Rationale:**
- Row-based is compact and scannable; aligns with gym notebook experience
- Native keyboard is fast and familiar; device handles all picker UX
- Reduces custom code and leverages browser/OS capabilities

**Implementation note:** Each set displays as [Weight] [Reps] [RPE] [Delete] horizontally. Tap any input to trigger native numeric picker.

---

### 3. Rest Timer UX

**Gray area:** Where should rest timer live and how should it toggle?

**Options presented:**
- Placement: FAB (bottom right) vs. Fixed footer bar vs. Inline in workout
- Toggle: Tap-controlled vs. Auto-expand on start vs. Auto-collapse on finish

**User selections:**
- Placement: **FAB in bottom right, configurable to turn off globally** (always accessible, minimal space, but user can disable in settings)
- Toggle: **Tap to expand/collapse (always closeable)** (user maintains full control)

**Rationale:**
- FAB doesn't interrupt workout flow but remains accessible
- Configurable means user can hide it if they prefer manual rest tracking
- Tap-control gives user agency; timer doesn't auto-expand unexpectedly

**Implementation note:** FAB toggles between compact (timer status only) and expanded (full timer UI). Settings page includes checkbox to hide FAB globally.

---

### 4. Home Screen Day Tracking

**Gray area:** How should users see which days are logged, and can they re-log a day?

**Options presented:**
- Visual indicator: Checkmarks vs. Progress counter vs. Color-coded buttons
- Duplicate logging: Allow with confirmation vs. Disable logged days vs. Allow without confirmation

**User selections:**
- Visual indicator: **Checkmarks on day buttons** (tick or filled circle on logged days)
- Duplicate logging: **Allow restart with 'Already logged. Restart?' confirmation dialog**

**Rationale:**
- Checkmarks are instant visual feedback; user knows at a glance which days are done
- Confirmation dialog prevents accidental restarts while honoring permissive error handling
- Aligns with decision to allow overwrites at API level; frontend adds UX guard

**Implementation note:** Day buttons display checkmark or filled indicator when workout exists for that day this week. Tapping a logged day triggers modal confirmation before proceeding.

---

## Deferred Ideas

- **Per-movement weight history** — User mentioned tracking previous weights for reference; logged as v2 backlog, not Phase 2
- **Exercise substitution UI** — Out of scope for v1; noted for Phase 3+ or v2

---

## Outstanding Questions for Research

1. Gym usability testing — Are row-based inputs and checkmarks actually optimal for mobile gym use under real conditions (sweat, gloves, distractions)?
2. Native keyboard behavior — How do numeric pickers behave on iOS vs. Android? Any edge cases (decimal input, negative numbers)?
3. Service worker + PWA install icon — Does native keyboard still work reliably when app is installed as PWA vs. browser tab?

---

## Next Steps

→ Create 2-CONTEXT.md with locked Phase 2 decisions
→ Run `/gsd:plan-phase 2` to create detailed PLAN.md

---

*Log generated: 2026-05-15*
