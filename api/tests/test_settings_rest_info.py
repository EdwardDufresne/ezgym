"""Settings: per-lift rest targets and the program info Settings reads from /state."""
from tests.api_helpers import event
from tests.event_helpers import one, state


def test_per_lift_rest_targets_default_and_validate(client):
    st = state(client)["settings"]["rest_targets"]
    assert st["squat:work"] == 210 and st["deadlift:work"] == 210 and st["work"] == 180 and st["accessory"] == 75
    r = one(client, event("settings_changed", {"changes": {"rest_targets": {"bench:work": 195, "squat:supplemental": 150}}}))
    assert r["status"] == "accepted"
    st = state(client)["settings"]["rest_targets"]
    assert st["bench:work"] == 195 and st["squat:supplemental"] == 150 and st["squat:work"] == 210      # merged key by key
    assert one(client, event("settings_changed", {"changes": {"rest_targets": {"curl:work": 60}}}))["code"] == "unknown_lift"
    assert one(client, event("settings_changed", {"changes": {"rest_targets": {"squat:amrap": 60}}}))["code"] == "invalid_event"


def test_state_program_info_for_settings(client):
    prog = state(client)["program"]
    assert [x["key"] for x in prog["lifts"]] == ["squat", "bench", "deadlift", "press"]
    assert prog["lifts"][0]["step"] == 5.0 and prog["lifts"][0]["tm_increment"] == 10.0
    face = next(a for a in prog["accessories"] if a["key"] == "face_pull")
    assert face["slot"] == "Upper back" and face["session_key"] == "A" and "bench" in face["lifts"]


def test_state_reports_resolved_program_not_stale_setting(client, db_path):
    import sqlite3
    resolved = state(client)["settings"]["program"]
    c = sqlite3.connect(db_path)
    c.execute("INSERT OR REPLACE INTO settings(key, value_json) VALUES ('program', '\"removed_program\"')")
    c.commit()
    c.close()
    assert state(client)["settings"]["program"] == resolved
