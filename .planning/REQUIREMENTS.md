# JT2.0 Tracker — v1 Requirements

## v1 Requirements

### Core Program Logic

- [ ] **PROG-01** — User can start a new 12-week block by entering T1 Training Maxes (squat, bench, deadlift, OHP) and T2a starting weights per movement
- [ ] **PROG-02** — App prescribes weekly T1 rep-max targets and drop-set structure based on week number and block number (Block 1 weeks 1-6, Block 2 weeks 7-12)
- [ ] **PROG-03** — T1 drop sets calculated from Training Max (Block 1) or daily RM weight (Block 2) at prescribed percentage (70%-85% range)
- [ ] **PROG-04** — Last T1 drop set marked as AMRAP with user prompted for actual reps
- [ ] **PROG-05** — T2a weights calculated weekly from per-movement TM × week percentage, with rounding to nearest 5 lbs (2.5 for per-hand DB)
- [ ] **PROG-06** — T3 accessories prescribed as Max Rep Set structure (find RM + 3 additional sets at same weight, leave 1-2 reps in tank)
- [ ] **PROG-07** — Nordic curl negatives (squat day T3A) tracked by reps + quality rating (slow/moderate/fast), no prescribed weight
- [ ] **PROG-08** — User transitions Block 1→Block 2 after week 6, updates T2a TMs per movement before Block 2 starts
- [ ] **PROG-09** — Drop set basis switches from TM-based to RM-based automatically at Block 2 week 7
- [ ] **PROG-10** — User initiates new 12-week block after week 12 completion, updates both T1 and T2a TMs

### Workout Logging

- [ ] **LOG-01** — User selects a training day (Day 1-4: squat/bench/deadlift/OHP) from home screen to start workout
- [x] **LOG-02** — Workout screen displays prescription: T1 lift name, RM target, all T2a exercises/weights, all T3 exercises/targets
- [x] **LOG-03** — User logs T1 warmup sets (suggested: 40%×5, 55%×3, 70%×1, then RM attempt)
- [x] **LOG-04** — User logs T1 RM attempt weight and reps achieved
- [x] **LOG-05** — App calculates and displays T1 drop sets immediately after RM logged, prompting reps per set
- [x] **LOG-06** — User logs all T1 drop set reps, with AMRAP reps required on final drop set
- [x] **LOG-07** — User logs T2a exercise sets with actual reps per set
- [x] **LOG-08** — T3A and T3B presented as supersetted pair with shared rest timer
- [x] **LOG-09** — User logs T3 exercises: for normal movements (weight + reps per set), for Nordic (reps + quality)
- [x] **LOG-10** — User can add optional freeform notes to workout
- [x] **LOG-11** — Complete Workout button saves all set data via API and clears draft

### PR Tracking

- [ ] **PR-01** — App automatically tracks all-time rep maxes per lift across rep targets (1/2/3/4/5/6/8/10RM)
- [ ] **PR-02** — App displays all-time RM on workout screen before user attempts that week's RM
- [ ] **PR-03** — App displays Block 1 RM performance as "target to beat" for Block 2 equivalent weeks
- [ ] **PR-04** — Block completion shows PR summary: starting T1 TMs vs week 6 1RM vs week 12 1RM
- [ ] **PR-05** — Block completion shows T2a progression: starting weight vs week 6 weight vs final weight per exercise
- [ ] **PR-06** — PR board screen shows all-time maxes table by lift (squat/bench/deadlift/OHP) with columns: rep target, weight, date, block number
- [ ] **PR-07** — User sees PR celebration modal after workout if any new PRs set in that session
- [ ] **PR-08** — Block history accessible at any time, showing all completed blocks with date range, starting/ending 1RMs

### UI/UX — Mobile-First

- [ ] **UI-01** — Home screen shows current block/week, TM grid (2×2), 4 day buttons with completion checkmarks, View PRs button, Block history button
- [x] **UI-02** — Workout screen sections render in order and are collapsible: T1 warmup → T1 RM → T1 drops → T2a → T3A/3B → notes → complete
- [x] **UI-03** — All tap targets minimum 44px height
- [x] **UI-04** — Large text for RM attempt display (font sizes min 14px throughout)
- [x] **UI-05** — Rest timer floating at bottom: displays MM:SS, has start/pause/reset, quick presets (30s, 60s, 3min, 4min)
- [ ] **UI-06** — No horizontal scrolling at any viewport
- [ ] **UI-07** — Max content width 800px, centered on desktop (≥600px)
- [x] **UI-08** — Responsive layout: single column mobile (<600px), 2+ column desktop features (PR board, block summary)
- [x] **UI-09** — PR celebration modal displays new PRs with all-time badges, "Nice work" dismiss button
- [ ] **UI-10** — Settings screen allows TM editing, shows T2a TMs as read-only during active block

### Data Persistence & Offline

- [ ] **DATA-01** — All workout data persisted in SQLite on server
- [ ] **DATA-02** — Service worker caches `index.html`, `manifest.json`, and static assets on install
- [ ] **DATA-03** — Service worker uses cache-first for static assets, network-first for API calls
- [ ] **DATA-04** — If API write fails (POST/PUT) due to network error, request serialized and appended to `pendingWrites` in localStorage
- [ ] **DATA-05** — Offline banner displayed ("Offline — changes will sync when reconnected") while queue is non-empty
- [ ] **DATA-06** — App polls `/api/v1/health` every 10 seconds to detect reconnection
- [ ] **DATA-07** — When connected, `pendingWrites` flushed in FIFO order, one request at a time, waiting for each to succeed
- [ ] **DATA-08** — Read operations during offline use last-fetched in-memory data; fresh offline app load shows "Unable to reach server" message
- [ ] **DATA-09** — Active workout draft mirrored to localStorage in real-time as user logs sets
- [ ] **DATA-10** — Draft key: `workoutDraft`, includes week/day/lift/all set states/notes/timer state
- [ ] **DATA-11** — On app load, if draft exists and started within last 24h, recovery banner shown: "You have an unfinished workout from [time]. Resume?"
- [ ] **DATA-12** — "Resume" restores exact workout state; "Discard" clears draft and goes to home
- [ ] **DATA-13** — Draft automatically deleted on successful workout completion
- [ ] **DATA-14** — Timer state persisted to draft every 5 seconds (not every tick)

### API Endpoints

- [ ] **API-01** — `GET /api/v1/health` returns `{"status":"ok"}` healthcheck
- [ ] **API-02** — `POST /api/v1/blocks` starts new block with T1/T2a TMs
- [ ] **API-03** — `GET /api/v1/blocks/current` returns current block state, week, completed days
- [ ] **API-04** — `GET /api/v1/blocks/{id}` block detail with all metadata
- [ ] **API-05** — `GET /api/v1/blocks/{id}/summary` PR summary for completed block
- [ ] **API-06** — `PUT /api/v1/blocks/{id}/advance-week` increments week after all 4 days done
- [ ] **API-07** — `PUT /api/v1/blocks/{id}/complete` marks block complete
- [ ] **API-08** — `GET /api/v1/blocks/{id}/t2a-weights` T2a prescribed weights for each exercise this week
- [ ] **API-09** — `PUT /api/v1/blocks/{id}/t2a-tms` updates T2a TMs (Block 1→2 transition only)
- [ ] **API-10** — `POST /api/v1/workouts` logs completed workout with all sets, returns any new PRs set
- [ ] **API-11** — `GET /api/v1/workouts` lists workouts newest first with optional limit parameter
- [ ] **API-12** — `GET /api/v1/workouts/{id}` full workout detail
- [ ] **API-13** — `GET /api/v1/rep-maxes/{lift}` all-time rep maxes for a lift across all rep targets
- [ ] **API-14** — `GET /api/v1/rep-maxes/{lift}/block/{block_id}` rep maxes within specific block
- [x] **API-15** — `GET /api/v1/prescription/{week}/{day}` full workout prescription (T1/T2a/T3, RM targets, drop set prescription, all-time/block PRs)

### Infrastructure & Deployment

- [ ] **INFRA-01** — Docker Compose file with two services: FastAPI API, nginx frontend
- [ ] **INFRA-02** — FastAPI service persists data to `/data/jt20.db` (SQLite)
- [ ] **INFRA-03** — Traefik labels configured for lift.dufresne.fun routing, HTTPS with Let's Encrypt
- [ ] **INFRA-04** — HTTP Basic Auth via Traefik middleware (user/pass from .env)
- [ ] **INFRA-05** — CrowdSec labels included on Traefik router
- [ ] **INFRA-06** — Healthcheck configured on API service (curl to /api/v1/health, 30s interval)
- [ ] **INFRA-07** — .env.example with placeholders for TRAEFIK_HOST, BASIC_AUTH_USER, BASIC_AUTH_PASS_HASH, DATA_DIR
- [ ] **INFRA-08** — Frontend nginx serves index.html as 404 fallback for SPA routing
- [ ] **INFRA-09** — Frontend proxies /api/* requests to API service

### PWA & Installation

- [ ] **PWA-01** — `manifest.json` with app name, short name, icons, theme color, display mode standalone
- [ ] **PWA-02** — Canvas-generated icons (192px and 512px) on first load
- [ ] **PWA-03** — Installable to home screen on Android Chrome and desktop browsers
- [ ] **PWA-04** — App starts in fullscreen mode when launched from home screen

## v2 Requirements (Deferred)

- [ ] Body weight tracking and body comp trending
- [ ] Graphs and charts (strength curves, volume progression)
- [ ] Data export (CSV, JSON)
- [ ] Exercise substitution UI (swap individual exercises per day)
- [ ] Multi-user support
- [ ] Push notifications

## Out of Scope (v1)

- AMRAP enforcement or auto-weight adjustment
- 5th training day
- Multi-user support
- Push notifications
- Export/backup UI (SQLite file accessible directly on server)

---

*Last updated: 2026-05-15 — v1 requirements scoped and committed*
