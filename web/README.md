# ezgym web (chunks 3 and 4: the app shell and the workout UI)

Static files, native ES modules, no build step. Served from one origin together with the API (`/api/v2`).
Spec: `docs/spec-v2.md` ("App decisions"), events: `docs/api-v2.md`.

## Run locally
```bash
cd api && DATABASE_PATH=/tmp/ezgym-dev.db .venv/bin/uvicorn app.main:app --port 8000   # the real API
node web/tools/dev_server.cjs                                                            # http://localhost:8080
```
Open it at `http://localhost:8080` (service workers need localhost or https). Resize the window to 411x964 (open phone) or 480x565 (cover screen, under 700 px tall); the layout switches on viewport height.

## Tests
```bash
node --test web/test/*.test.mjs        # pure logic + shell consistency (no browser, no deps)
node --test web/e2e/smoke.test.cjs     # shell: offline launch, sync, login wall, back trap, updates (SHOTS=<dir> saves screenshots)
node --test web/e2e/print.test.cjs     # the paper copy at both sizes (screen + print media PDFs A4/Letter), offline, mid-workout
node --test web/e2e/workout.test.cjs   # the workout UI at 411x964 and 480x565 against the real API; screenshots go to web/test/shots/ (gitignored)
node --test web/e2e/multiwindow.test.cjs  # two windows on one database (stale window refused, background ticker cannot resurrect a finished workout), note survives a kill, /state is never served stale
node --test web/e2e/chaos.test.cjs     # chaos test of the whole stack: CHAOS_N (150) seeded random bad days (offline, kills, dropped / duplicated / 500 / login-redirected POSTs, clock skew), then invariants; ~15 min for 150 seeds; header of the file has the knobs
```
The e2e test serves a temp copy of `web/` (so it can ship a "new version" mid-test) behind a tiny server with a login-wall switch.

## After changing anything the app loads
1. `python3 web/tools/sync_design_system.py` only if `docs/design/design-system` changed (writes `web/ds/`).
2. `node web/tools/stamp.mjs` always. It hashes every file listed in `PRECACHE` in `sw.js` and writes the version into `sw.js` and `src/version.js`; the node tests fail if it is stale. A new file the app loads must also be added to `PRECACHE` (a test checks that every import is listed, so the app cannot break offline).

## Layout
| Path | What |
|---|---|
| `index.html`, `manifest.json`, `icons/` | shell (fullscreen display; regenerate icons with `node web/tools/make_icons.cjs`) |
| `sw.js` | versioned shell cache (cache-first), API GETs network-first with cached fallback, POSTs never touched |
| `src/logic/` | pure rules: `outbox.js` (sync state machine), `session.js` (workout reducer: cards, rings, events), `plates.js` (what each equipment can load, the stepper that skips the rest), `catalog.js` (swap / add pickers, the rack rule), `results.js` (Workout complete), `proposals.js` (Today's review), `history.js` (History: list overlay, detail model, corrections), `rest.js` (timer, buzz), `draft.js` (recovery), `update-gate.js`, `back.js` |
| `src/store.js`, `sync.js`, `api.js` | IndexedDB (kv + outbox), the sync engine, fetch wrappers |
| `src/platform.js`, `update.js` | wake lock, vibrate, Android back trap; service worker registration and the update gate |
| `src/swipe.js` | the swipe helper (pure `decide` + DOM `attach`) for the card deck and lift-to-lift swipes in the ring |
| `src/ui/` | screens as HTML strings built from `window.EZ` (design system in `ds/`): `today`, `cards`, `ring`, `pickers`, `complete`, `history` (History list, session detail, Recently deleted), `program` (Program tab: timeline, block sessions, lift TM history and e1RM chart; data from `GET /program/blocks/{key}`, `/program/sessions/{seq}`, `/program/lifts/{lift}`), `settings` |

## How the safety rules are met
- **Every set is saved the moment it is logged.** One IndexedDB transaction writes the workout state and appends the event to the outbox (`store.commit`), so they cannot disagree after a crash. Events get a client UUID and a strictly increasing `at`.
- **Two windows, one workout**: the installed app and a browser tab share one IndexedDB. Every save that replaces or deletes the workout goes through `store.commit({ expectRev })`: it reads `workoutRev` inside the same transaction and writes nothing (no kv, no events) if another window moved it on (`StaleError`). The window then reloads the workout from the database and says so. A `BroadcastChannel('ezgym')` ping and the foreground return make other windows catch up at once. The 500 ms ticker never saves from a hidden window. The summary note is written to `noteDraft` as you type; if the app is killed before Done, boot queues it before clearing the finished workout. `/state` after a sync is requested with `x-ezgym-fresh`, which the service worker answers from the network only (never its 3.5 s cache fallback).
- **Sync** (`src/sync.js` over `logic/outbox.js`): batches in order; per event `accepted`/`duplicate` leave the queue, `retry` stays and backs off (2 s doubling to 5 min), `rejected` is parked in the outbox (visible in Settings, never resent, never dropped). Outage, 5xx: queue kept. A redirect to login (opaque redirect, 401/403, a 200 that is not JSON) is "not synced": queue kept, banner says "N not synced" with "Sign in to sync", which does a full-page navigation to `./?signin=...` (the service worker lets that one navigation reach the network so forward-auth runs and returns). A whole-batch 4xx is bisected to find the malformed event, which is then parked, not dropped.
- **Updates**: a new service worker installs and waits (no `skipWaiting` at install, no reload from the worker). The page applies it only at a launch or foreground return with no workout active (`decideUpdate`). A waiting worker also takes over when the last tab closes (browser rule), so the worker keeps serving a workout in progress the shell version it started on (`shellVersion` in IndexedDB) until it ends. Never a reload mid-workout.
- **Draft recovery**: the workout (cursor, draft numbers, rest start time) is saved on every action; reopening lands on the same set with the same rest timer, because the timer stores timestamps, not counters.
- **Wake lock** is re-requested on every `visibilitychange` to visible. **Rest buzz** (`navigator.vibrate`) at the target and at target + offset (Settings, default 3:00); a buzz that fell due while the phone slept is marked handled, not fired late.
- **Android back**: a history trap; dialogs close first, a workout asks "Leave the workout?", sub-screens pop, only Today asks "Close ezgym?" and only that confirm leaves the page.

## The workout (chunk 4)
Today (Start / Resume / Done for today with the next session; pending TM proposals as compact rows inside the Start card: Accept / Hold) -> **cards** (one swipeable card per lift, the mini ring, then Add accessory) -> **ring** (one lift's sets, steppers, the target loading, six fixed action slots) -> **Workout complete** -> Done -> Today.

- One reducer (`logic/session.js`) owns the whole workout; every action returns the new state and the events it produced, and `main.js` commits both in one IndexedDB transaction (`store.commit`), so the outbox and the screen cannot disagree. Events: `session_started`, `set_logged` / `set_corrected` / `set_skipped` / `set_unskipped`, `aux_set_added` / `aux_set_corrected` / `aux_set_deleted`, `accessory_swapped`, `accessory_added`, `session_ended`, `tm_proposal_decided`, `suggestion_decided`, `settings_changed`, plus `rest_event` (rest-timer telemetry, see below).
- **Cards**: a main lift's card holds its warm-ups, work sets and FSL sets alternating with the paired accessory (squat with the PowerBlock row, bench with the face pull: no pulley on squat or press days); loose accessories and accessories added today are their own cards. Finishing a lift's last set opens the next lift's ring in place with the rest timer carrying on ("Next · Bench press · Warm-up 1"); the deck is one tap away on Cards, and the last lift ends on the cards. One rest timer for the whole workout keeps running while you look at another lift.
- **Rest telemetry (invisible)**: the reducer also emits `rest_event` (`pause`, `resume` with the Pause / Resume taps; `target_reached` when the target buzz is due on time, even with the buzz switched off, never for a buzz found overdue after a dead tab; `app_hidden` / `app_visible` while a workout runs, once per change, and `app_visible` is sent by the ticker on the first tick back on screen, also after the tab was killed away). `slot_after` is the set on screen. No button, no per-second events. The server only stores and exports them (`rest_summary`, see docs/api-v2.md).
- **Ring**: open screen: fixed slots Pause/Resume, Skip, Skip warm-ups, + Set, Delete set, Swap (dimmed, never moved). Cover: Pause, Skip and + Set are fixed and a fourth slot shows Skip warm-ups, Delete set or Swap only where it applies; the freed room shows bigger plates and the set after this one. Tapping any ring dot opens a set for correcting (there is no back-a-set button; on the open screen Complete set runs the full width, on the cover the slot beside Done stays empty so Done never moves), Cancel leaves a correction (Save sends `set_corrected`; rest keeps running). + Set inserts an AUX set at the end of the section on screen (warm-up, work, FSL / partner); it is sent as `aux_set_added` when logged and never counts toward progress. Correcting a logged AUX set sends one `aux_set_corrected` (same id). Deleting an AUX set has no undo; swap and every Skip / Skip warm-ups ("Skipped FSL 2", "Skipped 3 warm-ups") show the slim undo strip (8 s), which sends the inverse event (`set_unskipped` per set; a set logged since stays logged).
- **Steppers** skip weights the equipment cannot make (plate pairs from the inventory, pulley split over two sides, PowerBlock 5-50 lb with 2.5 adders). Plate and PowerBlock graphics show only the target loading.
- **Swap / add** read `catalog` and `rack_rule` from the next-session payload (the program config is the single source). Recents and last-used accessory weights are remembered on the phone (`recents`, `accW` in IndexedDB).
- **Workout complete** is computed on the phone (AMRAP vs beat, e1RM, PR against the cached History, skipped sets, duration). Proposals are only ever derived by the server: while events are unsent it says "Proposals after sync". The optional note (open screen only) goes out as a second `session_ended` carrying it.
- **Android back**: sheet/dialog first (More goes back to the 3 best), a correction cancels, the ring asks "Back to the cards?", the cards ask "Leave the workout?", Complete asks, tab roots go to Today, only Today asks "Close ezgym?".
- **Cover screen**: nothing sits in the camera band except the check (Done / Save) and Cancel in the bottom-left zone x 12-206; the e2e test audits tap targets (72 cover, 48 open) and the band on every state it shoots.

## History (feature "history")
List (grouped by block and week: date, session, main AMRAP results, working-set count) -> session detail (every set grouped like the workout, tap one to correct it with the workout's steppers, weights skip what that day's plates cannot make) -> delete with a confirm. All of it is events:
- A correction is `set_corrected` (reps + weight; reps un-skips a skipped set). An AUX set has no slot, so it is one `aux_set_corrected` on its `aux_id` (as in the workout; the row keeps its place). The server recomputes AMRAP, e1RM and proposals.
- Delete is `session_deleted`; an 8 s undo strip and the "Recently deleted" row (bottom of the list) send `session_restored`.
- Offline: events go through the same outbox. `logic/history.js` (`overlayList`, `applyPending`) lays the unsent events over the cached server data, so the phone shows the change at once, marked "Not synced" (and "N changes waiting to sync" on the detail). Results are not recomputed on the phone, except the lift line, which follows what is on screen. The detail of the 8 newest sessions is cached in IndexedDB (`detail:<id>`) after each sync, so they open offline.
- The set count is the one definition everywhere: working sets lifted (warm-ups and AUX never count), skipped sets named apart. It comes from the server's `working_sets_done` / `working_sets_skipped` (`work_logged` / `work_skipped` are aliases; an older server without them falls back to `sets_logged` and says "incl. warm-ups").
- Android back: dialog, then the open correction, then the sub-screen, then the tab. Session notes are shown, not edited (no keyboard outside the workout note).
- Cover: rows are 72 px, the editor shows two steppers side by side, Save / Cancel (or Back) sit in the camera-band zone.

## Paper copy (backup)
Today (and the open-phone cards header) has **Print**: one page of the current session, rendered from the cached `/state` (or the workout in progress, swaps included), so it works offline. Every lift, every set in order with weight x reps (AMRAP marked `+`, `beat N`), plates per side, FSL alternating with its partner accessory, accessories with rep ranges, rest targets and a tick box and an Actual column. It is a sub-screen (`view: 'print'`, `logic/print.js`, `ui/print.js`): it reads, never writes, and Back pops to where you were. The sheet is black on white on screen too; `@media print` in `app.css` strips the app chrome and lets it paginate (A4 or Letter by the printer's paper). `Print` calls `window.print()`.

## Not in this chunk
Program switching is in Settings. Swipe on the review rows, HA hooks and the vault export are below or in their own docs. Deploy (compose service, Traefik, forward-auth exemptions for manifest/icons) is chunk 5.

## Suggestions and the review swipe
- The server derives accessory bumps and rest-target changes (`docs/api-v2.md` "Suggestions") and sends them in `/state` as `pending_suggestions`; Today's review shows them next to the TM proposals (Accept / Keep), Workout complete lists everything still pending once synced.
- Review rows swipe with `src/swipe.js` (`data-swipe="review"`, a 3-slot strip so both directions are open): right accepts, left holds or keeps, the buttons do the same, a short drag snaps back. The cover shows one row at a time and no hint line (no room).
- An accepted accessory bump arrives as `accessory_next` in the next-session payload; `startWorkout` merges it over the remembered weights, so the stepper starts at the new weight.
- Tests: `api/tests/test_suggestions.py`, `web/test/logic.test.mjs` (rows, swipe direction, accessory_next), `web/e2e/suggestions.test.cjs` (both sizes).

## Chunk 4 review fixes
- Double taps: Start is guarded by an in-flight flag set before the first await; a second Complete within 400 ms of the last one (`DOUBLE_TAP_MS`, `w.lastCompleteAt`) is ignored. Automation that taps Complete faster must wait 450 ms.
- One set-count definition: working sets lifted (warm-ups and AUX never count; skipped sets are shown apart, never as progress). History shows the server's `working_sets_done` / `working_sets_skipped`, the same definition.
- Cover: weight is a visible "lb ±" button (also on the rest line), 3+ plates per side use compact chips, Today collapses proposals to "Review N proposals" with Start above, Complete lists the server's proposals once synced and shows skipped sets as one line.

## Settings (full)
`ui/settings.js` draws it; `logic/settings.js` holds the rules (pure, `web/test/settings.test.mjs`). Sections: rest and screen toggles, **rest targets** (each main lift's work and FSL, then AMRAP, warm-up, accessory; m:ss steppers in 15 s, the per-lift keys are `squat:work` / `squat:supplemental` in `rest_targets`), **plates** (totals, pairs shown, 0-24), **weight increments** (training-max bump per lift, stepping by the lift's own rounding step), **default accessories** (one row per prescribed accessory, bottom sheet of the slot's approved exercises, rack-rule conflicts switched off; choosing the program's own exercise clears the default), **program** (list from `/state.programs`, tap another, confirm dialog, `settings_changed {program}`), sync with the rejected list, exports, version.
- Every tap is one `settings_changed` event and shows at once (`applySettings` mirrors the server merge). `refreshState` re-applies settings events still in the outbox over a fresh `/state` (`overlayPending`), so rapid taps never jump back.
- The workout reads the effective settings from `/state` (`rest_targets` per lift and kind); plate and accessory changes apply to sessions that have not started. After a queued program switch Today says "Program switched" until the new program's first session has loaded (the cached session belongs to the old program).
- Android back closes the default-accessory sheet or the switch confirm first; the Settings screen on the cover ends at y 409 so nothing scrolls into the camera band.
- e2e: `web/e2e/settings.test.cjs` (both sizes, API run with `EZGYM_PROGRAMS_DIR=api/tests/fixtures/programs` so a second program exists).

## Home Assistant hooks
Server-side (`api/app/ha_hooks.py`, `services/ha_dispatch.py`, docs/ha-hooks.md). The app only has Settings > Home Assistant: three toggles (`ha_hooks` in `settings_changed`, merged key by key in the cache too). `node --test web/e2e/ha.test.cjs` runs it against the real API with a stub webhook server.
