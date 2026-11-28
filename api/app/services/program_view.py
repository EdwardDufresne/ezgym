"""The Program tab's reads: any session position prescribed (past with results, future at current TMs), one block's
sessions in order, and one lift's TM history with e1RM per session. Derived values come from here, never the client.

Nothing here writes; everything is read from the projection tables in one snapshot (ADR 0002).
"""
import json
import sqlite3

from ..db import read_transaction
from ..program.config_types import ProgramConfig
from ..program.position import position_for
from ..program.progression import epley_e1rm
from .errors import ApiError
from .payload import prescription_json
from .state import current_tms, in_progress_session, inventory_from_settings, next_seq, read_settings

MAX_SEQ = 5000                      # far beyond any real program run; keeps a typo URL from computing forever
LABEL_USED = "TM used"
LABEL_CURRENT = "Current TMs, before any bump"


def _sets_json(lp: dict) -> dict:
    """One lift's prescription, reduced to what the Program tab shows: work sets and the FSL block."""
    work = [{"slot": s["slot"], "pct": s["pct"], "reps": s["reps"], "reps_max": s["reps_max"], "amrap": s["amrap"],
             "weight": s["weight"], "plates": s["plates"]["text"], "label": s["label"]["text"] if s["label"] else None}
            for s in lp["sets"] if s["kind"] in ("work", "amrap")]
    sup = [s for s in lp["sets"] if s["kind"] == "supplemental"]
    fsl = None
    if sup:
        fsl = {"sets": len(sup), "reps": sup[0]["reps"], "weight": sup[0]["weight"], "pct": sup[0]["pct"],
               "plates": sup[0]["plates"]["text"]}
    return {"lift": lp["lift"], "name": lp["name"], "tm": lp["tm"], "work": work, "fsl": fsl}


def _result(conn: sqlite3.Connection, session_id: str, lift: str) -> dict | None:
    rows = conn.execute("SELECT * FROM set_logs WHERE session_id = ? AND exercise = ? AND kind IN ('work','amrap','supplemental') "
                        "ORDER BY ord", (session_id, lift)).fetchall()
    if not rows:
        return None
    work = [{"slot": r["slot"], "weight": r["weight"] if r["weight"] else r["prescribed_weight"], "reps": r["reps"],
             "prescribed_weight": r["prescribed_weight"], "skipped": bool(r["skipped"]), "amrap": bool(r["amrap"])}
            for r in rows if r["kind"] in ("work", "amrap")]
    sup = [r for r in rows if r["kind"] == "supplemental"]
    done = [r for r in sup if not r["skipped"] and r["reps"] is not None]
    best = None
    for w in work:
        if not w["skipped"] and w["reps"] is not None and w["weight"]:
            e = epley_e1rm(w["weight"], w["reps"])
            if best is None or e > best["e1rm"]:
                best = {"weight": w["weight"], "reps": w["reps"], "e1rm": round(e, 1)}
    return {"work": work, "fsl_done": len(done), "fsl_total": len(sup), "best": best}


def session_context(conn: sqlite3.Connection, program: ProgramConfig) -> dict:
    cur = in_progress_session(conn)
    return {"next_seq": cur["seq"] if cur else next_seq(conn), "tms": current_tms(conn, program),
            "settings": read_settings(conn)}


def session_view(conn: sqlite3.Connection, program: ProgramConfig, seq: int, *, ctx: dict | None = None) -> dict:
    """The session at position `seq`: done (what was lifted, the TMs it used), in progress, the next one, or a
    future one prescribed by the server with the TMs in force now and the plate plan of the current inventory."""
    if isinstance(seq, bool) or not isinstance(seq, int) or seq < 0 or seq > MAX_SEQ:
        raise ApiError(422, "bad_seq", f"seq must be a whole number from 0 to {MAX_SEQ}")
    ctx = ctx or session_context(conn, program)
    pos = position_for(program, seq)
    row = conn.execute("SELECT * FROM sessions WHERE seq = ? AND deleted = 0 ORDER BY started_at DESC LIMIT 1", (seq,)).fetchone()
    if row is not None:
        state = "done" if row["ended"] else "in_progress"
        tms, settings, basis = json.loads(row["tms_json"]), json.loads(row["settings_json"]), LABEL_USED
    else:
        state = "next" if seq == ctx["next_seq"] else ("not_logged" if seq < ctx["next_seq"] else "upcoming")
        tms, settings, basis = ctx["tms"], ctx["settings"], LABEL_CURRENT
    pres = prescription_json(program, pos, tms, inventory_from_settings(program, settings))
    lifts = []
    for lp in pres["lifts"]:
        item = _sets_json(lp)
        item["result"] = _result(conn, row["id"], lp["lift"]) if row is not None else None
        lifts.append(item)
    scheme = program.schemes[pos.scheme_key]
    return {"seq": seq, "session_key": pos.session_key, "title": program.sessions[pos.session_key].name, "state": state,
            "block_key": pos.block_key, "block_name": program.blocks[pos.block_index].name, "macro_cycle": pos.macro_cycle,
            "wave": pos.wave, "wave_number": pos.wave + 1, "waves_in_block": pos.waves_in_block,
            "scheme_label": scheme.label, "scheme_kind": pos.scheme_kind,
            "session_id": row["id"] if row is not None else None, "started_at": row["started_at"] if row is not None else None,
            "ended_at": row["ended_at"] if row is not None else None,
            "ended_early": bool(row["ended_early"]) if row is not None else False,
            "tm_basis": "used" if row is not None else "current", "tm_label": basis, "lifts": lifts}


def get_session(conn: sqlite3.Connection, program: ProgramConfig, seq: int) -> dict:
    with read_transaction(conn):
        return session_view(conn, program, seq)


def get_block(conn: sqlite3.Connection, program: ProgramConfig, block_key: str, macro_cycle: int | None) -> dict:
    """Every session of one block, in order. `macro_cycle` defaults to the cycle of the session due now."""
    keys = [b.key for b in program.blocks]
    if block_key not in keys:
        raise ApiError(404, "block_not_found", f"no block {block_key!r}")
    index = keys.index(block_key)
    with read_transaction(conn):
        ctx = session_context(conn, program)
        cycle = position_for(program, ctx["next_seq"]).macro_cycle if macro_cycle is None else macro_cycle
        if cycle < 0 or (cycle + 1) * program.sessions_per_macro > MAX_SEQ:
            raise ApiError(422, "bad_macro_cycle", "macro_cycle out of range")
        per_wave = len(program.session_order)
        first = cycle * program.sessions_per_macro + sum(program.waves_in_block(i) for i in range(index)) * per_wave
        n = program.waves_in_block(index) * per_wave
        sessions = [session_view(conn, program, s, ctx=ctx) for s in range(first, first + n)]
    scheme = program.scheme_of(index)
    return {"block": {"key": block_key, "name": program.blocks[index].name, "scheme": scheme.key, "label": scheme.label,
                      "kind": scheme.kind, "waves": program.waves_in_block(index), "macro_cycle": cycle,
                      "first_seq": first, "last_seq": first + n - 1},
            "current_tm_label": LABEL_CURRENT, "current_tms": ctx["tms"], "sessions": sessions}


def _why(program: ProgramConfig, row: sqlite3.Row, prop: sqlite3.Row | None) -> str:
    if row["source"] == "initial":
        return "Starting max"
    if row["source"] == "manual" or prop is None:
        return "Set by hand"
    d = json.loads(prop["detail_json"])
    if prop["reason"] == "calibration":
        base = f"First check: {d.get('weight'):g} x {d.get('reps')} suggested {prop['proposed_tm']:g}"
        return base if row["tm"] == prop["proposed_tm"] else f"{base}, you set {row['tm']:g}"
    if prop["reason"] == "cycle_end":
        name = next((b.name for b in program.blocks if b.key == d.get("block_key")), "the block")
        return f"End of {name}: +{d.get('increment'):g}"
    if prop["reason"] == "tm_test_fail":
        return f"TM test missed ({d.get('weight'):g} x {d.get('reps')}): lowered"
    return "Accepted"


def get_lift(conn: sqlite3.Connection, program: ProgramConfig, lift: str) -> dict:
    """One lift's TM history (dates, why) and its e1RM per finished session next to the TM in force that day.

    e1RM is Epley on the session's best work set, weight x (1 + reps / 30), computed here from the log."""
    if lift not in program.lifts:
        raise ApiError(422, "unknown_lift", f"unknown lift {lift!r}")
    with read_transaction(conn):
        rows = conn.execute("SELECT * FROM tm_history WHERE lift = ? ORDER BY idx", (lift,)).fetchall()
        props = {p["id"]: p for p in conn.execute("SELECT * FROM tm_proposals WHERE lift = ?", (lift,))}
        history, prev = [], None
        for r in rows:
            history.append({"idx": r["idx"], "tm": float(r["tm"]), "delta": None if prev is None else round(float(r["tm"]) - prev, 2),
                            "effective_from_seq": r["effective_from_seq"], "set_at": r["set_at"], "source": r["source"],
                            "why": _why(program, r, props.get(r["proposal_id"]))})
            prev = float(r["tm"])
        points = []
        for s in conn.execute("SELECT * FROM sessions WHERE deleted = 0 AND ended = 1 ORDER BY seq").fetchall():
            res = _result(conn, s["id"], lift)
            if res is None or res["best"] is None:
                continue
            points.append({"seq": s["seq"], "session_id": s["id"], "date": s["started_at"],
                           "tm": json.loads(s["tms_json"]).get(lift), **res["best"]})
    return {"lift": lift, "name": program.lifts[lift].name, "current_tm": history[-1]["tm"] if history else None,
            "history": history, "points": points}
