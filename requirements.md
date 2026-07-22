# Jacked & Tan 2.0 (Garage Gym Adapted) — Workout Tracker Requirements

## Project overview

A self-hosted Progressive Web App (PWA) for tracking a garage-gym adaptation of
Cody Lefever's Jacked & Tan 2.0 (GZCL) strength program. Single user. Hosted on
a personal home server via Docker + Traefik. Data persisted server-side so the
app works identically across all devices (desktop browser, Android Chrome PWA).

Source program: https://swoleateveryheight.blogspot.com/2016/07/jacked-tan-20.html

---

## Stack

| Layer | Technology | Notes |
|---|---|---|
| Frontend | Vanilla HTML/CSS/JS | Single `index.html`, no build step |
| Backend | Python FastAPI | Single `main.py` |
| Database | SQLite | Single file, no external DB |
| Container | Docker + docker-compose | Two services: nginx + FastAPI |
| Reverse proxy | Traefik | Caller's existing instance; labels in compose |
| Auth | HTTP Basic Auth | Via Traefik middleware |

---

## Repository layout

```
jt20-tracker/
├── docker-compose.yml
├── .env.example
├── frontend/
│   ├── nginx.conf
│   ├── manifest.json
│   └── index.html
└── api/
    ├── Dockerfile
    ├── requirements.txt
    └── main.py
```

---

## Program logic — source of truth

This section defines the exact program rules the app must implement.
All calculation and prescription logic is based on the source program
with the garage-gym adaptations documented below.

### Terminology

- **RM** — Rep Max. The heaviest weight you can lift for exactly N reps.
- **TM** — Training Max. A submaximal reference weight (typically 85-90% of true 1RM).
- **MRS** — Max Rep Set. A follow-on set performed at the same weight as the RM,
  for as many reps as possible leaving 1-2 in the tank. 30-60 sec rest between MRS.
- **Drop sets** — T1 working sets performed after the RM attempt at a percentage
  of either TM (Block 1) or the day's RM weight (Block 2).
- **AMRAP** — As Many Reps As Possible. The last drop set has an optional AMRAP.

### The 12-week block structure

Two 6-week blocks. Block 1 uses TM for drop set calculation.
Block 2 uses the day's actual RM weight for drop set calculation.

#### T1 prescription by week

| Week | Find RM | Drop set basis | Drop set % | Reps/set | Sets |
|---|---|---|---|---|---|
| 1 | 10RM | TM | 70% | 6 | 3+ |
| 2 | 8RM | TM | 75% | 5 | 3+ |
| 3 | 6RM | TM | 80% | 4 | 3+ |
| 4 | 4RM | TM | 82.5% | 3 | 3+ |
| 5 | 2RM | TM | 85% | 2 | 4+ |
| 6 | 1RM | — | none | — | — |
| 7 | 6RM | RM | 85% | 3 | 5+ |
| 8 | 4RM | RM | 85% | 2 | 5+ |
| 9 | 2RM | RM | 85% | 1 | 5+ |
| 10 | 5RM | RM | 90% | 2 | 3+ |
| 11 | 3RM | RM | 90% | 1 | 3+ |
| 12 | 1RM | — | none | — | — |

The `+` on sets means the last drop set has an optional AMRAP.
The app must prompt for actual reps on the last drop set.

**Block 2 drop set calculation** (weeks 7-11): After the user logs their RM
weight for the day, the app calculates and displays drop set weight in real time.
Example: Week 7, user hits 6RM at 275 lbs → drop sets at 85% × 275 = 233.75 → round to 235 lbs.

**Block 1 drop set calculation** (weeks 1-5): Uses the stored TM.
Example: Week 1, TM = 275 → drop sets at 70% × 275 = 192.5 → round to 195 lbs.

All weights rounded to nearest 5 lbs.

#### T2a prescription by week (garage adaptation: per-movement TM with mirrored periodization)

Each T2a movement has its own Training Max (TM) set by the user at block start.
Weights are calculated as a percentage of that movement's TM, mirroring the T1
rep scheme for Block 1. Block 2 runs the same percentage table against updated
TMs set by the user at the Block 1/2 transition.

Dumbbell movements are tracked per hand. The TM entered is per hand.
Barbell movements (RDL) use total bar weight as TM.

**T2a TM percentage table (both waves use same percentages, TMs updated between):**

| Week | Reps/set | % of T2a TM | Sets |
|---|---|---|---|
| 1 | 10 | 50% | 4 |
| 2 | 8 | 60% | 4 |
| 3 | 6 | 70% | 4 |
| 4 | 4 | 75% | 5 |
| 5 | 2 | 80% | 7 |
| 6 | Rest | — | — |
| 7 | 10 | 50% | 4 |
| 8 | 8 | 60% | 4 |
| 9 | 6 | 70% | 4 |
| 10 | 4 | 75% | 5 |
| 11 | 2 | 80% | 7 |
| 12 | Rest | — | — |

All T2a weights rounded to nearest 5 lbs (nearest 2.5 lbs for per-hand DB movements).

**T2a TM update at Block 1/2 transition:**

After week 6 completes (Block 1 done), the block summary screen is shown.
The user then initiates Block 2 via a "Start Block 2" button. At this point
the app prompts the user to enter updated T2a TMs for each movement before
Block 2 begins. The Block 1 ending weights (week 5 prescribed weights) are
shown as reference. User may increase, keep the same, or decrease each TM.
No auto-calculation — fully manual.

This is the only point T2a TMs are updated within a 12-week block.
Mid-block TM changes are not supported (settings screen shows T2a TMs as
read-only during an active block).

**T2a exercises and TM tracking:**

| Exercise | TM unit | Notes |
|---|---|---|
| Romanian deadlift | Total bar weight (lbs) | Barbell, standard tracking |
| Bulgarian split squat | Per hand (lbs) | DB, rear foot on bench |
| DB bench press | Per hand (lbs) | Flat bench |
| DB OHP seated | Per hand (lbs) | Back supported on bench upright |

#### T3 prescription by week (MRS structure)

T3 uses Max Rep Sets: find the week's target RM, then perform 3 additional
MRS at the same weight. Rest 30-60 seconds between sets. Leave 1-2 reps in tank.

| Week | T3 Rep Target | MRS after |
|---|---|---|
| 1 | 20RM | 3 MRS |
| 2 | 18RM | 3 MRS |
| 3 | 16RM | 3 MRS |
| 4 | 14RM | 3 MRS |
| 5 | 12RM | 3 MRS |
| 6 | 10RM | 3 MRS |
| 7 | Rest | — |
| 8 | 18RM | 3 MRS |
| 9 | 16RM | 3 MRS |
| 10 | 14RM | 3 MRS |
| 11 | 12RM | 3 MRS |
| 12 | Rest | — |

T3 movements are supersetted with each other during rest periods to save time.
The app should present T3A and T3B as a pair with a shared rest timer.

Nordic curl negatives (T3A on squat day) are an exception:
- No prescribed rep target or weight
- User logs: number of negatives completed + quality rating (slow / moderate / fast)
- App tracks over time to show improvement

### Garage-adapted exercise selection

#### Day 1 — Squat day

| Tier | Exercise | Notes |
|---|---|---|
| T1 | Barbell back squat | Main lift |
| T2a | Romanian deadlift (barbell) | TM-based periodization, total bar weight |
| T3A | Nordic curl negatives | Log quality + reps, no prescription |
| T3B | Sissy squat | MRS structure, bodyweight initially |

#### Day 2 — Bench day

| Tier | Exercise | Notes |
|---|---|---|
| T1 | Barbell bench press | Main lift |
| T2a | DB bench press (flat) | TM-based periodization, per hand |
| T3A | Cable tricep pushdown | MRS structure |
| T3B | DB curl | MRS structure, supersetted with T3A |

#### Day 3 — Deadlift day

| Tier | Exercise | Notes |
|---|---|---|
| T1 | Barbell deadlift | Main lift |
| T2a | Bulgarian split squat (DB) | TM-based periodization, per hand, rear foot on bench |
| T3A | Cable lat raise | MRS structure |
| T3B | DB curl | MRS structure, supersetted with T3A |

#### Day 4 — OHP day

| Tier | Exercise | Notes |
|---|---|---|
| T1 | Barbell overhead press | Main lift |
| T2a | DB OHP seated (back supported) | TM-based periodization, per hand |
| T3A | Face pull (cable) | MRS structure |
| T3B | Sissy squat | MRS structure, supersetted with T3A |

### PR tracking

Three categories of PRs the app tracks and displays:

1. **All-time rep maxes** — best weight ever logged for each rep target
   (1/2/3/4/5/6/8/10RM) per T1 lift. Shown on workout screen before RM attempt.

2. **Block rep maxes** — best RM performance per week within the current block.
   Used in Block 2 as explicit targets to beat (e.g. week 7 shows week 3's 6RM).

3. **Block summary PRs** — at block completion: starting TM vs ending 1RM,
   best RM per week. Visible any time after block completes.

### Block transitions

**Block 1 → Block 2 (after week 6):**
- Week 6 completes → block summary screen shown (T1 1RMs, all rep maxes, T2a weights)
- "Start Block 2" button → app prompts for updated T2a TMs per movement
  - Block 1 week 5 prescribed weights shown as reference per movement
  - User enters new per-movement TMs (increase, hold, or decrease — fully manual)
- Block 2 begins at week 7 using new T2a TMs against same percentage table
- T1 TMs do not change at this transition
- Drop set basis switches from TM to day's RM automatically at week 7

**Block 2 → new 12-week block (after week 12):**
- Week 12 completes → full block summary shown (both waves, all PRs)
- "Start new block" button → prompts for new T1 TMs AND T2a TMs
- Week 12 1RMs and final T2a weights displayed prominently as reference
- No auto-calculation of new TMs — fully manual
- Previous block's data remains accessible in block history

### Effort guidance (display only, not enforced)

The app should display brief contextual notes at appropriate moments:

- Before RM attempt: "Leave 1-2 reps in the tank on MRS"
- On Block 2 drop sets: "Drop sets are based on today's RM weight"
- If AMRAP on last drop set exceeds 12 reps in weeks 1-3: flag "Weight may be too light"
- If AMRAP exceeds 5 reps in weeks 7-8: flag "Consider increasing intensity"

These are informational only — no program changes are enforced.

---

## Data model

### Tables

**`blocks`**
```
id                      INTEGER PRIMARY KEY AUTOINCREMENT
started_at              TEXT     ISO 8601
completed_at            TEXT     nullable
current_week            INTEGER  1-12
block_number            INTEGER  1 or 2 within a 12-week run
parent_run_id           INTEGER  nullable — groups block 1 + block 2 together

-- T1 Training Maxes (unchanged across full 12-week run)
tm_squat                INTEGER  lbs
tm_bench                INTEGER  lbs
tm_deadlift             INTEGER  lbs
tm_ohp                  INTEGER  lbs

-- T2a Training Maxes (per movement, updated at Block 1→2 transition)
-- Barbell: total bar weight. Dumbbell: per hand.
t2a_tm_rdl              REAL     lbs total bar weight
t2a_tm_bss              REAL     lbs per hand
t2a_tm_db_bench         REAL     lbs per hand
t2a_tm_db_ohp           REAL     lbs per hand
```

**`workouts`**
```
id          INTEGER PRIMARY KEY AUTOINCREMENT
block_id    INTEGER FK → blocks.id
logged_at   TEXT
week        INTEGER  1-12
day         INTEGER  1-4
lift        TEXT     squat / bench / deadlift / ohp
notes       TEXT     nullable freeform
```

**`t1_sets`**
```
id              INTEGER PRIMARY KEY AUTOINCREMENT
workout_id      INTEGER FK → workouts.id
set_type        TEXT     warmup / rm_attempt / drop_set
set_number      INTEGER
weight          REAL
reps_target     INTEGER  nullable (null for rm_attempt)
reps_actual     INTEGER
is_amrap        INTEGER  0 or 1
drop_set_basis  TEXT     tm / rm (for drop sets only)
```

**`t2a_sets`**
```
id             INTEGER PRIMARY KEY AUTOINCREMENT
workout_id     INTEGER FK → workouts.id
exercise       TEXT     rdl / bss / db_bench / db_ohp
tm_used        REAL     T2a TM at time of workout (for historical accuracy)
pct_used       REAL     percentage of TM prescribed this week
weight         REAL     calculated weight (per hand for DB, total for barbell)
reps_target    INTEGER
reps_actual    INTEGER
completed      INTEGER  0 or 1
```

**`t3_sets`**
```
id           INTEGER PRIMARY KEY AUTOINCREMENT
workout_id   INTEGER FK → workouts.id
exercise     TEXT
set_type     TEXT     rm / mrs
set_number   INTEGER
weight       REAL     nullable (bodyweight movements)
reps_actual  INTEGER  nullable (nordic uses quality field)
quality      TEXT     nullable — slow / moderate / fast (nordic only)
```

**`rep_maxes`** (updated after each workout automatically)
```
id          INTEGER PRIMARY KEY AUTOINCREMENT
block_id    INTEGER FK → blocks.id
lift        TEXT
reps        INTEGER  1/2/3/4/5/6/8/10
weight      REAL
logged_at   TEXT
workout_id  INTEGER FK → workouts.id
is_alltime  INTEGER  0 or 1(updated on insert if new all-time)
```

---

## API endpoints

All prefixed `/api/v1/`.

| Method | Path | Description |
|---|---|---|
| GET | `/api/v1/health` | `{"status":"ok"}` healthcheck |
| POST | `/api/v1/blocks` | Start new block, set TMs and T2a starts |
| GET | `/api/v1/blocks/current` | Current block state, week, completed days |
| GET | `/api/v1/blocks/{id}` | Block detail |
| GET | `/api/v1/blocks/{id}/summary` | PR summary for a completed block |
| PUT | `/api/v1/blocks/{id}/advance-week` | Increment week (called after all 4 days done) |
| PUT | `/api/v1/blocks/{id}/complete` | Mark block complete |
| GET | `/api/v1/blocks/{id}/t2a-weights` | T2a prescribed weights for each exercise this week, calculated from TMs |
| PUT | `/api/v1/blocks/{id}/t2a-tms` | Update T2a TMs (only called at Block 1→2 transition) |
| POST | `/api/v1/workouts` | Log a completed workout with all sets |
| GET | `/api/v1/workouts` | List workouts, newest first, optional `?limit=N` |
| GET | `/api/v1/workouts/{id}` | Full workout detail |
| GET | `/api/v1/rep-maxes/{lift}` | All-time rep maxes for a lift across all rep targets |
| GET | `/api/v1/rep-maxes/{lift}/block/{block_id}` | Rep maxes within a specific block |
| GET | `/api/v1/prescription/{week}/{day}` | Full workout prescription for a given week/day |

### Key API behaviors

**`GET /api/v1/prescription/{week}/{day}`**

Returns everything needed to render the workout screen:
- T1 lift name, RM target for the week
- Drop set prescription: basis (tm or rm), percentage, reps/set, number of sets
- If Block 2 (weeks 7-12): includes previous block's RM for this week's rep target
  as the "target to beat" (pulled from rep_maxes table)
- T2a: exercise name, target weight this week, sets, reps
- T3A and T3B: exercise names, rep target for this week, MRS count
- All-time PR for this lift at this rep target (for display before RM attempt)

**`POST /api/v1/workouts`**

Accepts full workout payload. After saving:
- Updates rep_maxes table if new block or all-time PR set
- Returns any new PRs set in the response so the frontend can celebrate them

**T2a weight calculation (server-side)**

For each T2a movement, the server tracks:
- Starting weight (from block start)
- Week-by-week increment applied only when previous week's sets were completed
- Current week's prescribed weight
- If reps_actual < reps_target for any set: flag as failed, do not increment next week

---

## Frontend screens

### Home screen

- App name header + settings icon
- Current block/week label: "Block 1 · Week 3 · Find 6RM"
- 2×2 TM grid: Squat / Bench / Deadlift / OHP
- 4 day buttons with lift name. Show checkmark if completed this week.
- "View PRs" button → PR board screen
- "Block history" button → block list screen
- If no active block: show "Start new block" prominently

### Workout screen — guided session flow

This is the core screen. Must be mobile-friendly with large tap targets.
Sections render in order and are collapsible once completed.

**Section 1: T1 warm-up**

Suggested warm-up sets auto-calculated from TM:
- 40% × 5
- 55% × 3
- 70% × 1
- (then RM attempt)

User checks off each warm-up set. Weights shown, editable inline.

**Section 2: T1 RM attempt**

- Large display: "Find your [N]RM today"
- All-time PR for this rep target shown prominently below:
  "All-time [N]RM: [weight] lbs — [date]"
- If Block 2 week (7-11): additional line showing Block 1 performance:
  "Block 1 [N]RM: [weight] lbs — beat this today"
- Weight input (lbs) + reps achieved input
- "Log RM" button

**Section 3: T1 drop sets**

Calculated and displayed immediately after RM is logged:
- Block 1: "Drop sets at [X]% of TM = [weight] lbs"
- Block 2: "Drop sets at [X]% of [RM weight] = [weight] lbs"
- Each set row: weight, target reps, checkbox + actual reps input
- Last set clearly marked "AMRAP — rep out if you have gas"
- Actual reps input on last set required

**Section 4: T2a**

- Exercise name, prescribed weight this week (calculated from T2a TM × week %),
  sets × reps
- For DB movements: show "X lbs per hand"
- For RDL: show "X lbs total"
- Checkbox per set + actual reps input
- Week 6 and 12: replaced with "T2a — Rest week. No T2a today."
- After week 6 completes (all 4 days done): block summary shown, then Block 2
  setup screen prompts for updated T2a TMs before week 7 begins

**Section 5: T3A + T3B (supersetted)**

Presented as a pair with shared rest timer (30-60 sec):

For normal T3 movements:
- "Find your [N]RM for [exercise], then do 3 MRS at that weight"
- Weight input + RM reps logged
- 3 MRS rows: actual reps input per set
- Leave 1-2 reps in tank reminder

For Nordic curl negatives (squat day T3A only):
- "Nordic curl negatives — do what you can"
- Number of negatives input
- Quality selector: Slow / Moderate / Fast
- No RM target, no MRS structure

Week 7 and 12: T3 rest weeks — show "T3 — Rest week" for affected days.

**Section 6: Rest timer**

Persistent floating footer:
- Countdown display MM:SS
- Start / Pause / Reset buttons
- Quick presets: 30s, 60s, 3min, 4min
- Counts up if started without preset

**Section 7: Session notes**

Single textarea. Optional. Saved with workout.

**Section 8: Complete workout**

- "Complete workout" button — saves everything via POST /api/v1/workouts
- On success: PR celebration screen (if any PRs set) → home screen
- On API error: show error, do not navigate away, allow retry

**PR celebration screen** (modal overlay on completion)

If any new PRs were set this session:
- "New PRs!" heading
- List each: "[Lift] [N]RM: [weight] lbs" with all-time badge if applicable
- "Nice work" dismiss button → home

### PR board screen

- Tab row: Squat / Bench / Deadlift / OHP
- Per lift: table of all-time rep maxes across all rep targets (1/2/3/4/5/6/8/10RM)
- Columns: Rep target | Weight | Date | Block
- Sorted by rep target ascending

### Block summary screen

Available for any completed block, and also shown at week 12 completion.

- Block date range
- Starting TMs vs week 6 and week 12 1RM performances
- Week-by-week table: week | day | lift | RM target | weight achieved
- T2a progression: starting vs ending weight per exercise
- "Start new block" button with TM inputs pre-filled from week 12 1RMs

### Block history screen

- List of all blocks, newest first
- Each: date range, starting TMs, ending 1RMs
- Tap to view block summary

### Settings screen

- TM inputs (editable, with warning that changes mid-block affect drop set calculations)
- T2a starting weight overrides
- Current week display (read-only, advanced via block logic only)
- Traefik host / app name display

---

## PWA configuration

`manifest.json`:
```json
{
  "name": "J&T 2.0 Tracker",
  "short_name": "JT2",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#000000",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

Generate icons via canvas on first load — no external image dependency.

Basic service worker: cache `index.html` and static assets. API calls fail
gracefully offline with a visible "offline" banner. Do not crash.

---

## Docker / infrastructure

Same pattern as previously specified. Key details:

**`docker-compose.yml`**

```yaml
services:
  api:
    build: ./api
    restart: unless-stopped
    volumes:
      - ${DATA_DIR}:/data
    environment:
      - DATABASE_PATH=/data/jt20.db
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/api/v1/health"]
      interval: 30s
      timeout: 5s
      retries: 3
    networks:
      - traefik_proxy

  frontend:
    image: nginx:alpine
    restart: unless-stopped
    volumes:
      - ./frontend:/usr/share/nginx/html:ro
      - ./frontend/nginx.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - api
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.jt20.rule=Host(`${TRAEFIK_HOST}`)"
      - "traefik.http.routers.jt20.entrypoints=websecure"
      - "traefik.http.routers.jt20.tls.certresolver=letsencrypt"
      - "traefik.http.middlewares.jt20auth.basicauth.users=${BASIC_AUTH_USER}:${BASIC_AUTH_PASS_HASH}"
      - "traefik.http.routers.jt20.middlewares=jt20auth"
    networks:
      - traefik_proxy

networks:
  traefik_proxy:
    external: true
```

**`.env.example`**
```
TRAEFIK_HOST=lift.yourdomain.com
BASIC_AUTH_USER=edward
BASIC_AUTH_PASS_HASH=
DATA_DIR=./data
```

**`api/Dockerfile`**
```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

**`api/requirements.txt`**
```
fastapi>=0.111.0
uvicorn>=0.29.0
```

SQLite via Python stdlib — no ORM, no additional DB dependency.

**`frontend/nginx.conf`**
```nginx
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    location /api/ {
        proxy_pass http://api:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

---

## Offline and data resilience

### Architecture overview

The app maintains three layers of state:

| Layer | Technology | Purpose |
|---|---|---|
| Server | SQLite via FastAPI | Permanent source of truth |
| localStorage | Browser | Pending write queue + active workout draft |
| In-memory JS | Runtime | Current render state, derived from server on load |

### Service worker (static asset caching)

Cache the following on install:
- `index.html`
- `manifest.json`
- Any inlined CSS/JS (if split into separate files)

Strategy: cache-first for static assets, network-first for all `/api/` calls.
If a cached asset is served while offline, the app shell loads and renders
normally. API failures are handled by the write queue (below), not the
service worker.

Do not cache API responses in the service worker — data freshness is handled
by the app's own fetch logic.

### Offline write queue

When any API write (POST or PUT) fails due to a network error:

1. Serialize the failed request (method, path, body, timestamp) and append
   it to a `pendingWrites` array in localStorage
2. Display a subtle persistent banner: "Offline — changes will sync when
   reconnected" (non-blocking, does not interrupt workout flow)
3. Continue allowing the user to log sets normally — do not show error dialogs
   or block interaction
4. Poll for connectivity every 10 seconds using a lightweight fetch to
   `/api/v1/health`
5. When connectivity is confirmed, flush `pendingWrites` in order (FIFO),
   one request at a time, waiting for each to succeed before sending the next
6. On successful flush: clear `pendingWrites`, hide the offline banner
7. On partial flush failure: keep remaining items in queue, retry on next
   connectivity check

**Read operations during offline state:** Use the last successfully fetched
data held in memory. Do not attempt to re-fetch while offline. If the app
is opened fresh while offline and there is no in-memory state, show:
"Unable to reach server — you can resume your in-progress workout if one exists"
and load from the workout draft (below) if present.

### Active workout draft (crash recovery)

The entire state of an in-progress workout is mirrored to localStorage
in real time as the user logs sets. This is separate from the write queue —
it is a full snapshot of the workout state, updated on every user interaction.

**Draft key:** `workoutDraft`

**Draft schema:**
```json
{
  "startedAt": "ISO 8601 timestamp",
  "week": 1,
  "day": 1,
  "lift": "squat",
  "t1": {
    "rmWeight": null,
    "rmReps": null,
    "dropSets": [
      { "weight": 195, "repsTarget": 6, "repsActual": null, "completed": false }
    ]
  },
  "t2a": {
    "exercise": "rdl",
    "weight": 140,
    "sets": [
      { "repsTarget": 10, "repsActual": null, "completed": false }
    ]
  },
  "t3a": { "exercise": "nordic", "sets": [] },
  "t3b": { "exercise": "sissy_squat", "sets": [] },
  "notes": "",
  "timerState": { "seconds": 0, "running": false }
}
```

**On app load:** Check localStorage for a `workoutDraft`. If one exists and
its `startedAt` is within the last 24 hours, display a recovery banner:
"You have an unfinished workout from [time]. Resume?"

- "Resume" → restore the workout screen from draft state exactly where left off
- "Discard" → clear the draft, proceed to home screen

**Draft lifecycle:**
- Created when user taps a day button to start a workout
- Updated on every set logged, every input change, every timer tick (timer
  state persisted every 5 seconds, not every tick)
- Deleted on successful workout completion (after server confirms receipt)
- Deleted on explicit user discard

### Responsive layout

The same `index.html` serves both mobile and desktop. Layout adapts via CSS
media queries with a mobile-first approach.

**Mobile (< 600px) — primary use case:**
- Single column layout throughout
- Large tap targets (minimum 44px height on all interactive elements)
- Set rows stack vertically
- Rest timer fixed at bottom of viewport as a compact bar
- PR display before RM attempt: large font, full width

**Desktop (≥ 600px) — secondary use case:**
- Workout screen: single column still (content is sequential by nature)
- PR board: two-column layout (lift selector left, PR table right)
- Block summary: full table layout with all columns visible
- Block history: wider cards showing more detail inline
- Home screen: TM grid expands to 4-column single row

**Shared rules across both:**
- Maximum content width: 800px, centered on desktop
- Font sizes never below 14px
- Input fields never below 40px height
- No horizontal scrolling at any viewport width

### Notes for Claude Code

- The write queue and workout draft must be implemented in a single
  `storage.js` module (or equivalent inline JS object) with clear
  named functions: `saveDraft()`, `loadDraft()`, `clearDraft()`,
  `enqueueWrite()`, `flushQueue()`, `startConnectivityPolling()`
- Never block the UI waiting for a server response — all writes are
  fire-and-queue, draft is the immediate truth
- The connectivity poll should stop when the app is in the background
  (use `document.visibilitychange` event) and resume when foregrounded
- Timer state should persist to draft every 5 seconds using `setInterval`,
  not on every tick, to avoid excessive localStorage writes

---

## Out of scope for v1

- Multi-user support
- Push notifications
- Export / backup UI (SQLite file accessible directly on server)
- Optional 5th training day
- AMRAP enforcement or auto-weight adjustment
- Graphs / charts (history list is sufficient for v1)
- Body weight tracking

---

## Questions for Claude Code to resolve before building

1. Confirm Traefik external network name (`traefik_proxy` assumed — verify against
   existing compose files on the server before deploying)
2. Confirm desired hostname (internal `.local` vs external Cloudflare domain)
3. CrowdSec labels on the Traefik router — add if already running CrowdSec
   on other services (user confirmed CrowdSec + Cloudflare bouncer in Docker)
4. Service worker offline support — include in v1 or skip for simplicity?

---

## Implementation notes for Claude Code

- The workout prescription endpoint is the most complex piece. Build and test
  this first with unit tests before building the frontend against it.
- Block 2 drop set weight calculation must happen client-side in real time
  (after RM is logged, before user starts drop sets) — do not require a round
  trip to the server for this calculation.
- T2a weight calculation is server-side: `round(tm * pct / 2.5) * 2.5` for
  per-hand DB movements, `round(tm * pct / 5) * 5` for barbell. The prescription
  endpoint returns the calculated weight ready to display — frontend does no math.
- T2a TMs are immutable within a block half. They can only be updated via the
  Block 1→2 transition screen, not via settings mid-block.
- All T1 weights displayed to user should be rounded to nearest 5 lbs.
- Mobile-first layout. The app is primarily used on an Android phone in a
  garage gym. Large tap targets, high contrast, minimal scrolling per section.
- No frameworks, no npm, no build step. Claude Code should be able to write
  files and run `docker-compose up` to have a working app.