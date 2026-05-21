# Phase 20: Workout Timer — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 20-workout-timer
**Areas discussed:** Timer placement, Start trigger, Edit-after-completion

---

## Timer Placement

| Option | Description | Selected |
|--------|-------------|----------|
| Sticky bar | `position: sticky; top: 0` within `#view-workout` — stays visible as user scrolls | ✓ |
| Static top of page | Static element at top — scrolls away as user moves through sections | |
| Fixed to viewport top | `position: fixed; top: 0` — always on screen, needs top margin on content | |

**User's choice:** Sticky bar

---

| Option | Description | Selected |
|--------|-------------|----------|
| Minimal — just elapsed time | Centered elapsed time only, pause via tap on bar | |
| Timer + Pause button visible | Slim bar: elapsed left, pause/resume button right | ✓ |
| You decide | Claude picks layout | |

**User's choice:** Timer + Pause button visible (elapsed left, pause/resume right, one-tap accessible)

---

| Option | Description | Selected |
|--------|-------------|----------|
| Hidden until timer starts | Invisible at first, appears on first set completion | |
| Visible immediately, showing 0:00 | Renders at workout view load, shows 0:00 in unstarted state | ✓ |
| You decide | Claude decides | |

**User's choice:** Visible immediately, showing 0:00

---

## Start Trigger

| Option | Description | Selected |
|--------|-------------|----------|
| First ✓ button click on any set row | Fires on first individual set completion across T1/T2a/T3 | ✓ |
| First Mark Section Complete tap | Section-level completion, fires after entire T1 work-up done | |
| Manual start only | Start button, no auto-trigger | |

**User's choice:** First `[✓]` button on ANY lift (T1, T2a, T3), including T1 work-up sets.
**Notes:** User specified that T1 work-up rows currently lack `[✓]` buttons and need them added. New `[✓]` button placed to the LEFT of the star icon on work-up rows.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Visual-only feedback | Row gets checked/dimmed state; no data side-effects | ✓ |
| Auto-start rest timer too | Also starts FAB rest timer on `[✓]` tap | |
| Both visual + rest timer | Visual state + rest timer auto-start | |

**User's choice:** Visual-only feedback for T1 work-up `[✓]` buttons

---

| Option | Description | Selected |
|--------|-------------|----------|
| Pause freezes / resume continues | Standard stopwatch — pause time excluded from duration | ✓ |
| Only stop auto-advance | Wall clock keeps running through pauses | |

**User's choice:** Pause freezes elapsed; resume continues from pause point

---

## Edit-After-Completion

| Option | Description | Selected |
|--------|-------------|----------|
| Edit before saving (Complete Workout step) | Modal at completion with editable duration | |
| Edit past saved workout duration | Block History inline edit | |
| Both pre-save AND post-save | Full flexibility | ✓ |

**User's choice:** Both

---

| Option | Description | Selected |
|--------|-------------|----------|
| Inline in sticky timer bar | Timer bar becomes editable on workout complete | |
| Complete Workout confirmation modal | Modal shows final time with editable input before saving | ✓ |
| You decide | Claude picks cleanest integration | |

**User's choice:** "Complete Workout?" confirmation modal with duration display + editable field

---

| Option | Description | Selected |
|--------|-------------|----------|
| Inline edit in Block History card | Tap duration → input field → Save; requires PATCH endpoint | ✓ |
| Via workout detail view | Edit button on detail view (more complex) | |
| You decide | Claude picks simpler option | |

**User's choice:** Inline edit in Block History card

---

## Claude's Discretion

- Timer bar color/styling
- `createElapsedTimer()` factory implementation
- Draft persistence fields (`workoutTimerStartedAt`, `workoutTimerPausedAccumulatedMs`)
- Duration format: "47m" / "1h 23m"
- `PATCH /api/v1/workouts/{id}/duration` endpoint design
- Complete Workout modal structure

## Deferred Ideas

None — discussion stayed within phase scope.
