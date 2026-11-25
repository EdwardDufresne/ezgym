"""TM proposals (chunk 3): store derived proposals, list them, Accept or Hold.

At most one proposal per lift is `pending`: inserting a new one supersedes the lift's older pending one.
Accepting appends a tm_history row effective from the next unlogged session; history is never rewritten.
"""
import json
import sqlite3
from datetime import datetime
from fractions import Fraction

from ..db import transaction
from ..program.config_types import ProgramConfig
from ..program.progression import TmProposal
from ..program.rounding import to_fraction
from ..schemas import DecisionIn
from ..timeutil import iso_z
from .errors import ApiError, Outcome

STATUSES = ("pending", "accepted", "held", "superseded")


def proposal_dict(row: sqlite3.Row) -> dict:
    """JSON form of a tm_proposals row."""
    return {"id": row["id"], "lift": row["lift"], "current_tm": float(row["current_tm"]),
            "proposed_tm": float(row["proposed_tm"]), "reason": row["reason"], "trigger_seq": row["trigger_seq"],
            "detail": json.loads(row["detail_json"]), "status": row["status"], "created_at": row["created_at"],
            "decided_at": row["decided_at"]}


def insert_proposals(conn: sqlite3.Connection, proposals: list[TmProposal], *, now: datetime) -> list[dict]:
    """Store derived proposals (inside the caller's transaction); returns them as stored, in order.

    Each one supersedes its lift's pending proposals first. A (lift, reason, trigger_seq) that already
    exists is left alone and not returned, so re-deriving is harmless.
    """
    stamp, out = iso_z(now), []
    for p in proposals:
        if conn.execute("SELECT 1 FROM tm_proposals WHERE lift = ? AND reason = ? AND trigger_seq = ?",
                        (p.lift, p.reason, p.trigger_seq)).fetchone():
            continue
        conn.execute("UPDATE tm_proposals SET status = 'superseded', decided_at = ? WHERE lift = ? AND status = 'pending'",
                     (stamp, p.lift))
        cur = conn.execute(
            "INSERT INTO tm_proposals (lift, current_tm, proposed_tm, reason, trigger_seq, detail_json, status, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
            (p.lift, p.current_tm, p.proposed_tm, p.reason, p.trigger_seq,
             json.dumps(dict(p.detail), sort_keys=True), stamp))
        out.append(cur.lastrowid)
    return [proposal_dict(conn.execute("SELECT * FROM tm_proposals WHERE id = ?", (i,)).fetchone()) for i in out]


def list_proposals(conn: sqlite3.Connection, status: str = "pending") -> list[dict]:
    """Proposals ordered by id: one status ("pending", "accepted", "held", "superseded") or "all"."""
    if status != "all" and status not in STATUSES:
        raise ApiError(422, "bad_status", f"status must be one of {', '.join(STATUSES)} or all")
    sql, args = "SELECT * FROM tm_proposals", ()
    if status != "all":
        sql, args = sql + " WHERE status = ?", (status,)
    return [proposal_dict(r) for r in conn.execute(sql + " ORDER BY id", args)]


def _applied_tm(conn: sqlite3.Connection, proposal_id: int) -> float | None:
    row = conn.execute("SELECT tm FROM tm_history WHERE proposal_id = ? ORDER BY id LIMIT 1", (proposal_id,)).fetchone()
    return float(row["tm"]) if row else None


def _record(conn: sqlite3.Connection, uuid: str, outcome: Outcome, now: datetime) -> None:
    conn.execute("INSERT INTO client_writes (client_uuid, kind, status_code, response_json, received_at) "
                 "VALUES (?, 'tm_decision', ?, ?, ?)", (uuid, outcome.status_code, json.dumps(outcome.body), iso_z(now)))


def _replay(conn: sqlite3.Connection, uuid: str, proposal_id: int) -> Outcome | None:
    row = conn.execute("SELECT kind, response_json FROM client_writes WHERE client_uuid = ?", (uuid,)).fetchone()
    if row is None:
        return None
    body = json.loads(row["response_json"])
    if row["kind"] != "tm_decision" or body.get("proposal", {}).get("id") != proposal_id:
        raise ApiError(409, "uuid_reuse", "client_uuid was already used for a different write")
    return Outcome(200, {**body, "duplicate": True})


MANUAL_TM_MAX_DEVIATION_PCT = 25     # a manual TM further than this from the TM in force needs confirm=true


def _validate_tm(program: ProgramConfig, lift: str, tm: float) -> None:
    step = to_fraction(program.lifts[lift].step)
    if tm <= 0 or to_fraction(tm) % step != Fraction(0):
        raise ApiError(422, "bad_tm", f"tm must be a positive multiple of {program.lifts[lift].step} for {lift}")
    if tm < program.plates.bar:
        raise ApiError(422, "bad_tm", f"tm must be at least the {program.plates.bar:g} lb bar", min_tm=program.plates.bar)


def _tm_in_force(conn: sqlite3.Connection, lift: str, seq: int) -> float:
    """The lift's TM for the next session (latest tm_history row effective at `seq`, ties by id)."""
    row = conn.execute("SELECT tm FROM tm_history WHERE lift = ? AND effective_from_seq <= ? "
                       "ORDER BY effective_from_seq DESC, id DESC LIMIT 1", (lift, seq)).fetchone()
    return float(row["tm"])


def _check_manual_deviation(program: ProgramConfig, lift: str, tm: float, current: float, confirm: bool) -> None:
    """422 tm_needs_confirm when a manual TM is more than 25% above or below the TM in force."""
    limit = to_fraction(MANUAL_TM_MAX_DEVIATION_PCT) / 100
    if not confirm and abs(to_fraction(tm) - to_fraction(current)) > to_fraction(current) * limit:
        raise ApiError(422, "tm_needs_confirm",
                       f"{tm:g} is more than {MANUAL_TM_MAX_DEVIATION_PCT}% from the current {lift} TM of {current:g}: "
                       f"resend with confirm=true if it is intended",
                       current_tm=current, requested_tm=tm, max_deviation_pct=MANUAL_TM_MAX_DEVIATION_PCT)


def decide_proposal(conn: sqlite3.Connection, program: ProgramConfig, proposal_id: int, data: DecisionIn,
                    *, now: datetime) -> Outcome:
    """Accept or Hold a proposal, idempotently (one transaction).

    Replay of `client_uuid` returns the stored body (200, duplicate true). An already decided proposal
    answers 200 duplicate true for the same decision, else 409 already_decided (superseded included).
    Accept applies `data.tm` (lb, a positive multiple of the lift's step and at least the bar; 'manual' source
    if it differs from the proposal) or the proposed TM, effective from the next unlogged session. A manual TM
    more than 25% from the TM in force is a 422 tm_needs_confirm unless `data.confirm` is true. Hold changes no TM.

    Known limit: re-accepting an accepted proposal with a new uuid and a different manual `tm` is a duplicate
    (200, duplicate true) that returns the originally applied TM; the new override is NOT applied, so a client
    must compare `tm_applied` with what it asked for.
    """
    uuid = str(data.client_uuid)
    with transaction(conn):
        if (replay := _replay(conn, uuid, proposal_id)) is not None:
            return replay
        row = conn.execute("SELECT * FROM tm_proposals WHERE id = ?", (proposal_id,)).fetchone()
        if row is None:
            raise ApiError(404, "proposal_not_found", f"no proposal {proposal_id}")
        wanted = "accepted" if data.decision == "accept" else "held"
        if row["status"] != "pending":
            if row["status"] != wanted:
                raise ApiError(409, "already_decided", f"proposal {proposal_id} is already {row['status']}",
                               proposal_status=row["status"])
            body = {"duplicate": True, "proposal": proposal_dict(row),
                    "tm_applied": _applied_tm(conn, proposal_id) if wanted == "accepted" else None}
            outcome = Outcome(200, body)
            _record(conn, uuid, Outcome(200, {**body, "duplicate": False}), now)
            return outcome
        applied = None
        if wanted == "accepted":
            applied = float(data.tm) if data.tm is not None else float(row["proposed_tm"])
            _validate_tm(program, row["lift"], applied)
            manual = data.tm is not None and applied != float(row["proposed_tm"])
            seq = conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]
            if manual:
                _check_manual_deviation(program, row["lift"], applied, _tm_in_force(conn, row["lift"], seq), data.confirm)
            conn.execute("INSERT INTO tm_history (lift, tm, effective_from_seq, set_at, source, proposal_id) "
                         "VALUES (?, ?, ?, ?, ?, ?)",
                         (row["lift"], applied, seq, iso_z(now), "manual" if manual else "accepted", proposal_id))
        conn.execute("UPDATE tm_proposals SET status = ?, decided_at = ? WHERE id = ?", (wanted, iso_z(now), proposal_id))
        updated = conn.execute("SELECT * FROM tm_proposals WHERE id = ?", (proposal_id,)).fetchone()
        body = {"duplicate": False, "proposal": proposal_dict(updated), "tm_applied": applied}
        _record(conn, uuid, Outcome(200, body), now)
        return Outcome(200, body)
