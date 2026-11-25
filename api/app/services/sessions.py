"""Idempotent session logging (chunk 3).

log_session() validates a completed session against the prescription for its position, stores it, derives
TM proposals and records the response under the client UUID so replays return the same body.
"""
import json
import sqlite3
from datetime import datetime

from ..db import transaction
from ..program.config_types import ProgramConfig
from ..program.position import position_for
from ..program.prescription import SessionPrescription, prescribe_session
from ..program.progression import derive_proposals, top_set_results
from ..schemas import SessionLogIn
from ..timeutil import iso_z
from .errors import ApiError, Outcome
from .proposals import insert_proposals
from .state import completed_count, current_tms

__all__ = ["ApiError", "Outcome", "log_session"]


def _slot_table(rx: SessionPrescription) -> dict[str, dict]:
    """slot -> the columns set_logs derives from the prescription (not from the client)."""
    table, ord_ = {}, 0
    for lp in rx.lifts:
        for s in lp.sets:
            table[s.slot] = {"exercise": s.lift, "kind": s.kind, "n": s.n, "ord": ord_, "pct": s.pct, "tm": lp.tm,
                             "amrap": s.amrap, "calibration": s.calibration}
            ord_ += 1
    for a in rx.accessories:
        for i, slot in enumerate(a.slots, start=1):
            table[slot] = {"exercise": a.key, "kind": "accessory", "n": i, "ord": ord_, "pct": None, "tm": None,
                           "amrap": False, "calibration": False}
            ord_ += 1
    return table


def _check_slots(data: SessionLogIn, table: dict[str, dict]) -> None:
    for s in data.sets:
        if s.slot not in table:
            raise ApiError(422, "unknown_slot", f"slot {s.slot!r} is not part of this session", slot=s.slot)
    seen: set[str] = set()
    for s in data.sets:
        if s.slot in seen:
            raise ApiError(422, "duplicate_slot", f"slot {s.slot!r} appears more than once", slot=s.slot)
        seen.add(s.slot)


def _replay(conn: sqlite3.Connection, uuid: str) -> Outcome | None:
    row = conn.execute("SELECT kind, response_json FROM client_writes WHERE client_uuid = ?", (uuid,)).fetchone()
    if row is None:
        return None
    if row["kind"] != "session":
        raise ApiError(409, "uuid_reuse", "client_uuid was already used for a different write")
    return Outcome(200, {**json.loads(row["response_json"]), "duplicate": True})


def log_session(conn: sqlite3.Connection, program: ProgramConfig, data: SessionLogIn, *, now: datetime) -> Outcome:
    """Log a completed session, once per `client_uuid` (one BEGIN IMMEDIATE transaction).

    A repeated uuid returns the stored response with `duplicate` true and status 200, whatever the new
    body says. Otherwise `seq` (default: the next position) must be exactly the completed count:
    409 seq_conflict if already logged, 409 seq_gap (with expected_seq) if it skips ahead, so an
    out-of-order replay is refused and can be retried once its predecessors land. Further errors:
    422 session_mismatch, unknown_slot, duplicate_slot. Unlogged slots are fine; weights are lb.
    Proposals are derived from the logs, never sent by the client.

    A replay body is the stored original, so `new_proposals[].status` can be stale; clients re-GET /tm-proposals.
    """
    uuid = str(data.client_uuid)
    with transaction(conn):
        if (replay := _replay(conn, uuid)) is not None:
            return replay
        expected = completed_count(conn)
        seq = expected if data.seq is None else data.seq
        if seq < expected:
            raise ApiError(409, "seq_conflict", f"session {seq} is already logged", expected_seq=expected)
        if seq > expected:
            raise ApiError(409, "seq_gap", f"session {expected} has not been logged yet", expected_seq=expected)
        position = position_for(program, seq)
        if data.session_key != position.session_key:
            raise ApiError(422, "session_mismatch",
                           f"session {seq} is {position.session_key}, not {data.session_key}",
                           expected_session_key=position.session_key)
        tms = current_tms(conn, program, as_of_seq=seq)
        rx = prescribe_session(program, tms, position)
        table = _slot_table(rx)
        _check_slots(data, table)

        stamp = iso_z(now)
        cur = conn.execute(
            "INSERT INTO sessions (client_uuid, seq, session_key, macro_cycle, block_key, wave, performed_at, "
            "received_at, minimum, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (uuid, seq, position.session_key, position.macro_cycle, position.block_key, position.wave,
             iso_z(data.performed_at), stamp, int(data.minimum), data.note))
        session_id = cur.lastrowid
        logged: dict[str, tuple[float, int]] = {}
        for s in data.sets:
            t = table[s.slot]
            conn.execute(
                "INSERT INTO set_logs (session_id, slot, exercise, kind, n, ord, pct, tm, prescribed_weight, weight, "
                "reps, amrap, calibration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (session_id, s.slot, t["exercise"], t["kind"], t["n"], t["ord"], t["pct"], t["tm"],
                 s.prescribed_weight, s.weight, s.reps, int(t["amrap"]), int(t["calibration"])))
            if s.weight and t["kind"] != "accessory":   # weight 0 is junk for a barbell lift
                logged[s.slot] = (s.weight, s.reps)

        derived = derive_proposals(program, position, tms, top_set_results(rx, logged))
        new = insert_proposals(conn, derived, now=now)
        nxt = position_for(program, seq + 1)
        body = {"duplicate": False,
                "session": {"id": session_id, "seq": seq, "session_key": position.session_key, "client_uuid": uuid,
                            "performed_at": iso_z(data.performed_at), "minimum": data.minimum,
                            "sets_logged": len(data.sets)},
                "new_proposals": new, "next": {"seq": nxt.seq, "session_key": nxt.session_key}}
        conn.execute("INSERT INTO client_writes (client_uuid, kind, status_code, response_json, received_at) "
                     "VALUES (?, 'session', 201, ?, ?)", (uuid, json.dumps(body), stamp))
    return Outcome(201, body)
