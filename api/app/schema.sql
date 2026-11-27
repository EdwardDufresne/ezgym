-- ezgym v2 schema, user_version 2 (ADR 0002: append-only event log). Applied by app.db.init_db() when
-- PRAGMA user_version = 0; any other version than 2 fails loudly (there is no migration: no real data existed
-- before this version).
-- Rationale and invariants: docs/decisions/0002-append-only-event-log.md, docs/api-v2.md.
-- Every connection must run PRAGMA foreign_keys = ON (SQLite does not persist it).

-- ---------------------------------------------------------------------------------------------------------
-- The record of truth. Rows are only ever inserted: the triggers below make UPDATE and DELETE fail.
-- `ord` is the arrival order (the sync cursor); `id` is the client UUID, so a replay is a no-op.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE events (
    ord          INTEGER PRIMARY KEY AUTOINCREMENT,
    id           TEXT NOT NULL UNIQUE,
    type         TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    device_time  TEXT NOT NULL,       -- when it happened on the device (UTC, ISO-8601 with milliseconds, Z)
    received_at  TEXT NOT NULL,       -- when the server stored it (UTC, ISO-8601, Z)
    program_id   TEXT,
    session_id   TEXT
);
CREATE INDEX idx_events_session ON events (session_id, device_time);
CREATE INDEX idx_events_time ON events (device_time, id);

CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN
    SELECT RAISE(ABORT, 'events are append-only: UPDATE is not allowed');
END;

CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN
    SELECT RAISE(ABORT, 'events are append-only: DELETE is not allowed');
END;

-- ---------------------------------------------------------------------------------------------------------
-- Everything below is a PROJECTION of `events`: a cache that app.events.store.rebuild_projection() rewrites
-- completely (DELETE + INSERT) after every ingest. Never write to these tables from anywhere else. A rebuild
-- from the log reproduces every row exactly (property-tested), so they can always be thrown away.
-- ---------------------------------------------------------------------------------------------------------

-- One row per session ever started (deleted ones keep deleted = 1 so they can be listed and restored).
-- seq is the 0-based program position, frozen when the session starts.
CREATE TABLE sessions (
    id          TEXT PRIMARY KEY,
    seq         INTEGER NOT NULL CHECK (seq >= 0),
    session_key TEXT NOT NULL,
    program_id  TEXT NOT NULL,
    macro_cycle INTEGER NOT NULL,
    block_key   TEXT NOT NULL,
    wave        INTEGER NOT NULL CHECK (wave >= 0),
    started_at  TEXT NOT NULL,
    ended_at    TEXT,
    ended       INTEGER NOT NULL DEFAULT 0 CHECK (ended IN (0, 1)),
    ended_early INTEGER NOT NULL DEFAULT 0 CHECK (ended_early IN (0, 1)),
    minimum     INTEGER NOT NULL DEFAULT 0 CHECK (minimum IN (0, 1)),
    note        TEXT,
    deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    deleted_at  TEXT,
    tms_json      TEXT NOT NULL,      -- TMs in force when the session started
    settings_json TEXT NOT NULL       -- settings in force when the session started (plates, increments, ...)
);
CREATE INDEX idx_sessions_seq ON sessions (seq);

-- One row per slot that has a logged value or a skip. Unlogged sets have no row.
CREATE TABLE set_logs (
    session_id        TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    slot              TEXT NOT NULL,
    exercise          TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('bar', 'warmup', 'work', 'amrap', 'supplemental', 'accessory')),
    n                 INTEGER NOT NULL CHECK (n >= 1),
    ord               INTEGER NOT NULL CHECK (ord >= 0),
    pct               INTEGER,
    tm                REAL,
    prescribed_weight REAL,
    weight            REAL,
    reps              INTEGER,
    amrap             INTEGER NOT NULL DEFAULT 0 CHECK (amrap IN (0, 1)),
    calibration       INTEGER NOT NULL DEFAULT 0 CHECK (calibration IN (0, 1)),
    skipped           INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0, 1)),
    skip_reason       TEXT,
    logged_at         TEXT NOT NULL,
    PRIMARY KEY (session_id, slot)
);

-- Extra sets that are not part of the prescription (counted nowhere, kept for the record).
CREATE TABLE aux_sets (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    aux_id     TEXT NOT NULL,
    exercise   TEXT NOT NULL,
    weight     REAL,
    reps       INTEGER NOT NULL,
    note       TEXT,
    added_at   TEXT NOT NULL,
    PRIMARY KEY (session_id, aux_id)
);

-- Accessory swaps and accessories added to one session.
CREATE TABLE session_accessories (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    key        TEXT NOT NULL,
    name       TEXT NOT NULL,
    added      INTEGER NOT NULL DEFAULT 0 CHECK (added IN (0, 1)),
    sets       INTEGER,
    reps       INTEGER,
    reps_max   INTEGER,
    per_side   INTEGER NOT NULL DEFAULT 0 CHECK (per_side IN (0, 1)),
    PRIMARY KEY (session_id, key)
);

-- Server-derived TM suggestions. id = "<reason>:<lift>:<trigger session id>", so it is stable across rebuilds.
CREATE TABLE tm_proposals (
    id              TEXT PRIMARY KEY,
    lift            TEXT NOT NULL,
    current_tm      REAL NOT NULL,
    proposed_tm     REAL NOT NULL,
    reason          TEXT NOT NULL CHECK (reason IN ('calibration', 'cycle_end', 'tm_test_fail')),
    trigger_seq     INTEGER NOT NULL CHECK (trigger_seq >= 0),
    trigger_session TEXT NOT NULL,
    detail_json     TEXT NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'held', 'superseded')),
    created_at      TEXT NOT NULL,
    decided_at      TEXT,
    applied_tm      REAL,
    decision_event  TEXT
);

-- TM history: the initial TMs plus one row per accepted decision, in decision order (idx). The TM in force for a
-- session is the latest row of the lift decided before the session started; effective_from_seq is that session's seq.
CREATE TABLE tm_history (
    idx                INTEGER PRIMARY KEY,
    lift               TEXT NOT NULL,
    tm                 REAL NOT NULL CHECK (tm > 0),
    effective_from_seq INTEGER NOT NULL CHECK (effective_from_seq >= 0),
    set_at             TEXT,
    source             TEXT NOT NULL CHECK (source IN ('initial', 'accepted', 'manual')),
    proposal_id        TEXT
);
CREATE INDEX idx_tm_history_lift ON tm_history (lift, idx);

-- Rest and accessory suggestions the user accepted or kept.
CREATE TABLE suggestion_decisions (
    event_id      TEXT PRIMARY KEY,
    suggestion_id TEXT NOT NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('rest', 'accessory')),
    decision      TEXT NOT NULL CHECK (decision IN ('accept', 'keep')),
    applied_json  TEXT,
    decided_at    TEXT NOT NULL
);

-- Current settings (defaults overlaid with settings_changed events).
CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
);

-- Events that were accepted into the log but changed nothing (unknown slot or session at projection time).
CREATE TABLE ignored_events (
    event_id TEXT PRIMARY KEY,
    reason   TEXT NOT NULL
);

PRAGMA user_version = 2;
