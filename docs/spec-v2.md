# ezgym v2: specification (sprint 1)

Source of every decision: Edward, chat 2026-11-25 (ESD vault: `WS - Lifting Comeback`). Research notes: `/mnt/storage/Obsidian/ESD/03 - Areas/Health/Lifting/`.

## User and context
- Single user (Edward). Phone-first PWA, used in a cold garage with weak Wi-Fi.
- The full app is offline-first: the client loads the whole session's prescription while online and logs locally.

## Program (defined in a config file, not code)
Template: Wendler "Training with a Newborn" A/B.
- Session A = Squat then Bench. Session B = Deadlift then Press.
- Sessions alternate A, B, A, B... Progress counts sessions, not calendar weeks: a missed day just shifts.
- A cycle "week" (wave) is complete once both an A and a B session are done at that wave, so a 3-week cycle = 6 sessions.

Block sequence, repeating:
1. Leader cycle 1 (3 waves)
2. Leader cycle 2 (3 waves)
3. 7th-week deload (1 wave)
4. Anchor cycle (3 waves)
5. 7th-week TM test (1 wave)
6. Back to Leader.

Main work as % of training max (TM):

| Block | Wave 1 | Wave 2 | Wave 3 | Supplemental |
|---|---|---|---|---|
| Leader (5's PRO) | 65/75/85 x5 | 70/80/90 x5 | 75/85/95 x5 | FSL 5x5 at the first work-set weight |
| Anchor (5/3/1) | 65x5, 75x5, 85x5+ | 70x3, 80x3, 90x3+ | 75x5, 85x3, 95x1+ | FSL 3x5 at the first work-set weight |

- **Anchor "+" sets:** AMRAP, stopping about 2 reps short of failure. Log the actual reps.
- **Deload:** 70%x5, 80%x3-5, 90%x1, 100%x1. No supplemental work.
- **TM test:** 70x5, 80x5, 90x5, 100%x3-5. If fewer than 3 reps at 100%, propose TM -10%.
- **Warm-ups** before the work sets of every main lift: 40%x5, 50%x5, 60%x3 of the TM. Also an empty bar (45 lb) x5 before squat and deadlift. Warm-up loads may be rounded up to 5 lb off the exact value if that reduces plate changes versus the next set.
- **Rounding of work and supplemental weights:** 2.5 lb steps for Bench and Press (and accessories), 5 lb for Squat and Deadlift. Round to nearest. Never go below the empty bar.

## Starting TMs
Squat 240, Bench 180, Deadlift 315, Press 105.

**Calibration**, sessions 1 and 2 only (the first time each lift is trained):
- The last 5's PRO set (85%) may be taken past 5 reps, stopping at 2 reps in reserve.
- The user stops with 2 reps in reserve, so the estimate counts reps + 2: estimated 1RM = weight x (1 + (reps + 2)/30) (Epley, RIR-adjusted). At TM 240 the 85% set is 205; 9 reps holds the TM and 10 gives 245 (Edward, 2026-11-25).
- On screen, label the set compactly with standard notation: "AMRAP @ 2 RIR" (AMRAP = as many reps as possible, RIR = reps in reserve), tap to see the full wording.
- Proposed TM = 85% of the estimate, rounded per lift and clamped to ±10% of the current TM.
- If fewer than 5 reps: propose TM -10%.
- The user confirms or holds the proposed TM.

## TM progression
- After each completed Leader or Anchor cycle: propose +5 lb for Bench and Press and +10 lb for Squat and Deadlift.
- The user confirms each lift with Accept or Hold. The TM history is stored with dates.
- After a TM test where a lift got fewer than 3 reps at 100%: propose -10% for that lift (rounded).

## Accessories
- Defined per session type in config. Each has a name, sets, a rep target or range, an equipment note and optional alternatives. The app never prescribes accessory weight. The config also holds the approved accessory list by slot (`[[catalog]]`: name, slot, equipment, a starting point for the stepper, rep range); any catalog name is a valid swap target and the pickers read the list from the next-session payload.
- Logging stores reps (and an optional weight) per set.
- Starting config:
  - Session A: one-arm PowerBlock row 5x10-12/arm (superset with Squat FSL); pulley face pull 5x12-15 (with Bench FSL); PowerBlock lateral raise 3x15-20. The pairing was flipped on 2026-11-26: the pulley shares the rack with squat and overhead press, so no pulley exercise runs while one of those lifts is still to do (config `[rack_rule]`; the swap and add pickers apply it too).
  - Session B: PowerBlock curl 5x10-12 (with Deadlift FSL); chin-ups 5x5-10 (with Press FSL; alternative: one-arm pulley pulldown); pulley triceps pushdown 3x15-20.
  - PowerBlocks are Elite USA 90 stage 1: 5-50 lb per hand. Note this in config so later logic can suggest pauses when maxed.

## Logging
- A main-lift top set logged without a weight uses the prescribed weight for derivation.
- A manually entered TM must be >= 45 (the bar). A value more than 25% from the current TM needs an explicit confirm flag, otherwise it is rejected (`tm_needs_confirm`).
- An offline replay whose session is not yet due gets the retryable result `retry` (`seq_gap`), never a permanent rejection.
- On a minimum session, extra non-main sets are stored but don't count toward progress.
- Reps per set. AMRAP reps on "+" sets. No RPE. One optional free-text note per session.
- "Minimum session" flag: on a bad day only the main work sets count, but the session still counts as done.

## Plates
**Priority: fewest plate moves (Edward, 2026-11-25).** Edward always stacks the heaviest plates innermost and the lightest outermost. Changing a plate means removing every plate outside it first.

Cost of a transition per side = (plates removed) + (plates added) under that last-in-first-out stacking:
- Both stacks are sorted heaviest-first.
- Cost = (len(old) - common prefix) + (len(new) - common prefix).
- Example: 25+10 → 25+25 costs 2; 25+10 → 45+5 costs 4.

**One rule for the whole lift:** each lift starts on an EMPTY bar and ends with the bar STRIPPED, because Edward clears the bar between lifts to move the hooks. Total moves per lift = (load of the first set, i.e. its plate count) + (the sum of the transitions) + (strip of the last set's stack, i.e. its plate count). Equivalently total moves = 2 × the plates added over the lift. The strip is part of what the planner minimises, not just reported (payload: `plate_changes` is this total, `plate_strip_moves` is the strip part).

The planner searches all loadable plate multisets per weight to minimise total moves (as defined above) across the session's ordered sets for each lift. Ties break by: fewer sets using a 35, then smaller warm-up deviation, then fewer plates on the bar, then biggest-first. This replaces the old "biggest plates first" rule.

- Bar 45 lb. Inventory: 45x6, 35x2, 25x4, 15x2, 10x4, 5x4, 2.5x4, 1.25x2 (counts are plates total; loading uses pairs; the 15s were added 2026-11-26; heaviest loadable weight 587.5 lb; 35s still avoided by default).
- For each set the app shows the per-side stack and the delta from the previous set (add/remove per side).
- If a weight can't be loaded exactly with the inventory, choose the nearest loadable weight and flag it.

## Data and sync
Record of truth: an append-only event log ([ADR 0002](decisions/0002-append-only-event-log.md), endpoints and event schemas in [api-v2.md](api-v2.md)). SQLite with a per-request connection.
- Every client write is an event with a client UUID, so sync is idempotent (replays are `duplicate`, never double-counted). Events carry the device time and the server stores its own receive time; events are never updated or deleted (SQLite triggers refuse).
- One write path, `POST /events` (batches). Per event the answer is `accepted`, `duplicate`, `rejected` (permanent, with a reason) or `retry`. A session that is not yet due, or an event whose session has not arrived, is `retry`, never a permanent reject; the phone keeps it queued.
- Current state (sessions, set logs, TMs and TM history, settings, program position, proposals) is a deterministic projection of the log, cached in tables and rebuildable from the log alone. Event types: session started / ended (with ended-early and note) / deleted / restored; set logged / corrected / skipped / unskipped; aux set added / deleted; accessory swapped / added; TM proposal decided (accept or hold); suggestion decided; settings changed.
- A session's prescription is fetched as one JSON payload (all sets with weights and plate plans, accessories, settings) for offline use. `GET /state` returns everything the client needs after a sync in one snapshot, with a server event cursor.
- Completed logs may arrive late or more than once. The server derives program position, TM proposals and history from the log. Proposals are never sent by the client: a decision event carries only Accept/Hold and the TM applied.
- A correction re-derives the proposals of its session; a delete removes the session's proposals and any TM change they caused, a restore brings them back.
- Settings changes (plate inventory, equipment, increments) re-plan future sessions only: each session freezes the TMs and settings it started with, and history keeps the weights as lifted.
- Export: `GET /export` (JSON with the raw events and the projected tables) and `GET /export.csv`.
- Not built yet: accessory double-progression and rest-target suggestions (the event type exists, the derivation does not), program switching.

## App decisions (grill, Edward, chat 2026-11-26)
Prototype: `prototypes/workout` on branch `prototype/workout-session`. These apply to the app chunks that follow sprint 1.

**Data and safety**
- The phone is the working copy. Every set is saved locally the moment it is logged and synced when online, with a "N not synced" banner until it catches up.
- The server keeps an append-only event log ([ADR 0002](decisions/0002-append-only-event-log.md)), so every edit and delete can be reversed.
- The ezgym DB joins the nightly SQLite snapshots (`VACUUM INTO`) and restic B2, with a pre-update hook for rollback.
- Export: a JSON/CSV button in Settings, plus a nightly export into the ESD vault (`03 - Areas/Health/Lifting/`). At the end of each cycle, a summary note: TM changes and why, AMRAP vs targets, skipped work, accessory bumps, the next block.
- Only the server derives proposals (TM, accessory, rest). Offline, Workout complete shows "Proposals after sync".
- Plate inventory or equipment changes re-plan future sessions only; history stays as lifted.

**Access and updates**
- LAN/WireGuard only, behind PocketID forward-auth. The installed app shell runs from the service worker cache, so login never blocks a workout. A login redirect during sync counts as "not synced": keep the queue and show "Sign in to sync". The manifest and icons stay outside SSO.
- A new app version waits until no workout is in progress, then applies on the next launch.
- End-to-end tests cover a new version arriving mid-workout, a whole session offline then sync, and an expired login then sync.
- Kuma: an ezgym API health check and a backup-freshness push.

**Program and progress**
- The program stays a config file. The schema is generic (exercises with weight rules: % of TM, fixed, double progression; sets/reps/AMRAP, supersets, rest) so later programs are new configs. Only 5/3/1 features are built; a small non-5/3/1 program lives in the tests.
- Settings > Program switches between program files, with a confirm. History keeps each session's program name; TMs and history carry over.
- Ending a workout early still counts as a done session; skipped sets are recorded. There is no "short on time" mode.
- Each lift's TM history gets an e1RM-per-session chart with the TM line. No streaks. No bodyweight logging yet.
- The app is date-free: Today shows the next session, never missed or overdue warnings.

**Settings and integrations**
- Settings: plate inventory, rest targets, increments, default accessory per slot, rest buzz on/off, second-buzz offset (default +3:00), keep screen awake. Units are lb only, with a 45 lb bar.
- Home Assistant hooks after Monday, each with its own toggle: on Start/End, gym-mode DND and "lifting" on the house dashboard; a rest-end notification with the next set and plates. An optional 4:55 pm reminder on lifting days may come later.

## Out of scope for chunks 1-3
UI, service worker, deploy, Home Assistant hooks, charts and PRs.

## Device facts: Moto Razr+ 2024 (measured with probe.html, 2026-11-25)
Cover screen, installed PWA in fullscreen display mode:
- **Size:** viewport 480 x 565 CSS px at DPR 2.25 (1080 x 1271 device px).
- **Safe area:** `safe-area-inset-bottom: 156px` (the camera band), so the safe area is 480 x 409. It is briefly 480 x 410 at launch before going fullscreen.
- **Touch:** registers across the whole screen, including the camera band (touches logged at y up to 558).
- **Wake lock:** acquired and held.
- **Fold/unfold does not reload the page** (state survives). Each fold or unfold briefly hides the page, and the browser **releases the wake lock**. The app must re-request it on every `visibilitychange` to visible (the probe does, and it re-acquired every time).
- **Cameras:** two separate hole-punch cutouts in the bottom-right of the 156 px band (Edward, 2026-11-25), not a full bar. Treat the bottom-right of the band as no-go. Measured on device with calib.html (Edward, 2026-11-25): lens outlines (bezel rings included) are circles of 104 CSS px diameter with top-left corners at (265, 431) and (368, 431), i.e. x 265-472, y 431-535. A small flashlight cutout sits left of them: a 34 px circle at (222, 465), i.e. x 222-256, y 465-499. Band items must end at x <= 206 (16 px clearance from the flash). So the usable bottom-left of the band is about x 0-206, y 409-565 (about 194 x 140 after a 12 px margin): one big button, or two side by side of about 95 px each.
- **Cover layout rule (Edward, 2026-11-25):** the bottom-left of the camera band holds 1-2 primary action buttons (e.g. Done / log set). The whole 480 x 409 area above stays for denser information and secondary actions.
Main screen, installed PWA, fullscreen:
- 411 x 964 CSS px at DPR 2.625, dropping to 940 while the nav bar shows. No safe-area insets. Posture "continuous" (briefly "folded" during a fold).
- In a Chrome tab it is 411 x 884-908.
