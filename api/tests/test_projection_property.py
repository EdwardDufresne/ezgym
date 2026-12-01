"""ADR 0002 invariants: the cache tables are a deterministic projection of the log.

A seeded random "client" drives the real ingest path (start sessions, log, correct, skip, swap, add accessories and aux
sets, end early, delete, restore, accept/hold proposals, change settings). Then:
 * rebuild_projection() on the same database reproduces every table exactly;
 * the pure project() function agrees with the tables;
 * the same events sent again (duplicates) change nothing;
 * the same events sent shuffled, in random batches, with retries, land in the same tables on a fresh database;
 * deleting and then restoring a session restores everything.
"""
import json
import random
import sqlite3
import uuid

import pytest

from app import db as dbmod
from app.events.projection import Ev, project
from app.events.store import MAX_BATCH, ingest, load_events, rebuild_projection, snapshot_tables
from app.program.config import load_program
from tests.conftest import FIXED_NOW

PROGRAM = load_program()
SEEDS = list(range(8))
STEPS = 30


class Driver:
    """Random but VALID client behaviour against a live database."""

    def __init__(self, seed: int, path):
        self.rng = random.Random(seed)
        self.conn = dbmod.connect(path)
        dbmod.init_db(self.conn, PROGRAM, now=FIXED_NOW)
        self.t = 0
        self.log: list[dict] = []          # every accepted event, as the client sent it
        self.sessions: list[str] = []

    def at(self) -> str:
        self.t += self.rng.randint(1, 5000)
        base = 1_795_000_000_000 + self.t                       # a strictly increasing device clock (ms)
        from datetime import datetime, timezone
        return datetime.fromtimestamp(base / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{base % 1000:03d}Z"

    def uid(self) -> str:
        return str(uuid.UUID(int=self.rng.getrandbits(128), version=4))

    def send(self, type_, payload, sid=None):
        ev = {"id": self.uid(), "type": type_, "at": self.at(), "payload": payload}
        if sid:
            ev["session_id"] = sid
        res = ingest(self.conn, PROGRAM, [ev], now=FIXED_NOW).results[0]
        assert res["status"] == "accepted", (ev, res)
        self.log.append(ev)
        return ev

    # ---- reading the server like a client does
    def q(self, sql, *a):
        return self.conn.execute(sql, a).fetchall()

    def run(self, steps: int):
        for _ in range(steps):
            action = self.rng.choices(
                ["session", "correct", "skip", "aux", "swap", "added", "decide", "settings", "delete", "restore", "suggest"],
                weights=[6, 4, 2, 2, 1, 1, 4, 2, 2, 2, 1])[0]
            getattr(self, "do_" + action)()

    # ---- actions
    def do_session(self):
        from app.services.payload import build_next_session
        nxt = build_next_session(self.conn, PROGRAM, now=FIXED_NOW)
        if nxt["in_progress"]:
            sid = nxt["session_id"]
        else:
            sid = self.uid()
            self.send("session_started", {"seq": nxt["seq"], "session_key": nxt["session_key"]}, sid)
            self.sessions.append(sid)
        slots = [(s["slot"], s["weight"], s["reps"], s["calibration"]) for l in nxt["lifts"] for s in l["sets"]]
        slots += [(slot, None, a["reps"], False) for a in nxt["accessories"] for slot in a["slots"]]
        done = {r["slot"] for r in self.q("SELECT slot FROM set_logs WHERE session_id = ?", sid)}
        early = self.rng.random() < 0.15
        for slot, w, reps, cal in slots:
            if slot in done:
                continue
            roll = self.rng.random()
            if early and roll < 0.3:
                self.send("set_skipped", {"slot": slot, "reason": "out of time"}, sid)
                continue
            r = max(0, reps + self.rng.choice([0, 0, 0, 1, -1, 3] if not cal else [2, 4, 5, 8, -3]))
            p = {"slot": slot, "reps": r, "prescribed_weight": w}
            if w is not None and self.rng.random() < 0.9:
                p["weight"] = w
            self.send("set_logged", {k: v for k, v in p.items() if v is not None}, sid)
        if self.rng.random() < 0.85:
            self.send("session_ended", {"ended_early": early, "minimum": self.rng.random() < 0.15,
                                        **({"note": "felt ok"} if self.rng.random() < 0.3 else {})}, sid)

    def _any_session(self, live=None):
        rows = self.q("SELECT id FROM sessions" + ("" if live is None else f" WHERE deleted = {0 if live else 1}"))
        return self.rng.choice(rows)["id"] if rows else None

    def do_correct(self):
        sid = self._any_session(live=True)
        row = self.rng.choice(self.q("SELECT * FROM set_logs WHERE session_id = ?", sid) or [None]) if sid else None
        if row is not None:
            self.send("set_corrected", {"slot": row["slot"], "reps": self.rng.randint(0, 15)}, sid)

    def do_skip(self):
        sid = self._any_session(live=True)
        row = self.rng.choice(self.q("SELECT slot FROM set_logs WHERE session_id = ?", sid) or [None]) if sid else None
        if row is not None:
            self.send(self.rng.choice(["set_skipped", "set_unskipped", "set_cleared"]), {"slot": row["slot"]}, sid)

    def do_aux(self):
        sid = self._any_session()
        if sid is None:
            return
        aux = self.uid()
        self.send("aux_set_added", {"aux_id": aux, "exercise": "Dips", "reps": self.rng.randint(1, 20)}, sid)
        if self.rng.random() < 0.5:
            self.send("aux_set_corrected", self.rng.choice([{"reps": self.rng.randint(0, 20)}, {"weight": None}, {"reps": 3, "weight": 25.0}]) | {"aux_id": aux}, sid)
        if self.rng.random() < 0.4:
            self.send("aux_set_deleted", {"aux_id": aux}, sid)

    def do_swap(self):
        sid = self._any_session()
        if sid is None:
            return
        key = self.q("SELECT session_key FROM sessions WHERE id = ?", sid)[0]["session_key"]
        acc = self.rng.choice(PROGRAM.sessions[key].accessories)
        self.send("accessory_swapped", {"accessory": acc.key, "to": self.rng.choice([acc.name, *acc.alternatives])}, sid)

    def do_added(self):
        sid = self._any_session()
        if sid is None:
            return
        key = "extra" + str(self.rng.randint(0, 3))
        if key in {r["key"] for r in self.q("SELECT key FROM session_accessories WHERE session_id = ?", sid)}:
            return
        self.send("accessory_added", {"key": key, "name": "Extra", "sets": 2, "reps": 10}, sid)
        self.send("set_logged", {"slot": f"added:{key}:1", "reps": 10}, sid)

    def do_decide(self):
        props = [dict(r) for r in self.q("SELECT * FROM tm_proposals WHERE status = 'pending'")]
        if not props:
            return
        p = self.rng.choice(props)
        if self.rng.random() < 0.6:
            tm = p["proposed_tm"] if self.rng.random() < 0.8 else p["proposed_tm"] + 5 * self.rng.randint(-1, 3)
            self.send("tm_proposal_decided", {"proposal": p["id"], "decision": "accept", "tm": tm,
                                              "proposed_tm": p["proposed_tm"], "confirm": True})
        else:
            self.send("tm_proposal_decided", {"proposal": p["id"], "decision": "hold"})

    def do_settings(self):
        ch = self.rng.choice([
            {"rest_targets": {"work": self.rng.randint(60, 300)}}, {"rest_buzz": self.rng.random() < 0.5},
            {"increments": {"squat": self.rng.choice([5.0, 10.0, 15.0])}},
            {"plate_inventory": [{"plate": 45, "count": self.rng.choice([2, 4, 6])}, {"plate": 25, "count": 4},
                                 {"plate": 10, "count": 4}, {"plate": 5, "count": 4}, {"plate": 2.5, "count": 4}]},
            {"default_accessories": {"chin_up": self.rng.choice(["Chin-up", "One-arm pulley pulldown", None])}}])
        self.send("settings_changed", {"changes": ch})

    def do_delete(self):
        sid = self._any_session(live=True)
        if sid:
            self.send("session_deleted", {}, sid)

    def do_restore(self):
        sid = self._any_session(live=False)
        if sid is None:
            return
        seq = self.q("SELECT seq FROM sessions WHERE id = ?", sid)[0]["seq"]
        if self.q("SELECT 1 FROM sessions WHERE seq = ? AND deleted = 0", seq):
            return                                                   # its seq was reused: the server would refuse
        self.send("session_restored", {}, sid)

    def do_suggest(self):
        self.send("suggestion_decided", {"suggestion": f"rest:{self.rng.randint(0, 5)}", "kind": "rest",
                                         "decision": self.rng.choice(["accept", "keep"]),
                                         "apply": {"rest_targets": {"accessory": self.rng.randint(30, 120)}}})


def fresh_db(tmp_path, name):
    conn = dbmod.connect(tmp_path / name)
    dbmod.init_db(conn, PROGRAM, now=FIXED_NOW)
    return conn


_DRIVERS: dict[int, Driver] = {}


@pytest.fixture(params=SEEDS)
def driven(request, tmp_path_factory):
    """One driven database per seed, built once and shared by the tests below (they never change what it means)."""
    if request.param not in _DRIVERS:
        d = Driver(request.param, tmp_path_factory.mktemp(f"drv{request.param}") / "ref.db")
        d.run(STEPS)
        _DRIVERS[request.param] = d
    return _DRIVERS[request.param]


def test_the_driver_exercises_the_interesting_paths(tmp_path):
    kinds = set()
    for seed in SEEDS:
        if seed not in _DRIVERS:
            _DRIVERS[seed] = Driver(seed, tmp_path / f"s{seed}.db")
            _DRIVERS[seed].run(STEPS)
        kinds |= {e["type"] for e in _DRIVERS[seed].log}
    assert kinds == {"session_started", "set_logged", "set_corrected", "set_skipped", "set_unskipped", "set_cleared", "aux_set_added",
                     "aux_set_corrected", "aux_set_deleted", "accessory_swapped", "accessory_added", "session_ended", "session_deleted",
                     "session_restored", "tm_proposal_decided", "suggestion_decided", "settings_changed"}


def test_rebuild_from_the_log_reproduces_the_cached_tables_exactly(driven):
    before = snapshot_tables(driven.conn)
    assert any(before[t] for t in ("sessions", "set_logs"))
    rebuild_projection(driven.conn, PROGRAM)
    assert snapshot_tables(driven.conn) == before


def test_pure_projection_agrees_with_the_tables(driven):
    proj = project(load_events(driven.conn), PROGRAM)
    cols = {t: [r[1] for r in driven.conn.execute(f"PRAGMA table_info({t})")] for t in proj.rows}
    for table, rows in proj.rows.items():
        want = sorted(tuple(r[c] for c in cols[table]) for r in rows)
        got = sorted(tuple(r) for r in driven.conn.execute(f"SELECT * FROM {table}"))
        assert got == want, table


def test_replaying_every_event_again_is_a_no_op(driven):
    before, n = snapshot_tables(driven.conn), driven.conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    for i in range(0, len(driven.log), 37):
        res = ingest(driven.conn, PROGRAM, driven.log[i:i + 37], now=FIXED_NOW).results
        assert {r["status"] for r in res} == {"duplicate"}
    assert snapshot_tables(driven.conn) == before
    assert driven.conn.execute("SELECT COUNT(*) FROM events").fetchone()[0] == n


@pytest.mark.parametrize("shuffle_seed", [1, 2])
def test_out_of_order_batches_with_duplicates_converge_to_the_same_state(driven, tmp_path, shuffle_seed):
    want = snapshot_tables(driven.conn)
    rng = random.Random(shuffle_seed)
    conn = fresh_db(tmp_path, f"shuf{shuffle_seed}.db")
    queue = list(driven.log)
    rng.shuffle(queue)
    queue += rng.sample(driven.log, k=min(20, len(driven.log)))        # duplicates mixed in
    for _ in range(4 * len(queue) + 10):                               # a client retries what is not accepted yet
        if not queue:
            break
        batch = [queue.pop(0) for _ in range(min(rng.randint(1, 30), len(queue)))]
        res = ingest(conn, PROGRAM, batch, now=FIXED_NOW).results
        for ev, r in zip(batch, res):
            assert r["status"] != "rejected", (ev, r)
            if r["status"] == "retry":
                queue.append(ev)
    assert not queue
    assert snapshot_tables(conn) == want
    assert conn.execute("SELECT COUNT(*) FROM events").fetchone()[0] == len(driven.log)
    conn.close()


def test_events_table_never_changes_for_an_event_once_written(driven):
    rows = [tuple(r) for r in driven.conn.execute("SELECT * FROM events ORDER BY ord")]
    driven.conn.execute("PRAGMA foreign_keys = ON")
    for sql in ("UPDATE events SET payload_json = '{}'", "DELETE FROM events"):
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            driven.conn.execute(sql)
    assert [tuple(r) for r in driven.conn.execute("SELECT * FROM events ORDER BY ord")] == rows


# ------------------------------------------------------------------------------------ delete then restore

@pytest.mark.parametrize("seed", range(6))
def test_deleting_then_restoring_a_session_restores_everything(tmp_path, seed):
    d = Driver(seed, tmp_path / "dr.db")
    d.run(20)
    live = d.q("SELECT id FROM sessions WHERE deleted = 0")
    if not live:
        pytest.skip("no live session in this seed")
    before = snapshot_tables(d.conn)
    for row in live:
        sid = row["id"]
        d.send("session_deleted", {}, sid)
        d.send("session_restored", {}, sid)
        assert snapshot_tables(d.conn) == before, f"restoring {sid} did not restore the state"
    d.conn.close()


def test_delete_changes_the_state_and_restore_reverts_it(tmp_path):
    d = Driver(3, tmp_path / "x.db")
    d.run(25)
    ended = d.q("SELECT id FROM sessions WHERE deleted = 0 AND ended = 1 ORDER BY seq DESC")
    assert ended
    before = snapshot_tables(d.conn)
    sid = ended[0]["id"]
    d.send("session_deleted", {}, sid)
    mid = snapshot_tables(d.conn)
    assert mid["sessions"] != before["sessions"]
    d.send("session_restored", {}, sid)
    assert snapshot_tables(d.conn) == before
    d.conn.close()
