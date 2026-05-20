---
created: 2026-05-20T00:00:00.000Z
title: Style day buttons as primary CTAs on home screen
area: ui
files:
  - frontend/index.html
---

## Problem

The four day buttons (Squat / Bench / Deadlift / OHP) on the home screen are the primary action to start a workout, but they are visually indistinct from any other surface element on the page. They use `background-color: var(--color-surface)` with a thin `var(--color-border)` border — identical to cards and form containers. A first-time (or forgetful) user has no visual cue that these are the main thing to tap.

Current CSS (frontend/index.html ~line 285):
```css
.day-btn {
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  ...
}
.day-btn.logged {
  border-color: var(--color-accent);  /* only change on logged state */
}
```

No fill, no accent treatment, no visual weight that says "tap me to start a workout."

## Solution

Give the day buttons a clear primary-action visual treatment. Options (pick one or combine):

**Option A — Accent fill on unlocked/ready days:**
- Unlogged (ready to start): `background: var(--color-accent)`, `color: white`, `border: none`
- Logged (already done this week): dim to `opacity: 0.55` or use a muted surface fill + checkmark

**Option B — Accent left border / colored indicator strip:**
- Keep surface background but add `border-left: 4px solid var(--color-accent)` on ready days
- Low visual noise, still clearly distinct from passive cards

**Option C — Elevated card + accent border:**
- `border: 1.5px solid var(--color-accent)`, `box-shadow: 0 2px 8px rgba(0,0,0,0.15)` on ready days
- Logged state: neutral, no shadow, checkmark only

Logged state in all options should feel "done/dimmed" — clearly completed, not a call to action again.

The `.day-btn.logged` rule and `.day-btn .checkmark` are the hooks to update for the logged state styling. The button HTML is at frontend/index.html lines 1134–1152.

Consider also adding a subtle section label above the grid ("Today's workouts" or "Start a workout") to give the grid context on the home screen.
