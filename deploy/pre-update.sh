#!/bin/bash
# Rollback snapshot of the ezgym SQLite DB before any deploy or image update (ADR 0002: the DB is an event log).
# VACUUM INTO a consistent copy, then prove it: integrity_check ok and every table's row count matches live.
# Non-zero exit aborts the deploy.
#   Snapshots: ${DB_PRE_UPDATE_DIR:-~/backups/pre-update}/<project>/<UTC stamp>/ezgym.db (newest 5 kept)
#   Restore:   docker compose -p <project> stop api; copy ezgym.db over $DATA_DIR/ezgym.db; docker compose -p <project> start api
# Usage: deploy/pre-update.sh [.env file]   (default .env; the project name is ezgym, or ezgym-test for .env.test)
set -euo pipefail
cd "$(dirname "$0")/.."
ENVF="${1:-.env}"
DATA_DIR=$(sed -n 's/^DATA_DIR=//p' "$ENVF" | tr -d '"')
PROJ=$([ "$ENVF" = ".env" ] && echo ezgym || echo ezgym-test)
LIVE="$DATA_DIR/ezgym.db"
ROOT="${DB_PRE_UPDATE_DIR:-$HOME/backups/pre-update}/$PROJ"
OUT="$ROOT/$(date -u +%Y%m%dT%H%M%SZ)"
[ -f "$LIVE" ] || { echo "no database yet at $LIVE: nothing to snapshot"; exit 0; }
mkdir -p "$OUT"; chmod 700 "$ROOT" "$OUT"
python3 - "$LIVE" "$OUT/ezgym.db" <<'PY' || { rm -rf "$OUT"; echo "pre-update snapshot FAILED" >&2; exit 1; }
import sqlite3, sys
live, out = sys.argv[1], sys.argv[2]
src = sqlite3.connect(f"file:{live}?mode=ro", uri=True, timeout=30)
src.execute("VACUUM INTO ?", (out,))
def counts(con):
    tabs = [r[0] for r in con.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'")]
    return {t: con.execute(f'select count(*) from "{t}"').fetchone()[0] for t in tabs}
cp = sqlite3.connect(out)
ok = cp.execute("pragma integrity_check").fetchone()[0]
if ok != "ok": sys.exit(f"integrity_check: {ok}")
a, b = counts(src), counts(cp)
if a.keys() != b.keys(): sys.exit("table lists differ")
short = {t: (a[t], b[t]) for t in a if b[t] < a[t]}
if short: sys.exit(f"snapshot is missing rows: {short}")
print(f"ezgym snapshot ok: {len(b)} tables, {b.get('events', '?')} events -> {out}")
PY
chmod 600 "$OUT/ezgym.db"
ls -1d "$ROOT"/*/ | sort | head -n -5 | xargs -r rm -rf
