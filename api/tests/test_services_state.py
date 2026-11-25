"""Chunk 3: service-level tests (state, proposals, app wiring) that do not need HTTP."""
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db as dbmod
from app.main import app as module_app, create_app
from app.program.progression import TmProposal
from app.schemas import DecisionIn
from app.services import proposals as proposals_svc
from app.services.errors import ApiError
from app.services.state import completed_count, current_tms, program_state, tm_history
from tests.conftest import FIXED_NOW


@pytest.fixture
def conn(db_path, program):
    c = dbmod.connect(db_path)
    dbmod.init_db(c, program, now=FIXED_NOW)
    yield c
    c.close()


def add_tm(conn, lift, tm, seq, source="accepted"):
    conn.execute("INSERT INTO tm_history (lift, tm, effective_from_seq, set_at, source) VALUES (?, ?, ?, 't', ?)",
                 (lift, tm, seq, source))


def add_session(conn, seq):
    conn.execute("INSERT INTO sessions (client_uuid, seq, session_key, macro_cycle, block_key, wave, performed_at, received_at) "
                 "VALUES (?, ?, 'A', 0, 'leader_1', 0, 't', 't')", (f"u{seq}", seq))


def test_completed_count(conn):
    assert completed_count(conn) == 0
    add_session(conn, 0)
    add_session(conn, 1)
    assert completed_count(conn) == 2


def test_current_tms_is_the_full_table(conn, program):
    assert current_tms(conn, program) == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    assert list(current_tms(conn, program)) == list(program.lifts)


def test_current_tms_respects_effective_seq(conn, program):
    add_tm(conn, "squat", 220.0, 2)
    add_tm(conn, "squat", 230.0, 5)
    assert [current_tms(conn, program, as_of_seq=s)["squat"] for s in (0, 1, 2, 4, 5, 9)] == [240, 240, 220, 220, 230, 230]
    assert current_tms(conn, program, as_of_seq=3)["bench"] == 180.0          # other lifts unaffected


def test_current_tms_default_is_the_next_session(conn, program):
    add_tm(conn, "squat", 220.0, 2)
    add_session(conn, 0)
    assert current_tms(conn, program)["squat"] == 240.0
    add_session(conn, 1)
    assert current_tms(conn, program)["squat"] == 220.0


def test_current_tms_tie_goes_to_highest_id(conn, program):
    add_tm(conn, "squat", 220.0, 2)
    add_tm(conn, "squat", 215.0, 2, source="manual")
    assert current_tms(conn, program, as_of_seq=2)["squat"] == 215.0


def test_current_tms_future_row_does_not_apply(conn, program):
    add_tm(conn, "squat", 300.0, 50)
    assert current_tms(conn, program, as_of_seq=49)["squat"] == 240.0


def test_current_tms_missing_lift_is_loud(db_path, program):
    c = dbmod.connect(db_path)
    c.executescript(dbmod.SCHEMA_FILE.read_text())       # schema but no seed
    with pytest.raises(RuntimeError, match="no training max recorded for 'squat'"):
        current_tms(c, program)
    c.close()


def test_tm_history_filter_and_order(conn):
    add_tm(conn, "bench", 165.0, 2)
    assert [(h["id"], h["lift"]) for h in tm_history(conn)] == [(1, "squat"), (2, "bench"), (3, "deadlift"), (4, "press"), (5, "bench")]
    assert [h["tm"] for h in tm_history(conn, "bench")] == [180.0, 165.0]
    assert tm_history(conn, "nothing") == []


def test_program_state_is_a_snapshot_dict(conn, program):
    st = program_state(conn, program, now=FIXED_NOW)
    assert st["generated_at"] == "2026-11-26T18:00:00Z" and st["completed_sessions"] == 0
    assert not conn.in_transaction


def proposal(lift="squat", tm=240.0, new=220.0, seq=0, reason="calibration"):
    return TmProposal(lift=lift, current_tm=tm, proposed_tm=new, reason=reason, trigger_seq=seq, detail={"k": 1})


def test_insert_proposals_supersedes_older_pending_for_that_lift(conn):
    with dbmod.transaction(conn):
        first = proposals_svc.insert_proposals(conn, [proposal(), proposal("bench", 180.0, 165.0)], now=FIXED_NOW)
        second = proposals_svc.insert_proposals(conn, [proposal(new=250.0, seq=5, reason="cycle_end")], now=FIXED_NOW)
    assert [p["status"] for p in first] == ["pending", "pending"] and second[0]["status"] == "pending"
    by = {p["id"]: p for p in proposals_svc.list_proposals(conn, "all")}
    assert by[1]["status"] == "superseded" and by[1]["decided_at"] == "2026-11-26T18:00:00Z"
    assert by[2]["status"] == "pending" and by[3]["status"] == "pending"
    assert [p["id"] for p in proposals_svc.list_proposals(conn)] == [2, 3]


def test_insert_proposals_two_for_same_lift_in_one_call_keeps_the_last(conn):
    with dbmod.transaction(conn):
        out = proposals_svc.insert_proposals(conn, [proposal(), proposal(new=250.0, reason="cycle_end")], now=FIXED_NOW)
    assert [p["status"] for p in out] == ["superseded", "pending"]


def test_insert_proposals_is_idempotent_per_trigger(conn):
    with dbmod.transaction(conn):
        a = proposals_svc.insert_proposals(conn, [proposal()], now=FIXED_NOW)
        b = proposals_svc.insert_proposals(conn, [proposal()], now=FIXED_NOW)
    assert len(a) == 1 and b == []
    assert len(proposals_svc.list_proposals(conn, "all")) == 1
    assert proposals_svc.list_proposals(conn)[0]["detail"] == {"k": 1}


def test_list_proposals_rejects_unknown_status(conn):
    with pytest.raises(ApiError) as e:
        proposals_svc.list_proposals(conn, "bogus")
    assert (e.value.status, e.value.code) == (422, "bad_status")


def test_decide_proposal_directly(conn, program):
    with dbmod.transaction(conn):
        proposals_svc.insert_proposals(conn, [proposal()], now=FIXED_NOW)
    data = DecisionIn(client_uuid="11111111-1111-4111-8111-111111111111", decision="accept")
    out = proposals_svc.decide_proposal(conn, program, 1, data, now=FIXED_NOW)
    assert out.status_code == 200 and out.body["tm_applied"] == 220.0
    assert not conn.in_transaction
    again = proposals_svc.decide_proposal(conn, program, 1, data, now=FIXED_NOW)
    assert again.body == {**out.body, "duplicate": True}


def test_failed_decision_rolls_back(conn, program):
    with dbmod.transaction(conn):
        proposals_svc.insert_proposals(conn, [proposal()], now=FIXED_NOW)
    data = DecisionIn(client_uuid="22222222-2222-4222-8222-222222222222", decision="accept", tm=222.0)
    with pytest.raises(ApiError):
        proposals_svc.decide_proposal(conn, program, 1, data, now=FIXED_NOW)
    assert conn.execute("SELECT COUNT(*) FROM client_writes").fetchone()[0] == 0
    assert not conn.in_transaction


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
    r = client.post("/api/v2/tm-proposals/9/decision", json={"client_uuid": "11111111-1111-4111-8111-111111111111", "decision": "hold"})
    assert r.status_code == 404
    assert set(r.json()) == {"detail"} and set(r.json()["detail"]) == {"code", "message"}


def test_custom_program_file_is_used(tmp_path):
    toml = (Path(__file__).resolve().parents[1] / "programs" / "newborn_531.toml").read_text()
    custom = tmp_path / "p.toml"
    custom.write_text(toml.replace('squat = 240.0', 'squat = 250.0'))
    with TestClient(create_app(program_path=custom, db_path=tmp_path / "x.db")) as c:
        assert c.get("/api/v2/tm-history").json()["history"][0]["tm"] == 250.0
