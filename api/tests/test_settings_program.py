"""Settings > Program: the server lists program files, a settings_changed switches, history keeps each session's program."""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.program.config import load_programs
from tests.api_helpers import event
from tests.event_helpers import do_session, get, one, send, start, state

FIXTURES = Path(__file__).parent / "fixtures" / "programs"


@pytest.fixture
def app(db_path, clock_box):
    return create_app(db_path=db_path, programs_dir=FIXTURES, clock=lambda: clock_box[0])


def switch(client, pid):
    return one(client, event("settings_changed", {"changes": {"program": pid}}))


def test_registry_lists_files_and_skips_broken_ones():
    p = load_programs(programs_dir=FIXTURES)
    assert sorted(p.all_programs) == ["newborn_531", "second_531"]       # broken.toml is skipped, not fatal
    assert p.id == "newborn_531" and p.resolve("second_531").source == "second_531.toml"
    assert p.resolve("nope") is p and p.resolve(None) is p


def test_prod_programs_dir_lists_only_newborn():
    p = load_programs()
    assert list(p.all_programs) == ["newborn_531"]


def test_state_lists_programs_and_active(client):
    st = state(client)
    assert [(x["id"], x["active"]) for x in st["programs"]] == [("newborn_531", True), ("second_531", False)]
    assert st["settings"]["program"] == "newborn_531"
    assert st["program"]["id"] == "newborn_531"


def test_switch_unknown_program_rejected(client):
    r = switch(client, "ghost")
    assert (r["status"], r["code"]) == ("rejected", "unknown_program")
    assert "second_531" in r["options"]


def test_switch_changes_future_sessions_and_keeps_tms_and_history(client):
    do_session(client)
    before = state(client)
    assert before["completed_sessions"] == 1
    tms_before = {k: v["tm"] for k, v in before["tms"].items()}
    assert switch(client, "second_531")["status"] == "accepted"
    after = state(client)
    assert after["program"]["id"] == "second_531"
    assert after["next_session"]["program_id"] == "second_531"
    assert after["next_session"]["seq"] == before["next_session"]["seq"]         # the position carries over
    assert {k: v["tm"] for k, v in after["tms"].items()} == tms_before         # TMs carry over
    assert after["completed_sessions"] == 1                                      # history carries over
    hist = get(client, "/history").json()["sessions"]
    assert {h["program_id"] for h in hist} == {"newborn_531"}                   # old sessions keep their program
    assert {h["program_name"] for h in hist} == {before["program"]["name"]}
    do_session(client)                                                           # a new session is stamped with the new program
    hist = get(client, "/history").json()["sessions"]
    assert hist[0]["program_id"] == "second_531" and hist[-1]["program_id"] == "newborn_531"
    assert hist[0]["program_name"] == "Second 5/3/1 (test fixture)"


def test_switch_back_and_survives_restart(client, app):
    switch(client, "second_531")
    switch(client, "newborn_531")
    assert state(client)["settings"]["program"] == "newborn_531"
    switch(client, "second_531")
    with TestClient(app) as again:                       # restart: the setting comes back from the log
        assert state(again)["program"]["id"] == "second_531"


def test_session_in_progress_keeps_its_program(client):
    sid, _ = start(client)
    switch(client, "second_531")
    nxt = get(client, "/sessions/next").json()
    assert nxt["in_progress"] and nxt["program_id"] == "newborn_531"
    send(client, event("session_ended", {"ended_early": True}, session_id=sid))
    assert get(client, "/sessions/next").json()["program_id"] == "second_531"


def test_switch_and_increment_in_one_batch_validates_against_target(client):
    r = send(client, event("settings_changed", {"changes": {"program": "second_531", "increments": {"squat": 5}}}))[0]
    assert r["status"] == "accepted"
    assert state(client)["settings"]["increments"]["squat"] == 5


def test_event_program_id_must_be_a_known_program(client):
    ok = event("settings_changed", {"changes": {"rest_buzz": False}})
    ok["program_id"] = "second_531"
    assert one(client, ok)["status"] == "accepted"
    bad = event("settings_changed", {"changes": {"rest_buzz": True}})
    bad["program_id"] = "ghost"
    assert one(client, bad)["code"] == "wrong_program"
