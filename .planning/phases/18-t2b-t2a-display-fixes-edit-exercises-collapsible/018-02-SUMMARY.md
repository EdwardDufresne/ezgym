---
phase: 18-t2b-t2a-display-fixes-edit-exercises-collapsible
plan: 02
status: complete
completed_at: "2026-05-21"
---

# Plan 018-02 Summary — Frontend display fixes + Edit Exercises collapsible

## What was done

Three targeted edits to `frontend/index.html`:

### Task 1: T2b section title prepends display_name

`renderT2bSection()` now builds the title as:
`(t2b.display_name ? t2b.display_name + ' — ' : '') + 'Work Up to ' + t2b.find_rm + 'RM'`

Result: "Bulgarian split squat — Work Up to 10RM" instead of "T2b — Work Up to 10RM".

### Task 2: T2a label toggles based on T2b presence

Inside `renderWorkout()`, after showing `#section-t2a`, sets:
- `'T2a Accessory'` when T2b is active for the day (`prescription.t2b && !prescription.t2b.skip`)
- `'T2 Accessory'` otherwise

HTML default `<span class="section-title">T2 Accessory</span>` unchanged (overwritten at runtime).

### Task 3: Edit Exercises promoted to top-level collapsible

**HTML:** `#edit-exercises-details` (old nested element) removed from inside `#details-active-block`. New `<details class="settings-details" id="details-edit-exercises">` inserted as top-level collapsible between T2 TM and Active Block sections. Contains `#edit-exercises-container` and `#btn-save-exercises`. `#details-active-block` now contains only the four block control buttons.

**JS:** `renderSettings()` shows/hides `#details-edit-exercises` alongside `#details-active-block` based on `appState.block` presence.

## Verification

All acceptance criteria met:
- `grep -c "display_name.*Work Up to" frontend/index.html` → 1
- `grep -c "T2a Accessory" frontend/index.html` → 1 (JS string only)
- `grep -c 'id="details-edit-exercises"' frontend/index.html` → 1
- `grep -c 'id="edit-exercises-details"' frontend/index.html` → 0
- `grep -c 'details-edit-exercises' frontend/index.html` → 3
- `#details-active-block` contains only four buttons, no nested `<details>`
