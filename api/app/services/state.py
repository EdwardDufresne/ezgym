"""Derived program state (chunk 3): completed count, TMs in force, TM history, GET /program body.

Everything here is a function of the logs and TM decisions in the database; the client never sends it.
"""
import sqlite3
from dataclasses import asdict
from datetime import datetime

from ..db import read_transaction
from ..program.config_types import ProgramConfig
from ..program.position import ProgramPosition, position_for
from ..timeutil import iso_z
from .proposals import list_proposals

RECENT_SESSIONS = 10


def completed_count(conn: sqlite3.Connection) -> int:
    """Number of completed sessions = the seq of the next session."""
    return conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]


def _tm_rows(conn: sqlite3.Connection, program: ProgramConfig, as_of_seq: int | None) -> dict[str, sqlite3.Row]:
    seq = completed_count(conn) if as_of_seq is None else as_of_seq
    out = {}
    for lift in program.lifts:
        row = conn.execute(
            "SELECT * FROM tm_history WHERE lift = ? AND effective_from_seq <= ? "
            "ORDER BY effective_from_seq DESC, id DESC LIMIT 1", (lift, seq)).fetchone()
        if row is None:
            raise RuntimeError(f"no training max recorded for {lift!r} at seq {seq}")
        out[lift] = row
    return out


def current_tms(conn: sqlite3.Connection, program: ProgramConfig, *, as_of_seq: int | None = None) -> dict[str, float]:
    """TM (lb) per lift in force for the session at `as_of_seq` (default: the next session): the latest
    tm_history row with effective_from_seq <= seq, ties by highest id. Always the full table (all lifts)."""
    return {lift: float(r["tm"]) for lift, r in _tm_rows(conn, program, as_of_seq).items()}


def tm_history(conn: sqlite3.Connection, lift: str | None = None) -> list[dict]:
    """TM history rows, oldest first (by id), optionally for one lift."""
    sql, args = "SELECT * FROM tm_history", ()
    if lift is not None:
        sql, args = sql + " WHERE lift = ?", (lift,)
    return [{"id": r["id"], "lift": r["lift"], "tm": float(r["tm"]), "effective_from_seq": r["effective_from_seq"],
             "set_at": r["set_at"], "source": r["source"], "proposal_id": r["proposal_id"]}
            for r in conn.execute(sql + " ORDER BY id", args)]


def position_dict(program: ProgramConfig, pos: ProgramPosition) -> dict:
    """JSON form of a position plus display names and the 1-based `wave_number`."""
    d = asdict(pos)
    d.pop("block_index")
    d["calibration_lifts"] = list(pos.calibration_lifts)
    scheme = program.schemes[pos.scheme_key]
    d.update(block_name=program.blocks[pos.block_index].name, scheme_label=scheme.label, wave_number=pos.wave + 1)
    return d


def block_layout(program: ProgramConfig, macro_cycle: int) -> list[dict]:
    """Blocks of one macro cycle with the absolute first/last session seq of each."""
    per_wave = len(program.session_order)
    seq = macro_cycle * program.sessions_per_macro
    out = []
    for i, block in enumerate(program.blocks):
        n = program.waves_in_block(i)
        out.append({"key": block.key, "name": block.name, "scheme": block.scheme, "waves": n,
                    "first_seq": seq, "last_seq": seq + n * per_wave - 1})
        seq += n * per_wave
    return out


def program_state(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime) -> dict:
    """Body of GET /program: position of the next session, TMs in force (with when and why), pending
    proposals, the block layout of the current macro cycle, and the last 10 sessions (newest first)."""
    with read_transaction(conn):
        count = completed_count(conn)
        pos = position_for(program, count)
        tms = {lift: {"tm": float(r["tm"]), "effective_from_seq": r["effective_from_seq"],
                      "set_at": r["set_at"], "source": r["source"]}
               for lift, r in _tm_rows(conn, program, count).items()}
        recent = [{"seq": r["seq"], "session_key": r["session_key"], "block_key": r["block_key"], "wave": r["wave"],
                   "performed_at": r["performed_at"], "minimum": bool(r["minimum"])}
                  for r in conn.execute("SELECT * FROM sessions ORDER BY seq DESC LIMIT ?", (RECENT_SESSIONS,))]
        pending = list_proposals(conn, "pending")
    return {"program": {"id": program.id, "name": program.name, "units": program.units},
            "generated_at": iso_z(now), "completed_sessions": count, "position": position_dict(program, pos),
            "tms": tms, "pending_proposals": pending, "blocks": block_layout(program, pos.macro_cycle),
            "recent_sessions": recent}
