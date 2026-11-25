"""Chunk 3: schema init, TM seeding, connections, transactions, settings."""
import sqlite3
from types import SimpleNamespace

import pytest

from app import db as dbmod
from app.settings import DEFAULT_DB_PATH, db_path_setting
from tests.conftest import FIXED_NOW

TABLES = {"client_writes", "sessions", "set_logs", "tm_proposals", "tm_history"}


@pytest.fixture
def conn(db_path):
    c = dbmod.connect(db_path)
    yield c
    c.close()


def seed_rows(conn):
    return [dict(r) for r in conn.execute("SELECT * FROM tm_history ORDER BY id")]


def test_init_db_creates_schema_and_seeds_starting_tms(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    names = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert TABLES <= names
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 1
    rows = seed_rows(conn)
    assert [(r["lift"], r["tm"], r["effective_from_seq"], r["source"], r["proposal_id"]) for r in rows] == [
        ("squat", 240.0, 0, "initial", None), ("bench", 180.0, 0, "initial", None),
        ("deadlift", 315.0, 0, "initial", None), ("press", 105.0, 0, "initial", None)]
    assert {r["set_at"] for r in rows} == {"2026-11-26T18:00:00Z"}


def test_init_db_is_idempotent(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    before = seed_rows(conn)
    dbmod.init_db(conn, program, now=FIXED_NOW.replace(year=2027))
    assert seed_rows(conn) == before


def test_init_db_does_not_reseed_after_history_changes(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    conn.execute("INSERT INTO tm_history (lift, tm, effective_from_seq, set_at, source) "
                 "VALUES ('squat', 220, 2, 'x', 'accepted')")
    dbmod.init_db(conn, program, now=FIXED_NOW)
    assert conn.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == 5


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
    with pytest.raises(KeyError):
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


def test_foreign_keys_enforced_and_cascade(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO set_logs (session_id, slot, exercise, kind, n, ord, reps) "
                     "VALUES (99, 's', 'e', 'work', 1, 0, 5)")
    conn.execute("INSERT INTO sessions (client_uuid, seq, session_key, macro_cycle, block_key, wave, performed_at, received_at) "
                 "VALUES ('u', 0, 'A', 0, 'leader_1', 0, 't', 't')")
    conn.execute("INSERT INTO set_logs (session_id, slot, exercise, kind, n, ord, reps) VALUES (1, 's', 'e', 'work', 1, 0, 5)")
    conn.execute("DELETE FROM sessions")
    assert conn.execute("SELECT COUNT(*) FROM set_logs").fetchone()[0] == 0


def test_schema_constraints_reject_bad_rows(conn, program):
    dbmod.init_db(conn, program, now=FIXED_NOW)
    ins = ("INSERT INTO sessions (client_uuid, seq, session_key, macro_cycle, block_key, wave, performed_at, received_at) "
           "VALUES (?, ?, 'A', 0, 'leader_1', 0, 't', 't')")
    conn.execute(ins, ("a", 0))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(ins, ("b", 0))          # seq unique
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(ins, ("a", 1))          # client_uuid unique
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(ins, ("c", -1))         # seq >= 0
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO tm_history (lift, tm, effective_from_seq, set_at, source) VALUES ('squat', 0, 0, 't', 'initial')")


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
