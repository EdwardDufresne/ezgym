---
phase: 22-workout-stopwatch-pause-button-not-visible
plan: 01
status: complete
---

# Summary: Fix Pause Button Visibility

## What was done

Fixed two locations in `frontend/index.html` where `pauseBtn.style.display = ''` was incorrectly used to show the pause button. Setting `style.display = ''` removes the inline style override without providing a visible value, allowing the CSS `display: none` rule to reassert.

Changed both to `pauseBtn.style.display = 'inline-block'`:

1. **L4255** — inside the patched `workoutTimer.start` function (first-start path)
2. **L1823** — inside the draft restore block (resume-from-draft path)

## Verification

- `pauseBtn.style.display = ''` count: **0** (no regressions)
- `pauseBtn.style.display = 'inline-block'` count: **2** (both locations fixed)
- CSS rule `#btn-workout-timer-pause { display: none }` remains unchanged (correct initial hidden state)
