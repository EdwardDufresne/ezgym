---
phase: 23-editable-workout-duration-display
plan: 01
status: complete
completed: 2026-05-28
---

# 23-01 Summary: Editable MM:SS Duration Widget

## What was done

Replaced the "Adjust duration (minutes)" number input in the Complete Workout modal with an editable MM:SS time display flanked by − and + buttons.

**HTML changes** (`frontend/index.html` lines ~1606–1610):
- Removed `<p id="complete-workout-duration-display">` (the old "Workout duration: X" paragraph)
- Replaced `<label>Adjust duration (minutes)</label>` + `<input id="input-duration-minutes" type="number">` with:
  - `<button id="btn-duration-dec">` (−, −1 min)
  - `<input id="input-duration-display" type="text">` (MM:SS display, directly editable)
  - `<button id="btn-duration-inc">` (+, +1 min)

**JS changes** (`frontend/index.html` lines ~3800–3848, `handleCompleteWorkout`):
- Replaced the old D-09 block with a new block that:
  - Initialises `adjustedSeconds` from `workoutTimer.elapsedSeconds`
  - Defines `parseDurInput(val, fallback)` — accepts `MM:SS` or plain minutes, returns seconds
  - Calls `updateDurDisplay()` to seed the input with `formatTime(adjustedSeconds)` (MM:SS format)
  - Wires `btn-duration-dec` (−60s, floor 0) and `btn-duration-inc` (+60s)
  - Adds a `change` listener on `durInput` to re-parse free-text entry
  - Confirm handler calls `parseDurInput(durInput.value.trim(), adjustedSeconds)` → `payload.duration_seconds`

## Acceptance criteria met

- ✅ `id="input-duration-display"`, `id="btn-duration-dec"`, `id="btn-duration-inc"` present in modal HTML
- ✅ `id="input-duration-minutes"` absent from entire file
- ✅ `id="complete-workout-duration-display"` absent from entire file
- ✅ "Adjust duration" text absent from entire file
- ✅ `parseDurInput` defined in `handleCompleteWorkout`
- ✅ `adjustedSeconds` initialised from `workoutTimer.elapsedSeconds`
- ✅ ± buttons adjust by 60s each, floor 0
- ✅ Confirm handler reads final display value via `parseDurInput`
- ✅ `Math.round(elapsedSeconds / 60)` pattern is gone
