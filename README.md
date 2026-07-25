# ezgym — Jacked & Tan 2.0 tracker

A self-hosted, single-user progressive web app for running a garage-gym
adaptation of Cody Lefever's
[Jacked & Tan 2.0](https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html)
(GZCL) strength program.

## Why it exists

Jacked & Tan 2.0 is a 12-week block program. What you lift on a given day is
derived: from the week you are in, the day of the week, your training maxes,
and, in the second block, from the rep max you hit thirty seconds ago. That is
a spreadsheet, and a spreadsheet is a bad thing to operate with chalky hands
between sets.

General-purpose logging apps do not model the program. They will record that
you squatted 275 for 6, but they will not tell you that week 7 means find a 6RM
and then take 85% of that weight for five sets, and they will not notice that
the 275 was a rep-max PR. This app prescribes the session before you start it,
does the arithmetic during it, and detects the PRs on save.

It is built for one person on one phone in one garage. Most of the design
decisions below follow from that.

## Screenshot

<!--
TODO (author): capture two screenshots, commit them to docs/, then delete this
comment and uncomment the image tags at the bottom.

  1. docs/screenshot-workout.png — the active workout view mid-session, at a
     phone-width viewport (~390px wide). Ideally a T1 day in block 2 (weeks
     7-11) so the drop-set weights auto-calculated from the logged rep max are
     visible, with a few sets already checked off. This is the screen that
     shows what the app is actually for, so it should be the first image.
  2. docs/screenshot-home.png — the home screen, showing the current week and
     the four day buttons.

Use a real block with real numbers rather than a seeded demo.

![Active workout view](docs/screenshot-workout.png)
![Home screen](docs/screenshot-home.png)
-->

## Architecture

Two containers behind a reverse proxy.

```
  browser / installed PWA
          |
       Traefik            TLS termination, HTTP basic auth
          |
    nginx:alpine          serves frontend/ as static files,
          |               proxies /api/ to the api service
   uvicorn / FastAPI      api/ — prescription, blocks, workouts, rep maxes
          |
       SQLite             one file on a host bind mount
```

`frontend/` is `index.html`, `app.js` and `sw.js`, served verbatim. There is no
build step, no npm and no framework. nginx bind-mounts the directory read-only
and proxies `/api/` to the backend, so the browser sees a single origin.

`api/` is FastAPI over the Python `sqlite3` stdlib module, with no ORM.
`prescription.py` holds the program tables and is pure, with no database access
and no side effects. `blocks.py` and `workouts.py` are the data-access layer.
`main.py` is routing and request validation.

SQLite lives on a bind mount so the database survives container rebuilds.
Traefik terminates TLS and applies basic auth. The app itself has no login
screen and no user table, because there is one user.

## Run it locally

Requires Docker with the Compose plugin.

```bash
git clone https://github.com/<you>/ezgym.git
cd ezgym
cp .env.example .env
mkdir -p data
docker network create traefik
docker compose up -d --build
```

Open <http://localhost:8080>. `curl http://localhost:8080/api/v1/health`
returns `{"status":"ok"}`.

Three things worth knowing about that block:

- `docker-compose.override.yml` is picked up automatically by `docker compose`
  and publishes port 8080 on the host. That is what makes the local URL work
  without a proxy in front. Delete or rename it before deploying anywhere you
  do not want an unauthenticated port listening.
- `docker-compose.yml` declares an external network named `traefik`, hence the
  `docker network create`. The Traefik labels on the `frontend` service are
  inert unless a Traefik instance is actually watching the Docker socket. They
  are written for mine, so the router references a `crowdsec@docker` middleware
  and a `dns-cloudflare` certificate resolver. Drop or rename both if your
  Traefik does not define them.
- `TRAEFIK_HOST`, `BASIC_AUTH_USER` and `BASIC_AUTH_PASS_HASH` in `.env` only
  take effect once Traefik is in front of it. `DATA_DIR` is the host directory
  the SQLite file is written to.

Backend tests:

```bash
cd api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt pytest httpx
pytest
```

333 tests. Each one gets its own SQLite file in a temporary directory, so there
is nothing to set up and nothing to clean up.

## Design decisions

Three worth defending here. The rest are in
[docs/design-notes.md](docs/design-notes.md).

### The program tables are code, not database rows

`api/prescription.py` holds the T1, T2a, T2b and T3 week-by-week tables as
module-level dicts, and `build_prescription(week, day, block)` is a pure
function that takes a block and returns the day's full prescription. Nothing in
that module touches SQLite.

The program is the same for every user, so storing it as data would mean a
migration every time a percentage was corrected, and it would make the
periodization impossible to test without a database. As pure functions the
tables are asserted field by field for all twelve weeks and all four days. That
paid off: the week 6 and week 7 rest-week placement and several T2a
percentages were wrong in the original spec, and correcting them was a dict
edit plus test updates rather than a data migration.

### The server is the source of truth; the client keeps a queue, not a copy

Reads always hit the API. Writes go through `apiWrite()`, which on network
failure appends the request to a `pendingWrites` queue in `localStorage` and
replays it in order when connectivity returns. A write that fails for a reason
other than transport is moved aside and surfaced to the user rather than
retried forever. Separately, the in-progress workout is mirrored to
`localStorage` under a 24-hour TTL, so a phone that locks or reloads mid-set
comes back to the same half-filled form.

What is deliberately absent is a second copy of the training history on the
client. There is no sync algorithm and no conflict resolution, because there is
exactly one writer; the queue is a retry buffer for a request that has already
been composed, not a replica. The service worker enforces the same boundary,
serving the app shell cache-first and returning early without touching anything
under `/api/`.

### PR detection runs at write time and is reversible

`update_rep_maxes()` runs inside the same transaction as the workout insert.
For each T1 set whose rep count is one the program tracks, it compares the
weight against the current all-time holder for that lift and rep count, writes
a `rep_maxes` row, and clears the flag on the record it beat. The save response
splits the new records into all-time and block-scoped, so the client can show
the right thing without a second round trip.

Because logged history is editable, the denormalized `is_alltime` flag has to
be able to move backwards. Deleting a set or a workout rebuilds that block's
record for the affected lift and rep count from the surviving sets, and
re-derives the all-time flag across every remaining block. Editing your log
cannot leave a PR standing with no set behind it.

## Not built

Scope was drawn narrowly on purpose. This does not have, and is not intended to
have:

- Accounts, sessions or multi-user support. Authentication is HTTP basic auth
  at the proxy; there is no user table and no row is scoped to an owner.
- Any program other than J&T 2.0. The tables are hardcoded, not configurable.
- Push notifications, or a backup and export interface. The database is one
  file; copy it off the server.
- Body weight, nutrition, cardio or sleep tracking.
- Offline support beyond the single pending-write queue described above. Two
  devices logging offline at once would produce two workouts, not a merge.
- Automated deployment. Deploying is `git pull` and a container restart.

## Documentation

- [docs/program-spec.md](docs/program-spec.md) — the program rules and API
  contract the app was built against: terminology, prescription tables,
  progression logic, data model, endpoint list.
- [docs/design-notes.md](docs/design-notes.md) — implementation decisions and
  the reasoning behind them.

## License

MIT, see [LICENSE](LICENSE).

Jacked & Tan 2.0 is Cody Lefever's program and is not covered by that license.
This is an independent tracker for it, not an endorsement or a work of his.
