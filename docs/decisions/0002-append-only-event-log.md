# 0002: Append-only event log as the record of truth

Date: 2026-11-26 · Status: accepted (Edward, chat 2026-11-26), implemented in the API on branch `sprint2/app` (schema version 2; see [api-v2.md](../api-v2.md))

## Context
Logging happens offline on the phone and syncs later, sometimes more than once (client UUIDs make replays idempotent). History sessions can be corrected with steppers or deleted, and those corrections feed TM decisions. The sprint 1 schema (`api/app/schema.sql`) stores current state: `set_logs`, `sessions`, `tm_history`, with `tm_proposals` updated in place (`status`, `decided_at`). A mistaken History edit, a bad delete or a buggy sync would overwrite the only copy, and nightly backups only help up to the last snapshot.

## Decision
Every change the client or server makes is written as an immutable event, and nothing is ever updated or deleted in place:
- set logged, set corrected, set skipped, session started / ended / deleted, note saved
- TM proposal created / accepted / held, accessory or rest suggestion accepted / kept
- settings changed (plate inventory, rest targets, increments, defaults, program switch)

Each event carries the client UUID, the time it happened on the device, the time the server received it, and the program it belongs to. Current state (sessions, sets, TMs, settings, program position, proposals) is a projection built from the events. It may be cached in tables, but it can always be rebuilt from the log. Deleting a session is a `session_deleted` event. Undoing it is a `session_restored` event, so every edit and delete can be reversed.

## Consequences
- Corrections and deletes are reversible, and an audit of "why is my TM 250" is a walk through the log.
- The sprint 1 tables become projections. `tm_proposals` stops being derived-and-updated in place: statuses are computed from the log. No migration was needed: no real data existed, and an old (version 1) database fails loudly at startup.
- Projections must be deterministic and tested: rebuilding from the log must reproduce the cached state exactly (property test).
- The log only grows. At a few hundred events per session it stays small for years; no compaction is planned.
- Backups (nightly SQLite snapshot + restic B2) now protect a log, so restoring an older snapshot loses only events after it. The phone does NOT re-send them: it deletes each event from its outbox as soon as the server accepts it and keeps no journal. After a restore, events newer than the snapshot exist nowhere, and anything queued that depends on them (the next `session_started`, sets of a lost session, History corrections to it) is answered `retry` (`seq_gap`, `unknown_session`) forever; the "not synced" banner stays. Until the phone keeps a journal of accepted events and re-pushes it when the server's cursor is lower than the last one it saw, a restore means redoing the lost sessions by hand (clear the stuck queue, log them again from History). Nightly snapshots keep that to at most a day of events.
