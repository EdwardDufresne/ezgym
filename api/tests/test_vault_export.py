"""deploy/vault_export.py: nightly vault export + cycle summary notes, run as a real subprocess against a DB built
through the API (so the fixture is what production writes)."""
import csv
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from tests.api_helpers import PREFIX, event
from tests.event_helpers import accessory_events, decide_event, do_session, pending, send, set_events, start

SCRIPT = Path(__file__).resolve().parents[2] / "deploy" / "vault_export.py"
NOW = "2026-12-20T07:00:00Z"
NOTE = "Cycle 1 Leader 1 summary.md"


def run(db, out, *extra, now=NOW, tz="America/Los_Angeles"):
    return subprocess.run([sys.executable, str(SCRIPT), "--db", str(db), "--out", str(out), "--tz", tz,
                           "--now", now, *extra], capture_output=True, text=True)


def finish_block(client, n=6, decide=True):
    """Run n sessions (Leader 1 = 6); calibration sets get extra reps; decide every proposal as proposed."""
    for i in range(n):
        do_session(client, calibration_extra=1 if i < 2 else 0)
        if decide:
            for p in pending(client):
                send(client, decide_event(p))


@pytest.fixture
def full(client, db_path, tmp_path):
    finish_block(client)
    return db_path, tmp_path / "vault"


def test_exports_match_api(client, full):
    db, out = full
    r = run(db, out)
    assert r.returncode == 0, r.stderr
    api = client.get(PREFIX + "/export").json()
    mine = json.loads((out / "ezgym-export.json").read_text())
    api.pop("exported_at")
    assert mine.pop("exported_at") == NOW
    assert mine == api
    assert (out / "ezgym-sets.csv").read_text() == client.get(PREFIX + "/export.csv").text
    rows = list(csv.DictReader((out / "ezgym-sets.csv").open()))
    assert rows and {"session_id", "weight", "reps"} <= set(rows[0])


def test_cycle_note_content(full):
    db, out = full
    assert run(db, out).returncode == 0
    assert sorted(p.name for p in out.glob("Cycle*")) == [NOTE]
    t = (out / NOTE).read_text()
    assert t.startswith("---\ntype: snapshot\nowner: agent\n")
    assert "updated: 2026-12-19" in t
    assert "cycle: 1" in t and "block: leader_1" in t and "sessions: 6" in t
    for h in ("## TM changes and why", "## Top sets vs targets", "## Skipped work", "## Accessory bumps", "## Next block"):
        assert h in t
    assert "[[WS - Lifting Comeback]]" in t
    assert "Calibration top set" in t and "End of block" in t
    assert "Leader 2" in t.split("## Next block")[1]
    assert "Nothing skipped" in t
    assert "| Squat |" in t


def test_idempotent_and_never_overwritten(full):
    db, out = full
    run(db, out)
    note = out / NOTE
    note.write_text(note.read_text() + "\nEDITED BY EDWARD\n")
    before = note.read_text()
    r = run(db, out, now="2026-12-21T07:00:00Z")
    assert r.returncode == 0 and "written 0" in r.stdout and "already there 1" in r.stdout
    assert note.read_text() == before
    assert not [p for p in out.iterdir() if p.name.endswith(".tmp")]


def test_incomplete_block_has_no_note(client, db_path, tmp_path):
    finish_block(client, n=5)
    out = tmp_path / "v"
    assert run(db_path, out).returncode == 0
    assert not list(out.glob("Cycle*")) and (out / "ezgym-export.json").exists()


def test_defers_while_proposal_undecided_then_writes(client, db_path, tmp_path):
    finish_block(client, n=6, decide=False)
    out = tmp_path / "v"
    r = run(db_path, out, now="2026-11-26T20:00:00Z")
    assert r.returncode == 0 and "deferred 1" in r.stdout and not list(out.glob("Cycle*"))
    r = run(db_path, out, now="2026-11-29T21:00:00Z")      # 3 days later: grace over
    assert "written 1" in r.stdout
    out = tmp_path / "v0"
    r = run(db_path, out, "--grace-days", "0")
    assert "written 1" in r.stdout
    assert "NOT DECIDED YET" in (out / NOTE).read_text()


def test_skipped_work_and_held_tm(client, db_path, tmp_path):
    finish_block(client, n=5)
    sid, nxt = start(client)
    slot = nxt["lifts"][0]["sets"][-1]["slot"]
    evs = set_events(sid, nxt, skip={slot}) + accessory_events(sid, nxt)
    evs.append(event("set_skipped", {"slot": slot, "reason": "shoulder"}, session_id=sid))
    evs.append(event("session_ended", {"ended_early": True}, session_id=sid))
    send(client, *evs)
    for p in pending(client):
        send(client, decide_event(p, "hold"))
    out = tmp_path / "v"
    assert run(db_path, out).returncode == 0
    t = (out / NOTE).read_text()
    assert "ended early" in t and "shoulder" in t
    assert "held (proposed" in t and "stays" in t


def test_dates_use_local_zone(full, tmp_path):
    db, out = full
    run(db, out)
    assert "2026-11-26" in (out / NOTE).read_text()           # 18:0x UTC = 10:0x Pacific
    out2 = tmp_path / "v2"
    assert run(db, out2, tz="Pacific/Auckland").returncode == 0
    assert "2026-11-27" in (out2 / NOTE).read_text()


def test_db_unchanged(full):
    db, out = full
    before = hashlib.sha256(Path(db).read_bytes()).hexdigest()
    run(db, out)
    assert hashlib.sha256(Path(db).read_bytes()).hexdigest() == before


@pytest.mark.parametrize("args,msg", [
    (["--db", "/nonexistent/x.db"], "database not found"),
    (["--tz", "Mars/Base"], "unknown time zone"),
    (["--program", "/nonexistent.toml"], "cannot read program file"),
])
def test_failures_exit_nonzero(full, args, msg):
    db, out = full
    cmd = [sys.executable, str(SCRIPT), "--db", str(db), "--out", str(out), *args]
    if "--db" in args:
        cmd = [sys.executable, str(SCRIPT), "--out", str(out), *args]
    r = subprocess.run(cmd, capture_output=True, text=True)
    assert r.returncode == 1 and msg in r.stderr and "FAILED" in r.stderr


def test_missing_vault_mount_is_not_created(full, tmp_path):
    db, _ = full
    r = run(db, tmp_path / "no_mount" / "ezgym")
    assert r.returncode == 1 and "is the vault mounted" in r.stderr
    assert not (tmp_path / "no_mount").exists()


def test_wrong_schema_and_usage(tmp_path):
    bad = tmp_path / "old.db"
    c = sqlite3.connect(bad)
    c.execute("pragma user_version = 1")
    c.execute("create table t(x)")
    c.commit()
    c.close()
    r = run(bad, tmp_path / "o")
    assert r.returncode == 1 and "schema version 1" in r.stderr
    env = {k: v for k, v in os.environ.items() if k != "EZGYM_DB"}
    r = subprocess.run([sys.executable, str(SCRIPT), "--out", str(tmp_path / "o")], capture_output=True, text=True, env=env)
    assert r.returncode == 2


def test_empty_database(client, db_path, tmp_path):
    out = tmp_path / "v"
    assert run(db_path, out).returncode == 0
    assert json.loads((out / "ezgym-export.json").read_text())["events"] == []
    assert (out / "ezgym-sets.csv").read_text().startswith("session_id,")


def test_second_block_numbering_and_link(client, db_path, tmp_path):
    finish_block(client, n=12)
    out = tmp_path / "v"
    assert run(db_path, out).returncode == 0
    assert sorted(p.name for p in out.glob("Cycle*")) == ["Cycle 1 Leader 1 summary.md", "Cycle 2 Leader 2 summary.md"]
    assert "[[Cycle 1 Leader 1 summary]]" in (out / "Cycle 2 Leader 2 summary.md").read_text()


def test_accessory_bump_reported(client, db_path, tmp_path):
    for i in range(6):
        sid, nxt = start(client)
        acc = [event("set_logged", {"slot": slot, "reps": 12, "weight": 20.0 + (5 if i >= 2 else 0)}, session_id=sid)
               for a in nxt["accessories"][:1] for slot in a["slots"]]
        send(client, *(set_events(sid, nxt, calibration_extra=1 if i < 2 else 0) + acc
                       + [event("session_ended", {}, session_id=sid)]))
        for p in pending(client):
            send(client, decide_event(p))
    out = tmp_path / "v"
    assert run(db_path, out).returncode == 0
    t = (out / NOTE).read_text().split("## Accessory bumps")[1].split("## Next")[0]
    assert "20 -> 25 lb (bump" in t


def test_tms_going_in_are_those_in_force_at_next_block_start(client, db_path, tmp_path):
    """Each note's "TMs going in" must match the next block's first session, not the latest TMs at export time."""
    finish_block(client, n=12)
    out = tmp_path / "v"
    assert run(db_path, out).returncode == 0
    conn = sqlite3.connect(db_path)
    tms = json.loads(conn.execute("SELECT tms_json FROM sessions ORDER BY seq LIMIT 1 OFFSET 6").fetchone()[0])
    latest = {r[0]: r[1] for r in conn.execute("SELECT lift, tm FROM tm_history ORDER BY idx")}
    assert tms != latest  # fixture precondition: later TM changes exist, so the bug would show
    line = next(x for x in (out / NOTE).read_text().splitlines() if x.startswith("- TMs going in: "))
    for lift, tm in tms.items():
        assert f"{g(tm)}" in line
    for lift, tm in latest.items():
        if tm != tms[lift]:
            assert g(tm) not in line.split(": ", 1)[1].replace(g(tms[lift]), "")


def g(v):
    return f"{v:g}"
