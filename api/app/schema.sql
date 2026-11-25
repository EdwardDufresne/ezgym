-- ezgym v2 schema, user_version 1. Applied by app.db.init_db() when PRAGMA user_version = 0.
-- Rationale and invariants: docs/plan-sprint1.md section 6.2.
-- Every connection must run PRAGMA foreign_keys = ON (SQLite does not persist it).

-- One row per client write. Replays return response_json unchanged (idempotency by client UUID).
CREATE TABLE client_writes (
    client_uuid   TEXT PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('session', 'tm_decision')),
    status_code   INTEGER NOT NULL,
    response_json TEXT NOT NULL,
    received_at   TEXT NOT NULL
);

-- One row per completed session. seq is the 0-based program position (= completed count at insert).
CREATE TABLE sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    client_uuid  TEXT NOT NULL UNIQUE,
    seq          INTEGER NOT NULL UNIQUE CHECK (seq >= 0),
    session_key  TEXT NOT NULL,
    macro_cycle  INTEGER NOT NULL,
    block_key    TEXT NOT NULL,
    wave         INTEGER NOT NULL CHECK (wave >= 0),
    performed_at TEXT NOT NULL,
    received_at  TEXT NOT NULL,
    minimum      INTEGER NOT NULL DEFAULT 0 CHECK (minimum IN (0, 1)),
    note         TEXT
);

-- One row per logged set (main lifts and accessories). Unlogged sets have no row.
CREATE TABLE set_logs (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id        INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    slot              TEXT NOT NULL,
    exercise          TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('bar', 'warmup', 'work', 'amrap', 'supplemental', 'accessory')),
    n                 INTEGER NOT NULL CHECK (n >= 1),
    ord               INTEGER NOT NULL CHECK (ord >= 0),
    pct               INTEGER,
    tm                REAL,
    prescribed_weight REAL,
    weight            REAL,
    reps              INTEGER NOT NULL CHECK (reps >= 0),
    amrap             INTEGER NOT NULL DEFAULT 0 CHECK (amrap IN (0, 1)),
    calibration       INTEGER NOT NULL DEFAULT 0 CHECK (calibration IN (0, 1)),
    UNIQUE (session_id, slot)
);
CREATE INDEX idx_set_logs_session ON set_logs (session_id, ord);

-- Server-derived TM suggestions awaiting Accept or Hold.
CREATE TABLE tm_proposals (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    lift        TEXT NOT NULL,
    current_tm  REAL NOT NULL,
    proposed_tm REAL NOT NULL,
    reason      TEXT NOT NULL CHECK (reason IN ('calibration', 'cycle_end', 'tm_test_fail')),
    trigger_seq INTEGER NOT NULL CHECK (trigger_seq >= 0),
    detail_json TEXT NOT NULL DEFAULT '{}',
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'held', 'superseded')),
    created_at  TEXT NOT NULL,
    decided_at  TEXT,
    UNIQUE (lift, reason, trigger_seq)
);

-- Append-only TM history. The TM in force for a session is the latest row with effective_from_seq <= seq.
CREATE TABLE tm_history (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    lift               TEXT NOT NULL,
    tm                 REAL NOT NULL CHECK (tm > 0),
    effective_from_seq INTEGER NOT NULL CHECK (effective_from_seq >= 0),
    set_at             TEXT NOT NULL,
    source             TEXT NOT NULL CHECK (source IN ('initial', 'accepted', 'manual')),
    proposal_id        INTEGER REFERENCES tm_proposals(id)
);
CREATE INDEX idx_tm_history_lift ON tm_history (lift, effective_from_seq, id);

PRAGMA user_version = 1;
