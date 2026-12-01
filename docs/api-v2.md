# ezgym API v2 (event log)

Implements [ADR 0002](decisions/0002-append-only-event-log.md). All paths are under `/api/v2`. There is exactly **one write path: `POST /events`**. Everything else is a read of the projection (a cache of the log that is rebuilt from it, see "Projection rules").

Schema version: `PRAGMA user_version = 2` (`api/app/schema.sql`). An older database fails loudly at startup (no migration: no real data existed).

## Writing: `POST /events`

```json
{ "events": [ { "id": "<uuid>", "type": "set_logged", "at": "2026-11-30T17:04:12.381Z",
                "session_id": "<uuid>", "program_id": "newborn_531",
                "payload": { "slot": "squat:work:1", "reps": 5, "weight": 155 } } ] }
```

Envelope fields:

| field | meaning |
|---|---|
| `id` | client UUID, the idempotency key. Sending the same event again is a no-op. |
| `type` | one of the types below |
| `at` | when it happened on the device (ISO-8601; naive = UTC). Stored as UTC with millisecond precision. **Clients must keep `at` strictly increasing** (bump by 1 ms on a collision): the projection folds events in `(at, id)` order. |
| `session_id` | required for session events (the id of the `session_started` event's session), forbidden for global events |
| `program_id` | optional; must equal the server's program id |
| `payload` | per type, unknown fields are rejected |

At most 500 events per request (more is a 422 for the whole request). The server stores `received_at` (server clock) next to the device time. Never UPDATE or DELETE events: SQLite triggers abort both.

### Response

HTTP 200 with one result per event, in request order:

```json
{ "results": [ {"id": "...", "status": "accepted"},
               {"id": "...", "status": "duplicate"},
               {"id": "...", "status": "rejected", "code": "unknown_slot", "message": "...", "slot": "x"},
               {"id": "...", "status": "retry", "code": "seq_gap", "message": "...", "expected_seq": 3} ],
  "counts": {"accepted": 1, "duplicate": 1, "rejected": 1, "retry": 1},
  "cursor": 4812, "pending_proposal_count": 2 }
```

| status | client action |
|---|---|
| `accepted` | drop from the queue. May carry `warning` (`seq_taken`: a live session already uses that seq; both are kept, show "delete one in History"). |
| `duplicate` | drop from the queue (the server already has it) |
| `retry` | **keep it queued and send it again later.** The event is valid but depends on something that has not arrived: `seq_gap` (a not-yet-due session), `unknown_session`, `unknown_proposal`, `unknown_aux_set`, `unknown_slot` for an `added:` slot. Never a permanent failure. The server already re-tries these inside one batch after the others, so an out-of-order batch lands in one request. |
| `rejected` | permanent. Do not resend. Codes: `invalid_event` (shape; `message` lists the fields), `uuid_reuse` (that id was used for different content), `wrong_program`, `session_exists`, `session_mismatch` (the seq belongs to the other session key), `unknown_session_key`, `unknown_slot`, `unknown_alternative`, `unknown_accessory`, `accessory_exists`, `aux_exists`, `bad_tm`, `tm_needs_confirm`, `already_decided`, `bad_proposal_id`, `unknown_lift` |

A login redirect or a network error is not a result: keep the queue and show "Sign in to sync" / "N not synced".

`cursor` is the arrival number (`ord`) of the newest stored event. `GET /events?after=<cursor>&limit=` pages through the raw log.

## Event types

Session events carry `session_id`. `slot` ids are `<lift>:<kind>:<n>` (`squat:work:3`) for lifts and `<accessory>:<i>` for prescribed accessories; an accessory added to a session has slots `added:<key>:<i>`.

| type | payload | notes |
|---|---|---|
| `session_started` | `seq` (int >= 0), `session_key` ("A"/"B") | `seq` comes from the next-session payload. `seq` ahead of the next one: `retry seq_gap`. Wrong key for the seq: `rejected session_mismatch`. A seq already used by a live session is accepted with a `seq_taken` warning. |
| `set_logged` | `slot`, `reps` (0-200), `weight` (lb, optional), `prescribed_weight` (optional, display only) | A second `set_logged` for a slot replaces the first (last writer by `at`). A main top set logged without a weight derives from the weight the plate plan prescribes. |
| `set_corrected` | `slot`, and `reps` and/or `weight` (`weight: null` clears it) | Partial replacement. Corrections re-derive proposals of an ended session. The app does not send one when Save leaves the weight and reps as they were (a no-op correction is only noise in the log); the server still accepts it. |
| `set_skipped` | `slot`, `reason` (optional) | A skipped set derives nothing. Allowed after `set_logged` for the same slot (the app's "Skip set" on a logged set): the row stays with `skipped = 1`, its numbers are kept for `set_unskipped`. |
| `set_unskipped` | `slot` | The slot's last logged value, if any, counts again. |
| `set_cleared` | `slot` | Back to pending: the slot's logged numbers and any skip are dropped and it derives nothing (no `set_logs` row; its proposals re-derive). Reversible: a later `set_logged` (or `set_corrected` with reps) logs it again. Sent by the app's "Not done" on a set opened for editing. |
| `rest_event` | `kind` (`pause`, `resume`, `target_reached`, `app_hidden`, `app_visible`), `slot_after` (optional: the set the rest leads to) | Rest-timer telemetry the phone sends on its own, with no button: the pause and resume taps, the moment the rest target buzz is due (only when it is on time, never replayed late), and the app going to the background / coming back while a session runs (repeats of the same state are not sent; no per-second events). Stored and exported only: it never changes a projection decision, a proposal or a suggestion. A session that is not started yet is `retry unknown_session`; unknown `kind` or extra fields are `rejected invalid_event`. Replays are `duplicate` like any event. See "Export" for the derived summary. |
| `aux_set_added` | `aux_id` (uuid), `exercise`, `reps`, `weight` (optional), `note` (optional) | An extra set outside the prescription. Never counts toward progress. |
| `aux_set_corrected` | `aux_id`, and `reps` and/or `weight` (`weight: null` clears it) | Partial replacement of an AUX set, same rules as `set_corrected`. `retry` (`unknown_aux_set`) until its `aux_set_added` has arrived. The app sends this instead of delete + add when you edit a logged AUX set. |
| `aux_set_deleted` | `aux_id` | |
| `accessory_swapped` | `accessory` (key), `to` (its name, one of its configured alternatives, or any catalog name) | Swapping back to the configured name is allowed. |
| `accessory_added` | `key` (`[a-z0-9_]{1,32}`), `name`, `sets`, `reps`, `reps_max` (optional), `per_side` (optional) | Slots `added:<key>:1..sets`. |
| `session_ended` | `ended_early` (bool), `minimum` (bool), `note` (optional). The app sends it at End and, when a note is typed on the summary, once more with the note (the projection keeps the last one) | The session counts as done, early or not. `minimum`: only main work sets count toward derivation. Proposals are derived when a session is ended. |
| `session_deleted` | `reason` (optional) | Hides the session from history and progress; its proposals, and any TM they changed, disappear. Its seq is free again if it was the last one. |
| `session_restored` | `{}` | Undoes `session_deleted`: everything comes back. |
| `tm_proposal_decided` | `proposal` (id, see below), `decision` ("accept"/"hold"), for accept: `tm` (the TM applied, required), `proposed_tm` (what the screen showed), `confirm` (bool) | `tm` differing from the proposed value is a manual override: it must be a multiple of the lift's step and >= the 45 lb bar (`bad_tm`), and more than 25% from the TM in force needs `confirm: true` (`tm_needs_confirm`). Applies from the next session started after the decision. The first decision for a proposal wins; the opposite later decision is `already_decided`; a decision on a superseded proposal made after the newer one existed is `already_decided`. A decision whose proposal has since vanished (session deleted, top set corrected) is kept and applies again if the proposal comes back. |
| `suggestion_decided` | `suggestion` (id string), `kind` ("rest"/"accessory"), `decision` ("accept"/"keep"), `apply` (optional settings change, applied only on accept) | Records the decision; the suggestions themselves are derived by the server, see "Suggestions". |
| `settings_changed` | `changes`: any of `plate_inventory` (`[{plate, count}]`, plates TOTAL, loading uses pairs), `rest_targets` (`{bar,warmup,work,amrap,supplemental,accessory: seconds}`, merged key by key; plus per-lift overrides `"<lift>:work"` / `"<lift>:supplemental"`, which beat the global kind, `unknown_lift` if the lift is not in the program), `increments` (`{lift: lb}`, merged), `default_accessories` (`{accessory key: name, null clears}`), `rest_buzz`, `second_buzz_offset_s` (default 180), `keep_awake`, `ha_hooks` (`{start,end,rest: bool}`, merged, default all true: the Home Assistant hook toggles, see [ha-hooks.md](ha-hooks.md)), `program` (id of a program file, see "Programs"; `unknown_program` otherwise) | Re-plans future sessions only: a session snapshots TMs and settings when it starts, history keeps what was lifted, and a session in progress keeps its plates. |

### Proposal ids

`"<reason>:<lift>:<trigger session id>"`, e.g. `calibration:squat:0b8f...`. Reasons: `calibration` (sessions 1 and 2), `cycle_end` (after a Leader or Anchor block), `tm_test_fail` (fewer than 3 reps at 100%, or a lighter weight). The id is stable across rebuilds. Statuses: `pending`, `accepted`, `held`, `superseded` (an undecided proposal for a lift that has a later one).

## Reading

| endpoint | returns |
|---|---|
| `GET /state` | One snapshot with everything the client needs after a sync: `server` (`cursor`, event count, `schema`), `program`, `position`, `blocks`, `completed_sessions`, `current_session` (the in-progress session summary or null), `next_session` (the full prescription payload with plate plans, below), `tms` (per lift: `tm`, `effective_from_seq`, `set_at`, `source`), `pending_proposals`, `settings`, `recent_history` (last 10 session summaries) |
| `GET /sessions/next` | Just the `next_session` payload, with `ETag` / `If-None-Match` (304). If a session is in progress it is that session, rebuilt from the TMs and plates frozen when it started (`in_progress: true`, `session_id`). Otherwise the next session with TMs and settings in force now (`session_id: null`). |
| `GET /history?include_deleted=&limit=&before_seq=` | Session summaries, newest first: `id`, `seq`, `session_key`, `block_key`, `wave`, `started_at`, `ended_at`, `status` (`done` / `in_progress` / `deleted`), `ended_early`, `minimum`, `note`, `sets_logged`, `sets_skipped` (both count every set, warm-ups included, kept for compatibility), `working_sets_done`, `working_sets_skipped`, `accessory_done`, `accessory_skipped`, `warmups_done`, `warmups_skipped` (the definition the app shows, "16 work sets · 13 accessory": working sets are the main-lift work, AMRAP and FSL sets; accessory sets are counted apart in `accessory_*`; bar and warm-up sets in `warmups_*`; AUX sets are in none; `work_logged` / `work_skipped` are aliases of the first two. Servers before this change counted accessory sets as working sets and have no `accessory_*` fields), `top_sets` (`lift`, `slot`, `weight`, `reps`, `e1rm`) |
| `GET /history/{session_id}` | A summary plus `tms` (as prescribed), `plates` (`bar`, `inventory` in force that day: what the History steppers may load), `prescription` (every lift set and accessory with the plate plan of that day and its `log`: `status` `logged`/`skipped`/`unlogged`, `weight`, `reps`; accessories also `chosen_name` and `chosen_equipment`), `added_accessories`, `aux_sets`, `proposals` it triggered, and `events`: its audit trail |
| `GET /program` | position, TMs, pending proposals, block layout, recent sessions |
| `GET /suggestions?status=pending\|accepted\|kept\|all` | the derived suggestions (below), read-only; `/state` carries the pending ones as `pending_suggestions` |
| `GET /tm-proposals?status=pending\|accepted\|held\|superseded\|all` | proposals, read-only |
| `GET /tm-history?lift=` | TM history rows (`idx`, `lift`, `tm`, `effective_from_seq`, `set_at` (null for the initial TMs), `source` `initial`/`accepted`/`manual`, `proposal_id`) |
| `GET /events?after=&limit=` | the raw log in arrival order |
| `GET /export` | `{export_schema, exported_at, program, events: [...all of them...], projection: {...tables...}, rest_summary: [...]}`; the events alone rebuild everything (`rest_summary` is derived from them, see below) |
| `GET /export.csv` | one row per logged or skipped set plus one per aux set (`kind` `aux`), oldest session first. The last columns are `gap_s`, `paused_s`, `rest_s` (per set, see below) and `weekday`, `local_time` (the session's start; blank `gap_s`/`rest_s` for a session's first set and for aux sets) |
| `GET /health` | liveness + `schema` |

The next-session payload also carries `catalog` (the approved accessory list: `name`, `slot`, `equipment`, `start_weight`, `reps`, `reps_max`, `per_side`; every name is a valid `accessory_swapped` target) and `rack_rule` (`{equipment, lifts}`: no such equipment while one of those lifts is still to do). It is otherwise unchanged from sprint 1 (lifts with per-set weight, plate stacks and deltas, accessories) plus: `session_id`, `in_progress`, `settings` (everything but the plate inventory), `plates.inventory` (the inventory in force for that session), and per accessory `configured_name`, `added`; the accessory `name` already reflects the swap (in progress) or the default accessory setting.

### Rest telemetry in the export

`rest_summary` (JSON export; the same numbers feed the CSV columns) has one entry per session, oldest first: `session_id`, `seq`, `deleted`, `started_at`, `weekday` (`Mon`..`Sun`) and `local_time` (`HH:MM`) of the start in the zone set by `EZGYM_TZ` (default `America/Los_Angeles`; `deploy/vault_export.py` uses `--tz`), `telemetry` (false when the session sent no `rest_event`: its rest numbers still include the set itself), `paused_s` and `hidden_s` totals, `target_reached` (count) and `sets`: per logged, not skipped set in log order `{slot, logged_at, gap_s, paused_s, hidden_s, rest_s}`. `gap_s` is the time since the previous logged set, `paused_s` the part of it the rest timer was paused, `rest_s = gap_s - paused_s` (all null for the first set of a session), `hidden_s` the part the app was in the background (informational, not subtracted). A `pause` with no `resume` ends at the next logged set; an `app_hidden` with no `app_visible` ends at the session's last event. The log of a set uses its latest `set_logged` (re-logs after `set_cleared` count by their own time). A `set_corrected` with `reps` un-skips the slot, and logs it (at the correction's time) if it was cleared, as the projection does.

## Programs (Settings > Program)

The server loads the startup program (`EZGYM_PROGRAM_FILE`, default `programs/newborn_531.toml`) and every other valid `*.toml` in `EZGYM_PROGRAMS_DIR` (default `programs/`; a file that does not parse is skipped and logged). `GET /state` lists them as `programs` (`id`, `name`, `file`, `active`, `session_order`, `lifts`, `blocks`). `settings_changed {program: <id>}` switches: the `program` setting is part of the settings every session snapshots when it starts, so

* **future** sessions (and `/sessions/next`, `/state`, `/program`) come from the new program; a session in progress keeps the program it started on;
* TMs, TM history, proposals and the session position (`seq`) carry over (a lift the old program did not have starts at the new program's starting TM; lifts both share keep their TM);
* **history** keeps each session's program: `program_id` and `program_name` on every summary, and `GET /history/{id}` prescribes it from its own program;
* plate inventory, rest targets and the other settings carry over; a lift the settings know nothing about yet gets the new program's `tm_increment`.

Events may carry the `program_id` of any known program (`wrong_program` otherwise). `GET /state` also returns `program.lifts` (`key`, `name`, `step`, `tm_increment`) and `program.accessories` (`key`, `name`, `slot`, `session_key`, `lifts`, `pairs_with`), which Settings reads. A second program for tests lives in `api/tests/fixtures/programs/`; production lists only `newborn_531` until Edward adds a file.

## Suggestions

Derived on every read from the projection tables and the raw `set_logged` device times (`app/services/suggestions.py`); never stored, so they always agree with the log. A decided id (`suggestion_decided`, accept or keep) is no longer pending. Every suggestion carries `id`, `kind`, `title`, `was` / `now` (display strings), `detail`, and `apply` (the `settings_changed` payload an accept sends, or null).

* **Accessory double progression** (`kind: "accessory"`, id `accessory:<name slug>:<session id>`). For each accessory name, take the newest finished session in which it was lifted. When every prescribed set was logged at one weight and hit the top of the rep range (`reps_max`, or `reps` when there is no range), suggest the next loadable weight for its equipment with reps back to the bottom of the range: PowerBlock 5-50 lb per hand with 2.5 lb adders (nothing past 50), pulley and barbell from the plate inventory in force (pulley base 0, plates in pairs split over two sides), bodyweight nothing. A swapped accessory follows its name (catalog rep range and equipment). Accept has no settings change: the accepted weight is returned as `accessory_next` (`{name: weight}`) in the next-session payload until that accessory is lifted again, and the app starts its stepper there. Keep dismisses that session's evidence; a later session that hits the top again is a new id.
* **Rest targets** (`kind: "rest"`, id `rest:<key>:<current s>:<proposed s>`, `apply: {rest_targets: {<key>: s}}`; `<key>` is `<lift>:work` / `<lift>:supplemental` for those two kinds, because Settings has a target per lift, and the bare kind for the rest; the title names the lift, "Squat work rest"). The gap between a logged set and the next logged set (device times) is the rest after the first set, filed under that set's kind (`bar`, `warmup`, `work`, `amrap`, `supplemental`, `accessory`). Only pairs of one exercise, or a main lift and its paired accessory, count; FSL straight into its partner has no timer and is skipped; gaps under 10 s or over 20 min are not rests.
  * **Filing.** A week-1 calibration set (`calibration=true`, `amrap=false`, kind `work`) is filed under `amrap`, because its timer is the AMRAP timer. In a superset pair the timer that runs is the one after the partner set, so a gap from a paired accessory set to the next FSL set of its lift is filed under `<lift>:supplemental`, never `accessory`.
  * **Set time allowance.** A log gap includes the time the next set took, so a per-kind allowance for that set (bar 20 s, warm-up 30 s, work 45 s, AMRAP 60 s, FSL 45 s, accessory 40 s, by the kind of the later set) is subtracted from each gap before the median; without it a lifter who obeys the timer would be told to lengthen it every cycle. A superset pair gap also subtracts the partner set's allowance (accessory, 40 s): the lifter does the next FSL set and its partner set, then taps both, so both sit inside the gap.
  * **Evidence needed.** Per key, the last 3 finished sessions that have gaps of that kind. Rests longer than 2 times the larger of the target in force and the median of all the rests (a phone call, a plate swap) are dropped first (judged against the lifter's own rests as well as the target, so a lifter who really rests much longer than the target can still be offered a longer one), then at least 4 gaps from at least 2 finished sessions must remain, or nothing is suggested. The median of what is left, when it differs from the target in force by 30 s or more, is rounded to 15 s and proposed.
  * Keep dismisses that exact proposal; a different median gives a new id.

## Projection rules

The cache tables (`sessions`, `set_logs`, `aux_sets`, `session_accessories`, `tm_proposals`, `tm_history`, `suggestion_decisions`, `settings`, `ignored_events`) are rewritten from the whole log after every accepted batch by `app.events.projection.project()`, a pure function of the SET of events:

* Events are folded in `(at, id)` order, never in arrival order, so arrival order, duplicates and batching cannot change the result.
* Per slot, the last of `set_logged` / `set_corrected` / `set_skipped` / `set_unskipped` / `set_cleared` wins (field by field for corrections).
* A session's TMs are the initial TMs plus the accepted decisions made before it started whose proposal exists; its slots, weights and proposals are derived from them with the sprint 1 engine (`prescription`, `progression`).
* A session's proposals come from its own sets, so deleting it removes them and restoring it brings them back, including accepted TM changes.
* `ignored_events` lists events that are in the log but changed nothing at projection time (for example a set for an unknown slot).
* `rebuild_projection(conn, program)` reproduces every table exactly. It is property-tested with seeded random event sequences, shuffled and duplicated delivery, and delete/restore (`api/tests/test_projection_property.py`).

## Not built (TODO, on purpose)

* **Nightly export into the ESD vault and the cycle-end summary note**: built as `deploy/vault_export.py`, which reads the DB directly (read-only) and mirrors `GET /export` / `GET /export.csv`; see [ops.md](ops.md).
