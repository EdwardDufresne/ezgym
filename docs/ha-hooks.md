# Home Assistant hooks

**Status: built in the ezgym server, off until the env vars are set. Nothing in Home Assistant has been changed.
The YAML below is a proposal for Edward to approve and paste himself.**

## What ezgym sends

The server POSTs a small JSON body to a Home Assistant webhook when:

| Hook | Env var | When |
|---|---|---|
| `start` | `EZGYM_HA_WEBHOOK_START` | a `session_started` event is accepted |
| `end` | `EZGYM_HA_WEBHOOK_END` | a `session_ended` event is accepted |
| `rest` | `EZGYM_HA_WEBHOOK_REST` | one rest target after a `set_logged` event is accepted, if no newer set was logged by then |

Rules:
- An env var that is unset or empty turns that hook off. The URLs are secrets (a webhook id is the only credential): they are never logged, never returned by the API, never in an error message. Put them in the compose env file, not in the repo.
- A hook fires only for a **fresh** event: device time within 10 minutes of the server clock. A late offline sync of an old workout fires nothing.
- Settings > Home Assistant has a toggle per hook (`ha_hooks: {start, end, rest}` in `settings_changed`, default all on). Off means the server skips it. The toggles live in the event log like every other setting.
- Failures never block ingest: posts run on background threads with a 5 s timeout and every error is swallowed (the log line has the hook name and error class only). A failed post is not retried.
- The rest timer is in memory: the next `set_logged` or a `session_ended` cancels it, a server restart drops it (one missed notification, nothing else).
- "Next set" is the next slot in prescription order that has no log row yet (lifts in session order, warm-ups through supplemental, then accessories). The phone's card order can differ slightly (accessories interleave with FSL sets), so after an FSL set the notification may name the next FSL set while the phone shows the paired accessory. Plates are per side, from the plate inventory the session started with.

### Bodies

`start` / `end`:
```json
{"event": "session_started", "session_id": "…", "at": "2026-11-30T17:00:00Z", "seq": 0, "session_key": "A", "title": "Session A"}
{"event": "session_ended", "session_id": "…", "at": "…", "seq": 0, "session_key": "A", "title": "Session A", "ended_early": false}
```

`rest`:
```json
{"event": "rest_end", "session_id": "…", "logged_slot": "squat:work:1", "rest_seconds": 180,
 "next": {"slot": "squat:work:2", "exercise": "squat", "name": "Squat", "kind": "work", "weight": 180.0,
          "reps": 5, "reps_max": null, "amrap": false,
          "plates_per_side": [{"plate": 25.0, "count": 2}, {"plate": 15.0, "count": 1}, {"plate": 2.5, "count": 1}],
          "plates_text": "25 + 25 + 15 + 2.5"},
 "message": "Squat: 180 lb x 5 (per side: 25 + 25 + 15 + 2.5)"}
```
For an accessory `weight` is null, `plates_per_side` is empty and `message` is e.g. `Pulley face pull: 12-15 reps`.

## Server setup (EZServer compose, for Edward to apply)

In the ezgym service environment (use the real webhook ids, long random strings):
```yaml
environment:
  EZGYM_HA_WEBHOOK_START: "http://192.168.1.12:8123/api/webhook/ezgym_lifting_start_<random>"
  EZGYM_HA_WEBHOOK_END:   "http://192.168.1.12:8123/api/webhook/ezgym_lifting_end_<random>"
  EZGYM_HA_WEBHOOK_REST:  "http://192.168.1.12:8123/api/webhook/ezgym_lifting_rest_<random>"
```
HA is on the LAN (`hass`, 192.168.1.12), so the plain `http://` LAN address is fine; the webhooks are `local_only: true` below.

## Home Assistant side: PROPOSED, needs Edward's approval

Replace `notify.mobile_app_edwards_phone` with the phone's real notify service, and set the real webhook ids. Not applied anywhere.

Helper (Settings > Devices > Helpers, or YAML):
```yaml
input_boolean:
  lifting:
    name: Lifting
    icon: mdi:dumbbell
```

Automations:
```yaml
automation:
  - alias: ezgym - workout started
    id: ezgym_workout_started
    mode: single
    triggers:
      - trigger: webhook
        webhook_id: ezgym_lifting_start_<random>
        allowed_methods: [POST]
        local_only: true
    actions:
      - action: input_boolean.turn_on
        target: {entity_id: input_boolean.lifting}
      # Do Not Disturb on the phone (companion app command; needs the "Do not disturb" permission granted in the app)
      - action: notify.mobile_app_edwards_phone
        data:
          message: command_dnd
          data:
            command: priority_only     # or alarms_only / total_silence

  - alias: ezgym - workout finished
    id: ezgym_workout_finished
    mode: single
    triggers:
      - trigger: webhook
        webhook_id: ezgym_lifting_end_<random>
        allowed_methods: [POST]
        local_only: true
    actions:
      - action: input_boolean.turn_off
        target: {entity_id: input_boolean.lifting}
      - action: notify.mobile_app_edwards_phone
        data:
          message: command_dnd
          data:
            command: "off"

  - alias: ezgym - rest over, next set
    id: ezgym_rest_over
    mode: restart
    triggers:
      - trigger: webhook
        webhook_id: ezgym_lifting_rest_<random>
        allowed_methods: [POST]
        local_only: true
    # No condition on input_boolean.lifting on purpose: the three Settings toggles are
    # independent, so "Rest over" must work even with "On start" switched off.
    actions:
      - action: notify.mobile_app_edwards_phone
        data:
          title: Rest over
          message: "{{ trigger.json.message }}"
          data:
            tag: ezgym_rest          # replaces the previous one instead of stacking
            channel: ezgym_rest
            importance: high
            ttl: 0
            priority: high
```
Notes for the approval:
- Webhook triggers expose the body as `trigger.json`.
- The rest notification must get through DND: `priority_only` lets notifications from the companion app through only if the app is allowed as a priority app in Android's DND settings (or use the `alarms_only` variant and an alarm-stream TTS instead). Check once on the phone.
- The dashboard card: show `input_boolean.lifting` as an ordinary entity or badge.
- The rest automation deliberately has no `lifting` condition, so the Settings toggles stay independent (turning "On start" off does not silence rest notifications). Stale notifications are guarded on the server instead: the rest hook only fires for a fresh `set_logged` (within 10 minutes), the timer is cancelled by the next set or by `session_ended` (whether or not the "On finish" hook is on), and a server restart drops it. If you add a `lifting` condition yourself, "Rest over" then also needs "On start" on.

## Tests
`api/tests/test_ha_hooks.py` (stub HTTP server, fake timer: fresh/stale, toggles, timer cancel, failures never block ingest) and `web/e2e/ha.test.cjs` (real API, both screen sizes, Settings toggles then Start and the rest-end post).
