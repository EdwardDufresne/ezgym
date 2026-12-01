"""SQLite side of the event log: load, rebuild the projection tables, and ingest batches (ADR 0002).

ingest() is the ONLY write path of the API. One BEGIN IMMEDIATE transaction per batch: every event is validated
against the projection of the log so far (including earlier events of the same batch), accepted events are
appended, and the projection tables are rewritten from the whole log.
"""
import json
import re
import sqlite3
from dataclasses import dataclass, field
from datetime import datetime
from fractions import Fraction
from typing import Any

from pydantic import ValidationError

from ..db import transaction
from ..program.config_types import ProgramConfig
from ..program.position import position_for
from ..program.rounding import to_fraction
from ..timeutil import iso_z
from .models import device_time, parse_event
from .projection import Ev, Projection, project

PROJECTION_TABLES = ("set_logs", "aux_sets", "session_accessories", "suggestion_decisions", "tm_proposals",
                     "tm_history", "settings", "ignored_events", "sessions")      # children before sessions
MAX_BATCH = 500
MANUAL_TM_MAX_DEVIATION_PCT = 25


def load_events(conn: sqlite3.Connection) -> list[Ev]:
    return [Ev(r["id"], r["type"], r["device_time"], r["program_id"], r["session_id"], json.loads(r["payload_json"]), r["ord"])
            for r in conn.execute("SELECT * FROM events ORDER BY ord")]


def write_projection(conn: sqlite3.Connection, proj: Projection) -> None:
    """Replace every projection table with the rows of `proj` (inside the caller's transaction)."""
    for table in PROJECTION_TABLES:
        conn.execute(f"DELETE FROM {table}")
    for table in reversed(PROJECTION_TABLES):
        for row in proj.rows[table]:
            cols = list(row)
            conn.execute(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                         [row[c] for c in cols])


def rebuild_projection(conn: sqlite3.Connection, program: ProgramConfig) -> Projection:
    """Rebuild the cache tables from the log alone. Idempotent; runs in its own transaction when called bare."""
    def run() -> Projection:
        proj = project(load_events(conn), program)
        write_projection(conn, proj)
        return proj
    if conn.in_transaction:
        return run()
    with transaction(conn):
        return run()


def snapshot_tables(conn: sqlite3.Connection) -> dict[str, list[tuple]]:
    """Every projection table as sorted tuples (for equality checks in tests and /export)."""
    out = {}
    for table in PROJECTION_TABLES:
        out[table] = sorted(tuple(r) for r in conn.execute(f"SELECT * FROM {table}"))
    return out


# ------------------------------------------------------------------------------------------------ ingest

class Refuse(Exception):
    """An event cannot be accepted: `status` is 'rejected' (permanent) or 'retry' (may succeed later)."""

    def __init__(self, status: str, code: str, message: str, **extra):
        super().__init__(f"{status} {code}: {message}")
        self.status, self.code, self.message, self.extra = status, code, message, extra


def _reject(code: str, msg: str, **extra) -> Refuse:
    return Refuse("rejected", code, msg, **extra)


def _retry(code: str, msg: str, **extra) -> Refuse:
    return Refuse("retry", code, msg, **extra)


@dataclass
class IngestResult:
    results: list[dict]
    cursor: int
    counts: dict[str, int] = field(default_factory=dict)


def _validate_tm(program: ProgramConfig, lift: str, tm: float) -> None:
    step = to_fraction(program.lifts[lift].step)
    if tm <= 0 or to_fraction(tm) % step != Fraction(0):
        raise _reject("bad_tm", f"tm must be a positive multiple of {program.lifts[lift].step} for {lift}")
    if tm < program.plates.bar:
        raise _reject("bad_tm", f"tm must be at least the {program.plates.bar:g} lb bar", min_tm=program.plates.bar)


def _check_settings(program: ProgramConfig, ch: dict) -> None:
    if "program" in ch:
        if ch["program"] not in program.all_programs:
            raise _reject("unknown_program", f"no program file {ch['program']!r}", options=sorted(program.all_programs))
        program = program.all_programs[ch["program"]]          # the rest of this change is checked against the new program
    for lift in ch.get("increments", {}):
        if lift not in program.lifts:
            raise _reject("unknown_lift", f"unknown lift {lift!r} in increments")
    for key in ch.get("rest_targets", {}):
        if ":" in key and key.split(":")[0] not in program.lifts:
            raise _reject("unknown_lift", f"unknown lift {key.split(':')[0]!r} in rest_targets")
    allowed = {a.key: {a.name, *a.alternatives, *program.swap_names} for t in program.sessions.values() for a in t.accessories}
    for key, name in ch.get("default_accessories", {}).items():
        if key not in allowed:
            raise _reject("unknown_accessory", f"unknown accessory {key!r}")
        if name is not None and name not in allowed[key]:
            raise _reject("unknown_alternative", f"{name!r} is not the name or an alternative of {key}",
                          options=sorted(allowed[key]))


def _need_session(proj: Projection, sid: str) -> dict:
    row = proj.sessions.get(sid)
    if row is None:
        raise _retry("unknown_session", f"session {sid} has not been started (yet)")
    return row


def validate_semantics(proj: Projection, program: ProgramConfig, ev, payload: dict) -> tuple[dict, dict | None]:
    """Check one parsed event against the projection; returns (payload to store, warning or None). Raises Refuse.

    A session whose seq is already used by a live session is ACCEPTED with a `seq_taken` warning, never rejected: the
    log records facts, and whether session N really exists twice (a second device, a delete whose event is still on its
    way) must not depend on arrival order. Both sessions are projected; the user deletes one."""
    t = ev.type
    sid = str(ev.session_id) if ev.session_id else None
    if ev.program_id is not None and ev.program_id not in program.all_programs:
        raise _reject("wrong_program", f"this server has no program {ev.program_id!r} (it has {', '.join(program.all_programs)})")
    base, program = program, program.resolve(proj.settings.get("program"))      # the program in force right now
    if t == "session_started":
        if sid in proj.sessions:
            raise _reject("session_exists", f"session {sid} was already started")
        if payload["session_key"] not in program.session_order:
            raise _reject("unknown_session_key", f"session_key {payload['session_key']!r} is not a session of this "
                          f"program ({', '.join(program.session_order)})", session_keys=list(program.session_order))
        seq, expected = payload["seq"], proj.next_seq
        if seq > expected and not any(r["seq"] == seq - 1 for r in proj.sessions.values()):    # deleted ones count: a
            raise _retry("seq_gap", f"session {expected} has not been started yet: retry once it has", expected_seq=expected)
        pos = position_for(program, seq)
        if payload["session_key"] != pos.session_key:
            raise _reject("session_mismatch", f"session {seq} is {pos.session_key}, not {payload['session_key']}",
                          expected_session_key=pos.session_key)
        if seq < expected and any(r["seq"] == seq and not r["deleted"] for r in proj.sessions.values()):
            return payload, {"code": "seq_taken", "message": f"session {seq} already exists: both are kept, delete one in History"}
        return payload, None
    if t in ("tm_proposal_decided", "suggestion_decided", "settings_changed"):
        return _validate_global(proj, program, t, payload, device_time(ev.at)), None
    row = _need_session(proj, sid)
    if t in ("set_logged", "set_corrected", "set_skipped", "set_unskipped", "set_cleared"):
        if payload["slot"] not in proj.slots[sid]:
            if payload["slot"].startswith("added:"):
                raise _retry("unknown_slot", f"slot {payload['slot']!r} is not known yet (accessory_added pending?)")
            raise _reject("unknown_slot", f"slot {payload['slot']!r} is not part of this session", slot=payload["slot"])
    elif t == "aux_set_added":
        if payload["aux_id"] in proj.all_aux_ids[sid]:
            raise _reject("aux_exists", f"aux set {payload['aux_id']} already exists")
    elif t in ("aux_set_deleted", "aux_set_corrected"):
        if payload["aux_id"] not in proj.all_aux_ids[sid]:
            raise _retry("unknown_aux_set", f"aux set {payload['aux_id']} is not known yet")
    elif t == "accessory_swapped":
        program = base.resolve(row["program_id"])          # the session keeps the program it was started on
        template = {a.key: a for a in program.sessions[row["session_key"]].accessories}
        key = payload["accessory"]
        if key in template:
            names = {template[key].name, *template[key].alternatives, *program.swap_names}
            if payload["to"] not in names:
                raise _reject("unknown_alternative", f"{payload['to']!r} is not an alternative of {key}", options=sorted(names))
        elif key not in proj.accessory_keys[sid]:
            # an added accessory whose accessory_added has not arrived yet (arrival order): wait, like an unknown 'added:' slot.
            # Another session's template key (chin_up in A) can never become valid here, so that stays a permanent rejection.
            elsewhere = any(a.key == key for t in program.sessions.values() for a in t.accessories)
            if not elsewhere and re.fullmatch(r"[a-z0-9_]{1,32}", key):
                raise _retry("unknown_accessory", f"accessory {key!r} is not known yet (accessory_added pending?)")
            raise _reject("unknown_accessory", f"{key!r} is not an accessory of this session")
    elif t == "accessory_added":
        key = payload["key"]
        program = base.resolve(row["program_id"])
        if key in proj.accessory_keys[sid] or any(a.key == key for a in program.sessions[row["session_key"]].accessories):
            raise _reject("accessory_exists", f"accessory {key!r} already exists in this session")
    elif t == "session_restored":
        if row["deleted"] and any(r["seq"] == row["seq"] and not r["deleted"] and r["id"] != sid
                                  for r in proj.sessions.values()):
            return payload, {"code": "seq_taken", "message": f"session {row['seq']} was started again after this one was "
                                                             f"deleted: both are live now, delete one in History"}
    return payload, None


def _validate_global(proj: Projection, program: ProgramConfig, t: str, payload: dict, at: str) -> dict:
    if t == "settings_changed":
        _check_settings(program, payload["changes"])
        return payload
    if t == "suggestion_decided":
        if payload.get("apply"):
            _check_settings(program, payload["apply"])
        return payload
    prop = proj.proposals.get(payload["proposal"])
    if prop is None:
        # The key is "<reason>:<lift>:<session id>". A decision is a fact that happened on the device, so it is kept
        # even when its proposal has since vanished (session deleted, top set corrected); it only waits (retry) while
        # the proposal may still appear because its session has not arrived or has not ended yet.
        parts = payload["proposal"].split(":")
        if len(parts) != 3 or parts[1] not in program.lifts:
            raise _reject("bad_proposal_id", f"{payload['proposal']!r} is not a proposal id (reason:lift:session)")
        row = proj.sessions.get(parts[2])
        if row is None or (not row["ended"] and not row["deleted"]):
            raise _retry("unknown_proposal", f"proposal {payload['proposal']!r} does not exist (yet)")
        prop = {"id": payload["proposal"], "lift": parts[1], "proposed_tm": payload.get("proposed_tm") or payload.get("tm"),
                "status": "gone"}
    wanted = "accepted" if payload["decision"] == "accept" else "held"
    if prop["status"] in ("accepted", "held") and prop["status"] != wanted:
        raise _reject("already_decided", f"proposal {prop['id']} is already {prop['status']}", proposal_status=prop["status"])
    if wanted == "accepted" and prop["status"] == "accepted" and prop.get("applied_tm") is not None \
            and float(payload["tm"]) != float(prop["applied_tm"]):
        raise _reject("already_decided", f"proposal {prop['id']} was already accepted at {prop['applied_tm']:g}: a second "
                      f"accept with a different TM would be ignored", proposal_status="accepted", applied_tm=prop["applied_tm"])
    if prop["status"] == "superseded":
        # A decision made before the newer proposal existed is a late-arriving fact and is kept; one made after it is stale.
        newer = [p["created_at"] for p in proj.proposals.values()
                 if p["lift"] == prop["lift"] and (p["trigger_seq"], p["created_at"]) > (prop["trigger_seq"], prop["created_at"])]
        if newer and min(newer) < at:
            raise _reject("already_decided", f"proposal {prop['id']} is already superseded", proposal_status="superseded")
    if wanted == "accepted":
        applied = float(payload["tm"])
        _validate_tm(program, prop["lift"], applied)
        manual = (payload.get("proposed_tm") or prop["proposed_tm"]) != applied
        if manual and not payload.get("confirm"):
            current = proj.tms[prop["lift"]]
            if abs(to_fraction(applied) - to_fraction(current)) > to_fraction(current) * Fraction(MANUAL_TM_MAX_DEVIATION_PCT, 100):
                raise _reject("tm_needs_confirm",
                              f"{applied:g} is more than {MANUAL_TM_MAX_DEVIATION_PCT}% from the current {prop['lift']} TM of "
                              f"{current:g}: resend with confirm=true if it is intended",
                              current_tm=current, requested_tm=applied, max_deviation_pct=MANUAL_TM_MAX_DEVIATION_PCT)
    return payload


def _error_text(exc: Exception) -> str:
    if isinstance(exc, ValidationError):
        return "; ".join(f"{'.'.join(str(x) for x in e['loc'])}: {e['msg']}" for e in exc.errors()[:5])
    return str(exc)


def ingest(conn: sqlite3.Connection, program: ProgramConfig, raw_events: list[Any], *, now: datetime) -> IngestResult:
    """Validate and append a batch. Per event: accepted | duplicate | rejected | retry (see docs/api-v2.md).

    'retry' events are re-tried inside the batch after the others (so an out-of-order batch still lands) and are
    never stored: the client keeps them queued. Everything is one transaction; the projection is rebuilt once.
    """
    stamp = iso_z(now)
    parsed: list[tuple[Any, dict] | None] = []
    results: list[dict | None] = [None] * len(raw_events)
    for i, raw in enumerate(raw_events):
        try:
            parsed.append(parse_event(raw))
        except (ValidationError, ValueError) as exc:
            parsed.append(None)
            rid = raw.get("id") if isinstance(raw, dict) else None
            results[i] = {"id": str(rid) if rid else None, "status": "rejected", "code": "invalid_event",
                          "message": _error_text(exc)}
    with transaction(conn):
        events = load_events(conn)
        by_id = {e.id: e for e in events}
        proj = project(events, program)
        stored: list[Ev] = []
        pending = [i for i, p in enumerate(parsed) if p is not None]
        while pending:
            retry_next, progress = [], False
            for i in pending:
                ev, payload = parsed[i]
                eid = str(ev.id)
                base = {"id": eid}
                sid = str(ev.session_id) if ev.session_id else None
                existing = by_id.get(eid)
                if existing is not None:
                    same = (existing.type == ev.type and existing.session_id == sid
                            and existing.payload == payload)
                    results[i] = base | ({"status": "duplicate"} if same else
                                         {"status": "rejected", "code": "uuid_reuse",
                                          "message": "this id was already used for a different event"})
                    continue
                try:
                    stored_payload, warning = validate_semantics(proj, program, ev, payload)
                except Refuse as r:
                    results[i] = base | {"status": r.status, "code": r.code, "message": r.message, **r.extra}
                    if r.status == "retry":
                        retry_next.append(i)
                    continue
                new = Ev(eid, ev.type, device_time(ev.at), ev.program_id, sid, stored_payload, 0)
                events.append(new)
                by_id[eid] = new
                stored.append(new)
                proj = project(events, program)
                results[i] = base | {"status": "accepted"} | ({"warning": warning} if warning else {})
                progress = True
            pending = retry_next if progress else []
        for e in stored:
            conn.execute("INSERT INTO events (id, type, payload_json, device_time, received_at, program_id, session_id) "
                         "VALUES (?, ?, ?, ?, ?, ?, ?)",
                         (e.id, e.type, json.dumps(e.payload, sort_keys=True, separators=(",", ":")), e.at, stamp,
                          e.program_id, e.session_id))
        write_projection(conn, proj)
        cursor = conn.execute("SELECT COALESCE(MAX(ord), 0) FROM events").fetchone()[0]
    counts = {k: 0 for k in ("accepted", "duplicate", "rejected", "retry")}
    for r in results:
        counts[r["status"]] += 1
    return IngestResult(results, cursor, counts)
