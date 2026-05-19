# Phase 13: Supplemental Lift Customization - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-19
**Phase:** 013-supplemental-lift-customization
**Areas discussed:** T2b scope, "Extra lifts" meaning, Mid-block swap UI, Swap history behavior

---

## T2b Scope

| Option | Description | Selected |
|--------|-------------|----------|
| T3 only (no T2b) | Phase 13 covers T3 swapping only; T2b is a separate later phase | |
| T2b included | Phase 13 adds both T3 customization AND a T2b slot | ✓ |
| T2b in same milestone, next phase | Phase 13 = T3; Phase 14 = T2b; both in v1.2 | |

**User's choice:** T2b included in Phase 13.

---

### T2b prescription structure

| Option | Description | Selected |
|--------|-------------|----------|
| Same table as T2a, separate TM | T2b mirrors T2a model with its own TM per movement | |
| Fixed rep/set scheme, no TM | Simpler flat scheme like extended T3 | |
| RM-find + AMRAP working sets | Week-by-week RM targets; after RM found, 3 AMRAP sets at RM weight | ✓ |

**User's choice (free text):** "T2b operates similarly to T1 in that each week has a RM goal with work up sets. Once the RM is found for the day's prescribed number of reps, that weight is used for 3 working sets AMRAP. Based on the Lefever post, the RM target week over week is: 15, 12, 10, 8, 6, Rest week at the end of block 1, 12, 10, 8, 6, 0 for rest in week 11, 0 for testing final 1RM in week 12."

---

### T2b working set calculation

| Option | Description | Selected |
|--------|-------------|----------|
| At the RM weight itself | 3×AMRAP at the weight the RM was found | ✓ |
| At a percentage of TM | T2b has own TM; working sets = TM × % | |
| At a percentage of RM weight | Similar to T1 Block 2 | |

**User's choice:** At the RM weight itself.

---

### T2b TM and rest weeks

| Option | Description | Selected |
|--------|-------------|----------|
| No TM; week 11 = rest; week 12 = 1RM test | ✓ | ✓ |
| No TM; week 11 = 1RM test; week 12 = rest | | |
| Has a TM | | |

**User's choice:** No TM. Week 11 = rest. Week 12 = 1RM test.

---

### T2b slots

| Option | Description | Selected |
|--------|-------------|----------|
| One per training day (4 total) | Squat, bench, deadlift, OHP each get their own T2b slot | ✓ |
| Single T2b movement across all days | One exercise done every day | |

**User's choice:** One T2b slot per training day (4 total).

---

### T2b workout screen order

| Option | Description | Selected |
|--------|-------------|----------|
| After T2a, before T3 | T1 → T2a → T2b → T3 | ✓ |
| After T3 | T1 → T2a → T3 → T2b | |
| Separate section at end | T2b as finisher | |

**User's choice:** After T2a, before T3.

---

### T2b work-up UI

| Option | Description | Selected |
|--------|-------------|----------|
| Same as T1 (free-form, star toggle, add sets manually) | Reuses existing work-up component | ✓ |
| Simpler — single RM weight input | One row to record RM | |
| Same as T3 — pre-filled rows with rep target | No work-up section | |

**User's choice:** Same free-form work-up UI as T1.

---

## "Extra Lifts" Meaning

| Option | Description | Selected |
|--------|-------------|----------|
| Mid-block exercise swap for T3A/T3B | No new slots; just ability to swap exercises mid-block | |
| Add a T3C slot per day | Third T3 slot per day | ✓ |
| Both: swap + T3C | | |

**User's choice:** Add a T3C slot per day.

---

### T3C mandatory vs optional

| Option | Description | Selected |
|--------|-------------|----------|
| Optional — user enables T3C per day | T3C only appears when user adds it | ✓ |
| Mandatory — always shown | T3C always visible | |

**User's choice:** Optional per day.

---

### T3C prescription

| Option | Description | Selected |
|--------|-------------|----------|
| Same MRS structure as T3A/T3B | Week-by-week rep target + MRS | ✓ |
| Fixed scheme, no weekly change | Flat 3×10 | |
| Free-form, no prescription | Volume tracking only | |

**User's choice:** Same MRS structure as T3A/T3B.

---

### T3C add trigger

| Option | Description | Selected |
|--------|-------------|----------|
| "+ Add T3C" button at bottom of T3 section | Inline in workout | ✓ |
| Via Settings before workout | Pre-configured | |
| In Manage Block screen | Block management only | |

**User's choice:** "+ Add T3C" button at bottom of T3 section.

---

### T3C add flow

| Option | Description | Selected |
|--------|-------------|----------|
| Name exercise, then offer "Save for future workouts?" | ✓ | ✓ |
| Inline input, no save prompt | | |
| Modal with picker + persist toggle | | |

**User's choice:** Prompt exercise name, then "Save for all future [Day] workouts? Yes / Just this once."

**Notes:** User specified: "We need a way for users to either add a T3C to just the current open workout, or add also to all future workouts for that day."

---

## Mid-Block Swap UI

| Option | Description | Selected |
|--------|-------------|----------|
| Settings screen — new "Exercises" section | Alongside TMs in Settings | |
| Home screen expandable section | Extend existing Customize Exercises | |
| Manage Block screen | Via block management view | ✓ |

**User's choice:** Manage Block screen.

---

### Manage Block exercise edit presentation

| Option | Description | Selected |
|--------|-------------|----------|
| Collapsible "Edit Exercises" section with all slots | Same pattern as Customize Exercises at block creation | ✓ |
| Per-slot edit buttons inline | Pencil icon per slot | |
| Full-screen modal | | |

**User's choice:** Collapsible section with all slots, "Save exercises" button.

---

### Save confirmation

| Option | Description | Selected |
|--------|-------------|----------|
| No confirmation — save directly | ✓ | ✓ |
| Confirmation modal | Extra friction | |
| Toast only on success | | |

**User's choice:** No modal. Save button → toast on success.

---

## Swap History Behavior

| Option | Description | Selected |
|--------|-------------|----------|
| Keep old name on historical sets (forward-only swap) | Already-logged sets unaffected | ✓ |
| Retroactively rename all block sets | Cleaner summary | |
| User chooses at swap time | Two-button choice | |

**User's choice:** Forward-only swap — old sets keep their logged exercise name.

---

### Block summary changes

| Option | Description | Selected |
|--------|-------------|----------|
| No change — show whatever was logged | ✓ | ✓ |
| Group by new exercise name | | |
| Show old → new transition | | |

**User's choice:** No changes to block summary screen.

---

## Claude's Discretion

- **T2b PR tracking**: `update_rep_maxes()` already filters on `set_type == 'rm_attempt'`. T2b PRs will flow through automatically. Planner to verify this is desirable.
- **T2b exercise defaults**: No defaults specified. Planner to decide between empty placeholder vs. required setup before T2b section appears.
- **T3C in block creation form**: Whether to expose T3C in the initial "Customize Exercises" collapsible was not discussed. Planner can decide.

## Deferred Ideas

None — discussion stayed within phase scope.
