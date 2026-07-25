# Design notes

Decisions in the codebase that are not obvious from reading a single file, and
the reasoning behind them.

## Program tables are code, not rows

`api/prescription.py` holds the T1, T2a, T2b and T3 week tables as module-level
dicts, alongside the exercise roster and the rounding precision per movement
type. Nothing in that module touches the database. `build_prescription(week,
day, block)` takes a block dict and returns the full day's prescription as a
pure function.

The tables are the program, and the program does not change per user. Putting
them in SQLite would mean a migration every time a percentage was corrected,
and it would make the periodization untestable without a database. As pure
functions they are covered directly: `api/tests/test_prescription.py` asserts
every field of every table for all twelve weeks and all four days.

This mattered in practice. The week 6 and week 7 rest-week placement and
several T2a percentages were wrong in the original spec and were corrected in
code; the fix was a dict edit plus test updates, with no data migration.

## Weight rounding uses Python's default banker's rounding

`calculate_t2a_weight(tm, pct, precision)` is `round(tm * pct / precision) *
precision`. Python's built-in `round()` is round-half-to-even, so 192.5 at 5 lb
precision goes to 190 and 147.5 goes to 150. That asymmetry is deliberate and
locked: it is one function, called from one place, so every displayed T2a
weight rounds the same way, and the alternative (`Decimal`, or a hand-rolled
half-up) buys nothing for weights that are already quantized to the plates on
the rack.

Barbell movements round to 5 lb of total bar weight, dumbbell movements to
2.5 lb per hand (`T2A_ROUNDING`).

## The server is the source of truth; localStorage is a buffer, not a store

Three layers of state, in `frontend/app.js`:

| Layer | Holds | Lifetime |
|---|---|---|
| SQLite, via the API | every workout, set and rep-max record | permanent |
| `localStorage` | the in-progress workout draft and a pending-write queue | until flushed, or 24h |
| in-memory JS | current render state | page lifetime |

Reads always go to the server. Writes go through `apiWrite()`, which attempts
the request and, on network failure, appends the request to a `pendingWrites`
queue in `localStorage`. A connectivity poller calls `flushPendingWrites()` on
reconnect and replays the queue in order. A write that fails for a
non-transport reason is moved to a separate `failedWrite` key and surfaced to
the user rather than retried forever.

The active workout is also mirrored to `localStorage` under a 24-hour TTL so a
phone that locks, backgrounds the tab, or reloads mid-session comes back to the
same half-filled sets.

What is deliberately absent is a second copy of the training history on the
client. There is no sync algorithm and no conflict resolution, because there is
exactly one writer. The queue is a retry buffer for a request that has already
been composed, not a replica. The service worker enforces the same rule: it is
cache-first for the app shell and static assets, and it returns early without
touching any request whose path starts with `/api/` (`frontend/sw.js`).

## PR detection happens on write, and is reversible

`update_rep_maxes()` in `api/workouts.py` runs inside the same transaction as
the workout insert. For each T1 set whose rep count falls in the tracked set
`{1, 2, 3, 4, 5, 6, 8, 10}`, it compares the weight against the current
`is_alltime` holder for that lift and rep count, inserts a `rep_maxes` row, and
clears the flag on the previous holder if it was beaten. `save_workout()`
returns the new records split into `new_alltime_prs` and `new_block_prs`, so
the client can show the right celebration without a second round trip.

Because history is editable, the denormalized `is_alltime` flag has to be able
to move backwards. Deleting a set or a workout calls `_recalculate_rep_maxes()`,
which rebuilds the block record for that lift and rep count from the surviving
sets, and `_refresh_alltime()`, which re-derives the all-time flag across every
remaining block. Editing your log cannot leave a PR standing that no longer has
a set behind it.

## No build step

`frontend/` is `index.html`, `app.js`, `sw.js`, a manifest and three icons.
`docker-compose.yml` bind-mounts the directory into `nginx:alpine` read-only
and serves it as-is. There is no npm, no bundler, no transpiler and no
lockfile.

For a single-user app served over LAN and a reverse proxy, a build step would
add a toolchain to maintain and a class of deploy failure, in exchange for
nothing this app needs. Deploying is `git pull` plus a container restart, and
the file the browser runs is the file in the repository.

The cost is real and shows up in `frontend/app.js`, which is one ~4,000-line
file. It is divided into commented `MODULE:` sections — State, API, WriteQueue,
ConnectivityPoller, Navigation, then one section per view — but it is a single
translation unit with no import graph.

## Optional exercise slots are the empty string

T1 and T2a are required tiers. T2b, T3A, T3B and T3C are optional, and the way
you turn one off is to store `""` in the block's exercise column.
`build_prescription()` checks `block.get(col)` and emits `{"skip": True}` for
that section, which the frontend renders as nothing.

The alternative, a nullable column plus a boolean enabled flag, encodes the
same state twice and adds a way for the two to disagree. T3C differs: it
defaults to `NULL` rather than `""` because it is added during a workout rather
than configured at block start, and NULL distinguishes "never configured" from
"deliberately cleared".

## Schema migrations are additive `ALTER TABLE` attempts

`api/db.py` runs `init_db()` once at startup. It executes `schema.sql`, which
is entirely `CREATE TABLE IF NOT EXISTS`, then walks a list of added columns
issuing `ALTER TABLE ... ADD COLUMN` and swallowing the `OperationalError` when
the column already exists. `NOT NULL` is omitted from the `ALTER` form because
SQLite rejects it on `ADD COLUMN`; `schema.sql` keeps `NOT NULL` for the
fresh-database path.

This is a migration framework for one database on one server with one user.
It is idempotent and it never drops or rewrites a column, so a rollback to an
older image keeps working against the newer file. It would not survive a second
deployment target, and it cannot express a destructive change.

`PRAGMA journal_mode=WAL` is set once in `init_db()` because it is a property
of the database file. `PRAGMA foreign_keys` and `PRAGMA synchronous` are set in
`get_connection()` because they are per-connection and do not persist.

## Prototyping before implementing

Several of the interaction changes — the merged T1 "work up to RM" section, the
add-set row, the block restart screen, the auto-advance week dialog, clearing
an exercise slot — were built first as standalone HTML prototypes with fake
data, tried on a phone, and only then implemented against the real app. A
couple were changed materially after that, and one program-table audit script
found the week 6 error described above.

Those prototypes are not in the working tree. They were throwaway static mocks
that do not run against the API and would have gone stale immediately; they
remain in git history if they are ever wanted.
