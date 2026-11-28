"""Chaos test helper: rebuild the projection from the log on a COPY of the temp DB and compare it with the cached tables.
Usage: python -I chaos_check.py <api dir> <db file>   ->  one JSON line on stdout."""
import json
import os
import sqlite3
import sys
import tempfile

api_dir, db = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
sys.path.insert(0, api_dir)
os.chdir(api_dir)
from app.db import connect                                   # noqa: E402
from app.events.store import rebuild_projection, snapshot_tables   # noqa: E402
from app.program.config import load_program                  # noqa: E402

tmp = tempfile.mkdtemp()
dst = os.path.join(tmp, "copy.db")
src = sqlite3.connect(db)
out = sqlite3.connect(dst)
src.backup(out)
out.close()
src.close()
conn = connect(dst)
before = snapshot_tables(conn)
ignored = [dict(r) for r in conn.execute("SELECT event_id, reason FROM ignored_events")]
events = conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
rebuild_projection(conn, load_program())
after = snapshot_tables(conn)
diff = {t: {"cached": [list(r) for r in before[t] if r not in after[t]][:3], "rebuilt": [list(r) for r in after[t] if r not in before[t]][:3]}
        for t in before if before[t] != after[t]}
print(json.dumps({"events": events, "ignored": ignored, "diff": diff}, default=str))
