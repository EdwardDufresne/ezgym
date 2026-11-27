"""Chunk 3: schema init, TM seeding, connections, transactions, settings."""
import sqlite3
from types import SimpleNamespace

import pytest

from app import db as dbmod
from app.settings import DEFAULT_DB_PATH, db_path_setting
from tests.conftest import FIXED_NOW

TABLES = {"events", "sessions", "set_logs", "aux_sets", "session_accessories", "tm_proposals", "tm_history",
          "suggestion_decisions", "settings", "ignored_events"}


@pytest.fixture
def conn(db_path):
    c = dbmod.connect(db_path)
    yield c
    c.close()


def seed_rows(conn):
    return [dict(r) for r in conn.execute("SELECT * FROM tm_history ORDER BY idx")]


def test_init_db_creates_schema_and_seeds_starting_tms(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    names = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert TABLES <= names
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 2
    rows = seed_rows(conn)
    assert [(r["lift"], r["tm"], r["effective_from_seq"], r["source"], r["proposal_id"]) for r in rows] == [
        ("squat", 240.0, 0, "initial", None), ("bench", 180.0, 0, "initial", None),
        ("deadlift", 315.0, 0, "initial", None), ("press", 105.0, 0, "initial", None)]
    assert {r["set_at"] for r in rows} == {None}          # a projection has no wall-clock "now"


def test_init_db_is_idempotent(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    before = seed_rows(conn)
    dbmod.init_db(conn, program, now=FIXED_NOW.replace(year=2027))
    assert seed_rows(conn) == before


def test_init_db_rebuilds_nothing_on_an_existing_database(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    conn.execute("UPDATE tm_history SET tm = 1 WHERE lift = 'squat'")     # a hand-edit of the cache survives init
    dbmod.init_db(conn, program, now=FIXED_NOW)
    assert conn.execute("SELECT tm FROM tm_history WHERE lift = 'squat'").fetchone()[0] == 1


def test_init_db_fails_loudly_on_a_v1_database(conn, program):
    conn.execute("PRAGMA user_version = 1")
    conn.execute("CREATE TABLE client_writes (client_uuid TEXT)")
    with pytest.raises(RuntimeError, match="schema version 1 is not supported"):
        dbmod.init_db(conn, program, now=FIXED_NOW)


def test_init_db_rejects_unknown_schema_version(conn, program):
    conn.execute("PRAGMA user_version = 7")
    with pytest.raises(RuntimeError, match="schema version 7"):
        dbmod.init_db(conn, program, now=FIXED_NOW)


def test_init_db_matches_executescript(conn, program):
    """The statement splitter must yield the same schema as sqlite's own executescript."""
    dbmod.init_db(conn, program, now=FIXED_NOW)
    ref = sqlite3.connect(":memory:")
    ref.executescript(dbmod.SCHEMA_FILE.read_text())
    q = "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name"
    assert [tuple(r) for r in conn.execute(q)] == ref.execute(q).fetchall()


def test_failed_init_leaves_database_empty(db_path, program):
    """init runs in one transaction: a failure after the DDL leaves no half-built schema."""
    c = dbmod.connect(db_path)
    broken = SimpleNamespace(lifts=program.lifts, starting_tms={})      # seeding raises KeyError
    with pytest.raises((KeyError, AttributeError)):
        dbmod.init_db(c, broken, now=FIXED_NOW)
    assert c.execute("PRAGMA user_version").fetchone()[0] == 0
    assert c.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").fetchone()[0] == 0
    dbmod.init_db(c, program, now=FIXED_NOW)          # and a good retry works
    assert len(seed_rows(c)) == 4
    c.close()


def test_connection_pragmas(conn):
    assert conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    assert conn.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert conn.execute("PRAGMA busy_timeout").fetchone()[0] == 5000
    assert conn.isolation_level is None
    assert conn.row_factory is sqlite3.Row


SESSION_INS = ("INSERT INTO sessions (id, seq, session_key, program_id, macro_cycle, block_key, wave, started_at, tms_json, "
               "settings_json) VALUES (?, ?, 'A', 'p', 0, 'leader_1', 0, 't', '{}', '{}')")


def test_foreign_keys_enforced_and_cascade(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO set_logs (session_id, slot, exercise, kind, n, ord, logged_at) "
                     "VALUES ('nope', 's', 'e', 'work', 1, 0, 't')")
    conn.execute(SESSION_INS, ("s1", 0))
    conn.execute("INSERT INTO set_logs (session_id, slot, exercise, kind, n, ord, reps, logged_at) "
                 "VALUES ('s1', 's', 'e', 'work', 1, 0, 5, 't')")
    conn.execute("DELETE FROM sessions")
    assert conn.execute("SELECT COUNT(*) FROM set_logs").fetchone()[0] == 0


def test_schema_constraints_reject_bad_rows(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    conn.execute(SESSION_INS, ("a", 0))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(SESSION_INS, ("a", 1))          # id unique
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(SESSION_INS, ("c", -1))         # seq >= 0
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO tm_history (idx, lift, tm, effective_from_seq, set_at, source) VALUES (9, 'squat', 0, 0, 't', 'initial')")


EV_INS = ("INSERT INTO events (id, type, payload_json, device_time, received_at) VALUES (?, 'settings_changed', '{}', 't', 't')")


def test_events_are_append_only(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    conn.execute(EV_INS, ("e1",))
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        conn.execute("UPDATE events SET type = 'x'")
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        conn.execute("DELETE FROM events")
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(EV_INS, ("e1",))                # the client UUID is unique
    assert conn.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 1


def test_transaction_commits_and_rolls_back(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    with dbmod.transaction(conn):
        conn.execute("DELETE FROM tm_history WHERE lift = 'squat'")
    assert conn.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == 3
    with pytest.raises(ZeroDivisionError):
        with dbmod.transaction(conn):
            conn.execute("DELETE FROM tm_history")
            1 / 0
    assert conn.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == 3
    assert not conn.in_transaction


def test_transaction_serialises_writers(db_path, program):
    a, b = dbmod.connect(db_path), dbmod.connect(db_path)
    dbmod.init_db(a, program, now=FIXED_NOW)
    b.execute("PRAGMA busy_timeout = 50")
    with dbmod.transaction(a):
        with pytest.raises(sqlite3.OperationalError, match="locked"):
            b.execute("BEGIN IMMEDIATE")
    with dbmod.transaction(b):
        pass
    a.close()
    b.close()


def test_get_conn_gives_a_distinct_connection_per_request_and_closes_it(db_path, program):
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db_path=str(db_path))))
    gens = [dbmod.get_conn(request) for _ in range(2)]
    c1, c2 = (next(g) for g in gens)
    assert c1 is not c2
    c1.execute("SELECT 1")
    for g in gens:
        with pytest.raises(StopIteration):
            next(g)
    with pytest.raises(sqlite3.ProgrammingError):
        c1.execute("SELECT 1")
    with pytest.raises(sqlite3.ProgrammingError):
        c2.execute("SELECT 1")


def test_get_conn_closes_on_error(db_path):
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db_path=str(db_path))))
    g = dbmod.get_conn(request)
    c = next(g)
    with pytest.raises(RuntimeError):
        g.throw(RuntimeError("endpoint failed"))
    with pytest.raises(sqlite3.ProgrammingError):
        c.execute("SELECT 1")


def test_db_path_environment(monkeypatch, tmp_path):
    monkeypatch.delenv("EZGYM_DB_PATH", raising=False)
    monkeypatch.delenv("DATABASE_PATH", raising=False)
    assert db_path_setting() == DEFAULT_DB_PATH
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "a.db"))
    assert db_path_setting() == tmp_path / "a.db"
    monkeypatch.setenv("EZGYM_DB_PATH", str(tmp_path / "b.db"))
    assert db_path_setting() == tmp_path / "b.db"          # the documented name wins


def test_get_db_path_creates_parent_directory(monkeypatch, tmp_path):
    target = tmp_path / "nested" / "dir" / "x.db"
    monkeypatch.setenv("EZGYM_DB_PATH", str(target))
    assert dbmod.get_db_path() == target
    assert target.parent.is_dir()
    c = dbmod.connect()
    c.execute("CREATE TABLE t (a)")
    c.close()
    assert target.exists()
