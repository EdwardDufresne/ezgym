"""rest_event: rest-timer telemetry. Accepted, stored, exported, never part of a projection decision."""
import csv
import io
import json

import pytest

from tests.api_helpers import PREFIX, event, new_uuid
from tests.event_helpers import get, one, send, start
from tests.test_vault_export import run as run_vault


def T(sec):
    """Device time `sec` seconds after 2026-11-26 18:00:00Z (a Thursday, 10:00 in Seattle)."""
    s = int(sec)
    return f"2026-11-26T18:{s // 60:02d}:{s % 60:02d}.000Z"


def re_(sid, kind, at, **p):
    return event("rest_event", {"kind": kind, **p}, session_id=sid, at=T(at))


def timed_session(client):
    """Session started at t=0 with three lift sets logged at 60 s, 200 s and 400 s, plus rest telemetry."""
    sid = new_uuid()
    nxt = get(client, "/sessions/next").json()
    slots = [s["slot"] for lift in nxt["lifts"] for s in lift["sets"]][:3]
    assert one(client, event("session_started", {"seq": nxt["seq"], "session_key": nxt["session_key"]},
                             session_id=sid, at=T(0)))["status"] == "accepted"
    evs = [event("set_logged", {"slot": slots[0], "reps": 5, "weight": 100}, session_id=sid, at=T(60)),
           re_(sid, "app_hidden", 70),
           re_(sid, "app_visible", 90),
           re_(sid, "pause", 100, slot_after=slots[1]),
           re_(sid, "resume", 130, slot_after=slots[1]),
           re_(sid, "target_reached", 160, slot_after=slots[1]),
           event("set_logged", {"slot": slots[1], "reps": 5, "weight": 100}, session_id=sid, at=T(200)),
           re_(sid, "pause", 300),                       # never resumed: runs to the next logged set
           event("set_logged", {"slot": slots[2], "reps": 5, "weight": 100}, session_id=sid, at=T(400))]
    assert [r["status"] for r in send(client, *evs)] == ["accepted"] * len(evs)
    return sid, slots


def test_accepted_and_stored(client, db):
    sid, _ = start(client)
    r = one(client, event("rest_event", {"kind": "pause", "slot_after": "squat:work:1"}, session_id=sid))
    assert r["status"] == "accepted"
    row = db.execute("SELECT type, payload_json, session_id FROM events WHERE type = 'rest_event'").fetchone()
    assert row["session_id"] == sid and json.loads(row["payload_json"]) == {"kind": "pause", "slot_after": "squat:work:1"}
    for kind in ("resume", "target_reached", "app_hidden", "app_visible"):
        assert one(client, event("rest_event", {"kind": kind}, session_id=sid))["status"] == "accepted"


@pytest.mark.parametrize("payload", [{"kind": "sneeze"}, {}, {"kind": "pause", "extra": 1}, {"kind": "pause", "slot_after": ""},
                                     {"kind": "pause", "slot_after": "x" * 65}, {"kind": 3}])
def test_bad_payload_rejected(client, payload):
    sid, _ = start(client)
    r = one(client, event("rest_event", payload, session_id=sid))
    assert r["status"] == "rejected" and r["code"] == "invalid_event"


def test_needs_a_session(client):
    assert one(client, event("rest_event", {"kind": "pause"}))["status"] == "rejected"
    r = one(client, event("rest_event", {"kind": "pause"}, session_id=new_uuid()))
    assert r["status"] == "retry" and r["code"] == "unknown_session"


def test_replay_is_a_duplicate_and_reuse_is_rejected(client, db):
    sid, _ = start(client)
    ev = event("rest_event", {"kind": "resume"}, session_id=sid)
    assert one(client, ev)["status"] == "accepted"
    assert one(client, ev)["status"] == "duplicate"
    assert one(client, {**ev, "payload": {"kind": "pause"}})["code"] == "uuid_reuse"
    assert db.execute("SELECT COUNT(*) FROM events WHERE type = 'rest_event'").fetchone()[0] == 1


def test_never_changes_the_projection(client):
    sid, slots = timed_session(client)
    before = get(client, "/export").json()
    before.pop("exported_at")
    send(client, re_(sid, "pause", 410), re_(sid, "resume", 420), re_(sid, "app_hidden", 425))
    after = get(client, "/export").json()
    after.pop("exported_at")
    assert after["projection"] == before["projection"]
    assert after["rest_summary"] != before["rest_summary"]            # the telemetry itself is exported
    assert get(client, "/state").json()["current_session"]["id"] == sid


def test_summary_numbers(client):
    sid, slots = timed_session(client)
    exp = get(client, "/export").json()
    (s,) = exp["rest_summary"]
    assert s["session_id"] == sid and s["telemetry"] is True
    assert s["weekday"] == "Thu" and s["local_time"] == "10:00"
    assert s["target_reached"] == 1
    assert s["paused_s"] == 30 + 100 and s["hidden_s"] == 20          # second pause: 300 s -> next log at 400 s
    first, second, third = s["sets"]
    assert [x["slot"] for x in s["sets"]] == slots
    assert (first["gap_s"], first["rest_s"]) == (None, None)
    assert (second["gap_s"], second["paused_s"], second["rest_s"], second["hidden_s"]) == (140, 30, 110, 20)
    assert (third["gap_s"], third["paused_s"], third["rest_s"]) == (200, 100, 100)
    assert second["logged_at"] == T(200)


def test_summary_without_telemetry_and_cleared_sets(client):
    sid = new_uuid()
    nxt = get(client, "/sessions/next").json()
    slots = [s["slot"] for lift in nxt["lifts"] for s in lift["sets"]][:3]
    one(client, event("session_started", {"seq": nxt["seq"], "session_key": nxt["session_key"]}, session_id=sid, at=T(0)))
    send(client, *[event("set_logged", {"slot": sl, "reps": 5, "weight": 100}, session_id=sid, at=T(60 * (i + 1)))
                   for i, sl in enumerate(slots)],
         event("set_cleared", {"slot": slots[1]}, session_id=sid, at=T(200)))
    (s,) = get(client, "/export").json()["rest_summary"]
    assert s["telemetry"] is False and s["paused_s"] == 0
    assert [(x["slot"], x["rest_s"]) for x in s["sets"]] == [(slots[0], None), (slots[2], 120)]


def test_summary_follows_set_corrected_like_the_projection(client):
    """A correction with reps un-skips a set (D1 Skip, then fixed in History) and logs a cleared one again."""
    sid = new_uuid()
    nxt = get(client, "/sessions/next").json()
    slots = [s["slot"] for lift in nxt["lifts"] for s in lift["sets"]][:4]
    one(client, event("session_started", {"seq": nxt["seq"], "session_key": nxt["session_key"]}, session_id=sid, at=T(0)))
    send(client, *[event("set_logged", {"slot": sl, "reps": 5, "weight": 100}, session_id=sid, at=T(60 * (i + 1)))
                   for i, sl in enumerate(slots)],
         event("set_skipped", {"slot": slots[1]}, session_id=sid, at=T(250)),
         event("set_corrected", {"slot": slots[1], "reps": 6}, session_id=sid, at=T(260)),
         event("set_cleared", {"slot": slots[2]}, session_id=sid, at=T(270)),
         event("set_corrected", {"slot": slots[2], "reps": 4}, session_id=sid, at=T(280)))
    (s,) = get(client, "/export").json()["rest_summary"]
    by = {x["slot"]: x for x in s["sets"]}
    assert set(by) == set(slots), "the un-skipped and the re-logged slot are both counted"
    assert by[slots[1]]["rest_s"] == 60 and by[slots[3]]["rest_s"] is not None


def test_csv_columns(client):
    sid, slots = timed_session(client)
    rows = list(csv.DictReader(io.StringIO(get(client, "/export.csv").text)))
    by = {r["slot"]: r for r in rows}
    assert list(rows[0])[-5:] == ["gap_s", "paused_s", "rest_s", "weekday", "local_time"]
    assert (by[slots[1]]["gap_s"], by[slots[1]]["paused_s"], by[slots[1]]["rest_s"]) == ("140", "30", "110")
    assert by[slots[0]]["rest_s"] == "" and by[slots[0]]["weekday"] == "Thu" and by[slots[0]]["local_time"] == "10:00"


def test_vault_export_matches_api(client, db_path, tmp_path):
    timed_session(client)
    out = tmp_path / "vault"
    assert run_vault(db_path, out).returncode == 0
    api = get(client, "/export").json()
    mine = json.loads((out / "ezgym-export.json").read_text())
    api.pop("exported_at"), mine.pop("exported_at")
    assert mine == api and api["rest_summary"][0]["paused_s"] == 130
    assert (out / "ezgym-sets.csv").read_text() == get(client, "/export.csv").text
