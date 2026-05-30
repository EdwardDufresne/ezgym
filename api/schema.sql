-- JT2.0 Tracker — SQLite Schema
-- All tables use CREATE TABLE IF NOT EXISTS for safe re-initialization via init_db().

CREATE TABLE IF NOT EXISTS blocks (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at          TEXT NOT NULL,
    completed_at        TEXT,
    current_week        INTEGER NOT NULL DEFAULT 1,
    block_number        INTEGER NOT NULL DEFAULT 1,
    parent_run_id       INTEGER,
    status              TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'completed' | 'abandoned'
    tm_squat            INTEGER NOT NULL,
    tm_bench            INTEGER NOT NULL,
    tm_deadlift         INTEGER NOT NULL,
    tm_ohp              INTEGER NOT NULL,
    t2a_tm_rdl          REAL NOT NULL,
    t2a_tm_bss          REAL NOT NULL,
    t2a_tm_db_bench     REAL NOT NULL,
    t2a_tm_db_ohp       REAL NOT NULL,
    -- Exercise selections (stored as display names; defaults = garage-adapted roster)
    exercise_t1_squat      TEXT NOT NULL DEFAULT 'Back squat',
    exercise_t1_bench      TEXT NOT NULL DEFAULT 'Barbell bench press',
    exercise_t1_deadlift   TEXT NOT NULL DEFAULT 'Conventional deadlift',
    exercise_t1_ohp        TEXT NOT NULL DEFAULT 'Standing OHP',
    exercise_t2a_rdl       TEXT NOT NULL DEFAULT 'Romanian deadlift',
    exercise_t2a_bss       TEXT NOT NULL DEFAULT 'Bulgarian split squat',
    exercise_t2a_db_bench  TEXT NOT NULL DEFAULT 'DB bench press',
    exercise_t2a_db_ohp    TEXT NOT NULL DEFAULT 'DB OHP seated',
    exercise_t3a_squat     TEXT NOT NULL DEFAULT 'Nordic curl negatives',
    exercise_t3b_squat     TEXT NOT NULL DEFAULT 'Sissy squat',
    exercise_t3a_bench     TEXT NOT NULL DEFAULT 'Cable tricep pushdown',
    exercise_t3b_bench     TEXT NOT NULL DEFAULT 'DB curl',
    exercise_t3a_deadlift  TEXT NOT NULL DEFAULT 'Cable lat raise',
    exercise_t3b_deadlift  TEXT NOT NULL DEFAULT 'DB curl',
    exercise_t3a_ohp       TEXT NOT NULL DEFAULT 'Face pull',
    exercise_t3b_ohp       TEXT NOT NULL DEFAULT 'Sissy squat',
    -- T2b: empty string default — no predefined exercise, user sets at block creation (D-06)
    exercise_t2b_squat     TEXT NOT NULL DEFAULT '',
    exercise_t2b_bench     TEXT NOT NULL DEFAULT '',
    exercise_t2b_deadlift  TEXT NOT NULL DEFAULT '',
    exercise_t2b_ohp       TEXT NOT NULL DEFAULT '',
    -- T3C: NULL default — absent until user adds in-workout (D-13, D-17)
    exercise_t3c_squat     TEXT DEFAULT NULL,
    exercise_t3c_bench     TEXT DEFAULT NULL,
    exercise_t3c_deadlift  TEXT DEFAULT NULL,
    exercise_t3c_ohp       TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS workouts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id         INTEGER NOT NULL REFERENCES blocks(id),
    logged_at        TEXT NOT NULL,
    week             INTEGER NOT NULL,
    day              INTEGER NOT NULL,
    lift             TEXT NOT NULL,
    notes            TEXT,
    duration_seconds INTEGER,
    session_rpe      INTEGER
);

CREATE INDEX IF NOT EXISTS idx_workouts_block_week_day
    ON workouts(block_id, week, day);

CREATE TABLE IF NOT EXISTS t1_sets (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id      INTEGER NOT NULL REFERENCES workouts(id),
    set_type        TEXT NOT NULL,
    set_number      INTEGER NOT NULL,
    weight          REAL NOT NULL,
    reps_target     INTEGER,
    reps_actual     INTEGER NOT NULL,
    is_amrap        INTEGER NOT NULL DEFAULT 0,
    drop_set_basis  TEXT
);

CREATE INDEX IF NOT EXISTS idx_t1_sets_workout
    ON t1_sets(workout_id);

CREATE TABLE IF NOT EXISTS t2a_sets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id  INTEGER NOT NULL REFERENCES workouts(id),
    exercise    TEXT NOT NULL,
    tm_used     REAL NOT NULL,
    pct_used    REAL NOT NULL,
    weight      REAL NOT NULL,
    reps_target INTEGER NOT NULL,
    reps_actual INTEGER NOT NULL,
    completed   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS t3_sets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id  INTEGER NOT NULL REFERENCES workouts(id),
    exercise    TEXT NOT NULL,
    set_type    TEXT NOT NULL,
    set_number  INTEGER NOT NULL,
    weight      REAL,
    reps_actual INTEGER,
    quality     TEXT
);

CREATE TABLE IF NOT EXISTS rep_maxes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id    INTEGER NOT NULL REFERENCES blocks(id),
    lift        TEXT NOT NULL,
    reps        INTEGER NOT NULL,
    weight      REAL NOT NULL,
    logged_at   TEXT NOT NULL,
    workout_id  INTEGER NOT NULL REFERENCES workouts(id),
    is_alltime  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_rep_maxes_lift_reps
    ON rep_maxes(lift, reps, is_alltime);

CREATE INDEX IF NOT EXISTS idx_rep_maxes_block
    ON rep_maxes(block_id, lift, reps);

CREATE TABLE IF NOT EXISTS custom_exercises (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    slot       TEXT NOT NULL,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(slot, name)
);

CREATE INDEX IF NOT EXISTS idx_custom_exercises_slot
    ON custom_exercises(slot);
