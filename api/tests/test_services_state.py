"""Service-level tests (state reads over the projection, app wiring) that do not need many HTTP round trips."""
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db as dbmod
from app.events.store import ingest, rebuild_projection
from app.main import app as module_app, create_app
from app.services.errors import ApiError
from app.services.state import (completed_count, current_tms, in_progress_session, list_proposals, next_seq, program_state,
                                tm_history)
from tests.conftest import FIXED_NOW


@pytest.fixture
def conn(db_path, program):
    c = dbmod.connect(db_path)
    dbmod.init_db(c, program, now=FIXED_NOW)
    yield c
    c.close()


def ev(type_, payload, at, sid=None, id_=None):
    import uuid
    e = {"id": id_ or str(uuid.uuid4()), "type": type_, "at": f"2026-11-26T18:00:{at:02d}.000Z", "payload": payload}
    if sid:
        e["session_id"] = sid
    return e


SID = "00000000-0000-4000-8000-000000000001"


def start(conn, program, seq=0, key="A", sid=SID, at=1):
    out = ingest(conn, program, [ev("session_started", {"seq": seq, "session_key": key}, at, sid)], now=FIXED_NOW)
    assert out.counts["accepted"] == 1, out.results


def test_empty_log_state(conn, program):
    assert completed_count(conn) == 0 and next_seq(conn) == 0 and in_progress_session(conn) is None
    assert current_tms(conn, program) == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    assert list(current_tms(conn, program)) == list(program.lifts)


def test_started_session_is_in_progress_and_takes_the_seq(conn, program):
    start(conn, program)
    assert next_seq(conn) == 1 and completed_count(conn) == 0
    assert in_progress_session(conn)["id"] == SID
    ingest(conn, program, [ev("session_ended", {}, 5, SID)], now=FIXED_NOW)
    assert completed_count(conn) == 1 and in_progress_session(conn) is None


def test_deleting_the_last_session_frees_its_seq(conn, program):
    start(conn, program)
    ingest(conn, program, [ev("session_ended", {}, 5, SID), ev("session_deleted", {}, 6, SID)], now=FIXED_NOW)
    assert next_seq(conn) == 0 and completed_count(conn) == 0
    ingest(conn, program, [ev("session_restored", {}, 7, SID)], now=FIXED_NOW)
    assert next_seq(conn) == 1 and completed_count(conn) == 1


def test_tm_history_filter_and_order(conn):
    assert [(h["idx"], h["lift"], h["source"]) for h in tm_history(conn)] == [
        (0, "squat", "initial"), (1, "bench", "initial"), (2, "deadlift", "initial"), (3, "press", "initial")]
    assert [h["tm"] for h in tm_history(conn, "bench")] == [180.0]
    assert tm_history(conn, "nothing") == []


def test_program_state_is_a_snapshot_dict(conn, program):
    st = program_state(conn, program, now=FIXED_NOW)
    assert st["generated_at"] == "2026-11-26T18:00:00Z" and st["completed_sessions"] == 0
    assert not conn.in_transaction


def test_list_proposals_rejects_unknown_status(conn):
    with pytest.raises(ApiError) as e:
        list_proposals(conn, "bogus")
    assert (e.value.status, e.value.code) == (422, "bad_status")


def test_rebuild_of_an_empty_log_is_stable(conn, program):
    before = [tuple(r) for r in conn.execute("SELECT * FROM tm_history ORDER BY idx")]
    rebuild_projection(conn, program)
    assert [tuple(r) for r in conn.execute("SELECT * FROM tm_history ORDER BY idx")] == before


def test_api_error_detail():
    e = ApiError(409, "seq_gap", "nope", expected_seq=3)
    assert e.detail == {"code": "seq_gap", "message": "nope", "expected_seq": 3} and e.status == 409


# ---------------------------------------------------------------- app wiring

def test_importing_the_module_app_touches_no_database(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    import importlib, app.main
    importlib.reload(app.main)
    assert not (tmp_path / "data").exists()
    assert module_app.title == "ezgym"


def test_app_uses_database_path_env_var(tmp_path, monkeypatch):
    target = tmp_path / "from-env.db"
    monkeypatch.delenv("EZGYM_DB_PATH", raising=False)
    monkeypatch.setenv("DATABASE_PATH", str(target))
    with TestClient(create_app()) as c:
        assert c.get("/api/v2/health").status_code == 200
    assert target.exists()
    c2 = sqlite3.connect(target)
    assert c2.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == 4
    c2.close()


def test_app_uses_real_clock_by_default(tmp_path):
    with TestClient(create_app(db_path=tmp_path / "x.db")) as c:
        stamp = c.get("/api/v2/program").json()["generated_at"]
    assert stamp.endswith("Z") and stamp[:4] >= "2026"


def test_routes_live_under_api_v2_only(client):
    assert client.get("/health").status_code == 404
    assert client.get("/api/v2/health").status_code == 200
    assert client.get("/api/v2/nope").status_code == 404
    assert client.get("/openapi.json").status_code == 200


def test_error_body_shape(client):
    r = client.get("/api/v2/history/11111111-1111-4111-8111-111111111111")
    assert r.status_code == 404
    assert set(r.json()) == {"detail"} and set(r.json()["detail"]) == {"code", "message"}


def test_custom_program_file_is_used(tmp_path):
    toml = (Path(__file__).resolve().parents[1] / "programs" / "newborn_531.toml").read_text()
    custom = tmp_path / "p.toml"
    custom.write_text(toml.replace('squat = 240.0', 'squat = 250.0'))
    with TestClient(create_app(program_path=custom, db_path=tmp_path / "x.db")) as c:
        assert c.get("/api/v2/tm-history").json()["history"][0]["tm"] == 250.0


def test_app_refuses_to_start_on_a_version_1_database(tmp_path):
    old = tmp_path / "old.db"
    c = sqlite3.connect(old)
    c.execute("CREATE TABLE client_writes (client_uuid TEXT PRIMARY KEY)")
    c.execute("PRAGMA user_version = 1")
    c.commit()
    c.close()
    with pytest.raises(RuntimeError, match="schema version 1 is not supported"):
        with TestClient(create_app(db_path=old)):
            pass
