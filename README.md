# ezgym — Jacked & Tan 2.0 Tracker

A self-hosted, single-user Progressive Web App for tracking a garage-gym
adaptation of Cody Lefever's [Jacked & Tan 2.0](https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html)
(GZCL) strength program.

Data is persisted server-side so training history stays in sync across every
device — desktop browser, phone, installed PWA — with no client-side storage
to lose or reconcile.

## Stack

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML/CSS/JS PWA — no build step |
| Backend | Python (FastAPI) |
| Database | SQLite |
| Container | Docker + docker-compose (`api` + `frontend` services) |
| Reverse proxy | Traefik (labels included in compose; brings your own instance) |
| Auth | HTTP Basic Auth via Traefik middleware |

## Features

- Block-based programming: define T1/T2a training maxes, run 4-week blocks,
  advance/rewind weeks, and transition Block 1 → Block 2
- Full T1/T2a/T3 prescription calculated per week and day
- Workout logging with set-by-set data, auto-detecting new all-time and
  block PRs
- All-time and block-scoped rep-max records per lift
- Block history and per-block T1/T2a progression summaries

## Getting started

```bash
cp .env.example .env
# edit .env: set TRAEFIK_HOST, BASIC_AUTH_USER, BASIC_AUTH_PASS_HASH, DATA_DIR

docker compose up -d --build
```

The API listens on `/api/v1` behind the `frontend` nginx container; Traefik
routes `${TRAEFIK_HOST}` to the `frontend` service with basic auth applied.
SQLite data lives at `${DATA_DIR}/jt20.db` on the host.

### Health check

```
GET /api/v1/health
```

## Development

Backend tests (pytest) live in `api/tests/`:

```bash
cd api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt  # if present
pytest
```

## Project layout

```
.
├── docker-compose.yml
├── .env.example
├── api/            # FastAPI backend (main.py, blocks.py, workouts.py, prescription.py, db.py)
├── frontend/        # Static PWA (index.html, app.js, manifest.json, sw.js)
└── requirements.md  # Full program logic and API specification
```

See `requirements.md` for the complete program rules (RM/TM/MRS/AMRAP
terminology, prescription math, and progression logic) and API contract.
