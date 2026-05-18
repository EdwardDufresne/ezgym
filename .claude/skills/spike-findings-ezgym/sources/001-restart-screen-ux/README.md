---
spike: "001"
name: restart-screen-ux
type: standard
validates: "Given an active block, when user needs to restart with updated maxes, then there's a clearly discoverable entry point (Settings → Danger Zone) that doesn't risk accidental triggering and leads to a TM entry screen pre-populated with current values"
verdict: VALIDATED
related: ["002-restart-with-new-tms"]
tags: [ux, navigation, forms, settings, restart]
---

# Spike 001: Restart Screen UX

## What This Validates

Given an active block exists, when the user wants to restart their training cycle with new training maxes, then:
- The entry point is discoverable but not accidentally triggered
- A dedicated restart screen pre-populates current TMs (user edits from a baseline)
- A confirmation step prevents accidental data loss
- The flow is clear about what "restart" means (abandoned block, new week 1, history preserved)

## Research

No external library dependencies. Pure UI/UX question for a Vanilla JS SPA.

**Placement options considered:**

| Option | Pros | Cons |
|--------|------|------|
| Settings → Danger Zone section | Natural home for destructive actions; Settings already has TM editing | One extra tap from home |
| Home screen button in action-row | Immediately visible | Too easy to accidentally tap; action-row already crowded |
| Home screen long-press | Harder to accidentally trigger | Undiscoverable, no affordance |
| New nav tab | Most visible | Overkill for an infrequent action; adds persistent nav weight |

**Chosen: Settings → Danger Zone section** — consistent with how destructive actions are handled across mobile apps. Users who want to restart will naturally go to settings to look for it.

## How to Run

Open the prototype in a browser:

```
open .planning/spikes/001-restart-screen-ux/prototype.html
```

Or from the project root:
```
python3 -m http.server 8080 --directory .planning/spikes/001-restart-screen-ux
# then open http://localhost:8080/prototype.html
```

## What to Expect

1. **Home screen** — TM grid, day buttons, action row. Gear icon (⚙) in top-right navigates to Settings.
2. **Settings** — Shows current TMs (read-only display), T2a weights. At the bottom: a red-bordered **Danger Zone** section with a "Restart Training Block" button.
3. **Restart screen** — Full-width form pre-populated with current TMs and T2a weights. User can edit any field. Two actions: "Restart Block at Week 1" (red) and "Cancel" (secondary).
4. **Confirm dialog** — Modal shows a summary of the new maxes and asks for final confirmation. Two buttons: "Cancel" and "Restart" (red).
5. **After confirm** — Returns to home, shows toast "Block restarted!", home screen reflects updated TMs.

## Investigation Trail

**Round 1: Danger Zone placement in Settings**

Built the prototype with the Danger Zone at the bottom of Settings. Key observations:
- The red border + warning icon creates a clear visual "stop and think" moment
- Pre-populated inputs with current TMs feel right — the user sees what they're changing FROM, not a blank form
- The context banner ("Block 1, Week 4 will be abandoned") answers the "what happens to my data?" anxiety upfront
- Two-step confirm (button → dialog) feels appropriate: one more tap than a normal action but not burdensome
- The "workout history is preserved" message is load-bearing — users will want to know their PRs aren't deleted

**Considered: should T2a weights be editable on restart?**

Yes — T2a TMs are just as important as T1 TMs for setting correct starting weights, and the existing `restart_block` backend copies them blindly. A deload scenario (which is the main restart use case) typically requires lowering both T1 and T2a TMs.

**Considered: exercise customization on restart screen?**

Deferred from the restart screen — the use case is "I want to reset my weights and start fresh." Exercise selection changes are less common and add visual noise. The existing exercise selections carry forward from the old block via the backend's copy behavior.

## Results

**VALIDATED** — User confirmed the placement and flow. Key verified decisions:
- Settings → Danger Zone → Restart screen is the right navigation pattern
- Pre-populated TM inputs feel right (user edits from known baseline)
- T2a weights are editable on the restart screen (both T1 and T2a carry different starting weights after a deload)
- Exercise selections carry forward from old block (not shown on restart screen — too much noise)
- Two-step confirm (button → dialog) is the right friction level for a destructive action
