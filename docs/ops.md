# ezgym operations

## Vault export and cycle summaries (`deploy/vault_export.py`)

Spec: "App decisions" in [spec-v2.md](spec-v2.md). One stdlib-only script, run nightly from cron on EZServer. It reads
the ezgym SQLite DB **read-only** and writes into the vault folder `03 - Areas/Health/Lifting/ezgym/` of the ESD vault:

| file | written | content |
|---|---|---|
| `ezgym-export.json` | every run, atomically (temp file + rename) | the same as `GET /api/v2/export`: all events plus the projected tables |
| `ezgym-sets.csv` | every run, atomically | the same as `GET /api/v2/export.csv`: one row per logged or skipped set |
| `Cycle <n> <block> summary.md` | once per completed block, never overwritten | TM changes and why, top sets / AMRAP vs targets, skipped work, accessory bumps, next block |

A "cycle" is one program block (Leader 1, Leader 2, 7th-week deload, Anchor, 7th-week TM test). `<n>` counts blocks from 1
across the whole history, so file names never repeat (`Cycle 4 Anchor summary.md`). The note is a vault `snapshot`
(`owner: agent`, `agent_written: true`), links `[[WS - Lifting Comeback]]` and the previous cycle note. TM numbers and
their reasons are read from the server's proposal rows; the script derives nothing itself.

Timing: a block's note is written once every session of the block is ended. If a TM proposal raised in the block is still
undecided it waits (the cycle-end proposal is decided on the Workout complete screen) until the next block's first session
starts or `--grace-days` (default 3) pass, so the note records the decision. Dates in the note use the system time zone
(`--tz` overrides).

### Run it by hand

```
deploy/vault_export.py --db "$DATA_DIR/ezgym.db" \
  --out "/mnt/storage/Obsidian/ESD/03 - Areas/Health/Lifting/ezgym"
```

Exit 0 = ok (prints a one-line summary), 1 = failure with `vault_export: FAILED: ...` on stderr, 2 = usage. Failures it
reports: DB missing or wrong schema version, program file unreadable, the vault's parent folder missing (it never creates
a folder when the mount is down), write errors. The DB must be readable by the user that runs it; for a WAL database
SQLite also needs to open the `-shm` file next to it (same requirement as `deploy/pre-update.sh`).

### Cron line for Edward to add (not added by an agent)

```
50 23 * * * edward /home/edward/scripts/ezgym_vault_export.sh
```

Suggested `~/scripts/ezgym_vault_export.sh` (with Kuma job heartbeat, see below):

```bash
#!/bin/bash
. "$HOME/scripts/kuma_lib.sh"
OUT="/mnt/storage/Obsidian/ESD/03 - Areas/Health/Lifting/ezgym"
LOG="$HOME/logs/ezgym_vault_export.log"
msg=$(timeout 120 /home/edward/repos/ezgym-v2/deploy/vault_export.py --db "<DATA_DIR>/ezgym.db" --out "$OUT" 2>&1)
rc=$?
echo "$(date -Is) rc=$rc $msg" >> "$LOG"
kuma_heartbeat "ezgym vault export" "$rc" "$msg"
exit "$rc"
```

`timeout` matters: `/mnt/storage` is mounted hard, so an unavailable vault would otherwise hang the job.

### Kuma job heartbeat option

Add the line `job|ezgym vault export|job||` to `~/.config/kuma_targets.conf`, create a push monitor of that exact name in
Uptime Kuma (heartbeat interval 26 h so one missed night alerts), and add `ezgym vault export|<token>` to the mode-600
`~/.config/kuma_tokens.conf` (`kuma help` has the flow). The wrapper above pushes up on exit 0 and down otherwise.
Do not print the token file.
