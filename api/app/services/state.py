"""Reads of the projection tables (ADR 0002): program state, TM history, proposals, history, export.

The tables are a cache of the event log (see app.events.projection); nothing here writes. Every multi-query read
runs in one read_transaction so the answers agree with each other.
"""
import csv
import io
import json
import sqlite3
from dataclasses import asdict
from datetime import datetime

from ..db import read_transaction
from ..plates import PlateInventory
from ..program.config_types import ProgramConfig
from ..program.position import ProgramPosition, position_for
from ..program.progression import epley_e1rm
from ..timeutil import iso_z
from .errors import ApiError
from .rest_summary import rest_summary
from .suggestions import pending_suggestions

RECENT_SESSIONS = 10
STATUSES = ("pending", "accepted", "held", "superseded")
EXPORT_SCHEMA = 1


def event_cursor(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT COALESCE(MAX(ord), 0) FROM events").fetchone()[0]


def next_seq(conn: sqlite3.Connection) -> int:
    """Seq of the next session to start: one past the highest non-deleted session (0 on an empty log)."""
    return conn.execute("SELECT COALESCE(MAX(seq) + 1, 0) FROM sessions WHERE deleted = 0").fetchone()[0]


def completed_count(conn: sqlite3.Connection) -> int:
    """Number of finished, non-deleted sessions."""
    return conn.execute("SELECT COUNT(*) FROM sessions WHERE deleted = 0 AND ended = 1").fetchone()[0]


def in_progress_session(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM sessions WHERE deleted = 0 AND ended = 0 ORDER BY seq DESC, started_at DESC LIMIT 1").fetchone()


def read_settings(conn: sqlite3.Connection) -> dict:
    return {r["key"]: json.loads(r["value_json"]) for r in conn.execute("SELECT * FROM settings")}


def inventory_from_settings(program: ProgramConfig, settings: dict) -> PlateInventory:
    return PlateInventory(program.plates.bar, tuple((e["plate"], e["count"]) for e in settings["plate_inventory"]),
                          frozenset(program.plates.avoid_by_default))


def current_tms(conn: sqlite3.Connection, program: ProgramConfig) -> dict[str, float]:
    """TM per lift in force for the next session: the latest tm_history row of each lift. Full table."""
    out = {}
    for lift in program.lifts:
        row = conn.execute("SELECT tm FROM tm_history WHERE lift = ? ORDER BY idx DESC LIMIT 1", (lift,)).fetchone()
        if row is None:
            raise RuntimeError(f"no training max recorded for {lift!r}")
        out[lift] = float(row["tm"])
    return out


def tm_history(conn: sqlite3.Connection, lift: str | None = None) -> list[dict]:
    """TM history rows, oldest first, optionally for one lift."""
    sql, args = "SELECT * FROM tm_history", ()
    if lift is not None:
        sql, args = sql + " WHERE lift = ?", (lift,)
    return [{"idx": r["idx"], "lift": r["lift"], "tm": float(r["tm"]), "effective_from_seq": r["effective_from_seq"],
             "set_at": r["set_at"], "source": r["source"], "proposal_id": r["proposal_id"]}
            for r in conn.execute(sql + " ORDER BY idx", args)]


def proposal_dict(row: sqlite3.Row) -> dict:
    return {"id": row["id"], "lift": row["lift"], "current_tm": float(row["current_tm"]),
            "proposed_tm": float(row["proposed_tm"]), "reason": row["reason"], "trigger_seq": row["trigger_seq"],
            "trigger_session": row["trigger_session"], "detail": json.loads(row["detail_json"]), "status": row["status"],
            "created_at": row["created_at"], "decided_at": row["decided_at"],
            "applied_tm": None if row["applied_tm"] is None else float(row["applied_tm"])}


def list_proposals(conn: sqlite3.Connection, status: str = "pending") -> list[dict]:
    if status != "all" and status not in STATUSES:
        raise ApiError(422, "bad_status", f"status must be one of {', '.join(STATUSES)} or all")
    sql, args = "SELECT * FROM tm_proposals", ()
    if status != "all":
        sql, args = sql + " WHERE status = ?", (status,)
    rows = [proposal_dict(r) for r in conn.execute(sql, args)]
    order = {lift: i for i, lift in enumerate(("squat", "bench", "deadlift", "press"))}
    return sorted(rows, key=lambda p: (p["trigger_seq"], p["created_at"], order.get(p["lift"], 9), p["id"]))


def position_dict(program: ProgramConfig, pos: ProgramPosition) -> dict:
    d = asdict(pos)
    d.pop("block_index")
    d["calibration_lifts"] = list(pos.calibration_lifts)
    scheme = program.schemes[pos.scheme_key]
    d.update(block_name=program.blocks[pos.block_index].name, scheme_label=scheme.label, wave_number=pos.wave + 1)
    return d


def block_layout(program: ProgramConfig, macro_cycle: int) -> list[dict]:
    per_wave = len(program.session_order)
    seq = macro_cycle * program.sessions_per_macro
    out = []
    for i, block in enumerate(program.blocks):
        n = program.waves_in_block(i)
        out.append({"key": block.key, "name": block.name, "scheme": block.scheme, "waves": n,
                    "first_seq": seq, "last_seq": seq + n * per_wave - 1})
        seq += n * per_wave
    return out


def _tm_rows(conn: sqlite3.Connection, program: ProgramConfig) -> dict[str, dict]:
    out = {}
    for lift in program.lifts:
        r = conn.execute("SELECT * FROM tm_history WHERE lift = ? ORDER BY idx DESC LIMIT 1", (lift,)).fetchone()
        out[lift] = {"tm": float(r["tm"]), "effective_from_seq": r["effective_from_seq"], "set_at": r["set_at"],
                     "source": r["source"]}
    return out


# ------------------------------------------------------------------------------------------------ history

WARM_KINDS = ("bar", "warmup")


def _is_main(s) -> bool:
    """A main-lift working set: not a warm-up and not an accessory (work, AMRAP and FSL sets)."""
    return s["kind"] not in WARM_KINDS and s["kind"] != "accessory"


def _summary(conn: sqlite3.Connection, program: ProgramConfig, r: sqlite3.Row) -> dict:
    sets = conn.execute("SELECT * FROM set_logs WHERE session_id = ? ORDER BY ord", (r["id"],)).fetchall()
    top = []
    program = program.resolve(r["program_id"])             # a session keeps the program it was started on
    for lift in program.sessions[r["session_key"]].lifts:
        mains = [s for s in sets if s["exercise"] == lift and s["kind"] in ("work", "amrap") and not s["skipped"]
                 and s["reps"] is not None]
        if mains:
            s = mains[-1]
            w = s["weight"] if s["weight"] else s["prescribed_weight"]
            top.append({"lift": lift, "slot": s["slot"], "weight": w, "reps": s["reps"],
                        "e1rm": round(epley_e1rm(w, s["reps"]), 1) if w else None})
    return {"id": r["id"], "seq": r["seq"], "session_key": r["session_key"], "program_id": r["program_id"],
            "program_name": program.name, "block_key": r["block_key"], "wave": r["wave"], "started_at": r["started_at"], "ended_at": r["ended_at"],
            "status": "deleted" if r["deleted"] else ("done" if r["ended"] else "in_progress"),
            "ended_early": bool(r["ended_early"]), "minimum": bool(r["minimum"]), "note": r["note"],
            # sets_logged / sets_skipped keep their old meaning (every set, warm-ups included). The fields below are the
            # definition the app shows on Today, Workout complete and History: main-lift work sets (work, AMRAP, FSL) lifted
            # and skipped, accessory sets counted apart, warm-ups apart again. AUX sets are in none.
            "sets_logged": sum(1 for s in sets if not s["skipped"] and s["reps"] is not None),
            "sets_skipped": sum(1 for s in sets if s["skipped"]),
            # work_logged / work_skipped are aliases of working_sets_done / working_sets_skipped (main-lift sets only)
            "work_logged": sum(1 for s in sets if _is_main(s) and not s["skipped"] and s["reps"] is not None),
            "work_skipped": sum(1 for s in sets if _is_main(s) and s["skipped"]),
            "working_sets_done": sum(1 for s in sets if _is_main(s) and not s["skipped"] and s["reps"] is not None),
            "working_sets_skipped": sum(1 for s in sets if _is_main(s) and s["skipped"]),
            "accessory_done": sum(1 for s in sets if s["kind"] == "accessory" and not s["skipped"] and s["reps"] is not None),
            "accessory_skipped": sum(1 for s in sets if s["kind"] == "accessory" and s["skipped"]),
            "warmups_done": sum(1 for s in sets if s["kind"] in WARM_KINDS and not s["skipped"] and s["reps"] is not None),
            "warmups_skipped": sum(1 for s in sets if s["kind"] in WARM_KINDS and s["skipped"]),
            "top_sets": top}


def history(conn: sqlite3.Connection, program: ProgramConfig, *, include_deleted: bool = False, limit: int = 200,
            before_seq: int | None = None) -> list[dict]:
    sql, args = "SELECT * FROM sessions WHERE 1=1", []
    if not include_deleted:
        sql += " AND deleted = 0"
    if before_seq is not None:
        sql, args = sql + " AND seq < ?", args + [before_seq]
    with read_transaction(conn):
        rows = conn.execute(sql + " ORDER BY seq DESC, started_at DESC LIMIT ?", args + [limit]).fetchall()
        return [_summary(conn, program, r) for r in rows]


def session_detail(conn: sqlite3.Connection, program: ProgramConfig, session_id: str) -> dict:
    """One session as projected: the prescription it was started with (frozen TMs and plates), what was logged,
    aux sets, accessory changes, the proposals it triggered, and its events (the audit trail)."""
    from .payload import prescription_json      # local import: payload imports this module
    with read_transaction(conn):
        r = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if r is None:
            raise ApiError(404, "session_not_found", f"no session {session_id}")
        logged = {s["slot"]: s for s in conn.execute("SELECT * FROM set_logs WHERE session_id = ?", (session_id,))}
        tms, settings = json.loads(r["tms_json"]), json.loads(r["settings_json"])
        program = program.resolve(r["program_id"])
        pres = prescription_json(program, position_for(program, r["seq"]), tms, inventory_from_settings(program, settings))
        for lift in pres["lifts"]:
            for s in lift["sets"]:
                s["log"] = _log_dict(logged.get(s["slot"]))
        acc_rows = {a["key"]: a for a in conn.execute("SELECT * FROM session_accessories WHERE session_id = ?", (session_id,))}
        catalog_equipment = {c.name: c.equipment for c in program.catalog}
        for a in pres["accessories"]:
            a["chosen_name"] = acc_rows[a["key"]]["name"] if a["key"] in acc_rows else a["name"]
            a["chosen_equipment"] = catalog_equipment.get(a["chosen_name"], a["equipment"])
            a["logs"] = [_log_dict(logged.get(slot)) | {"slot": slot} for slot in a["slots"]]
        added = []
        for a in acc_rows.values():
            if a["added"]:
                slots = [f"added:{a['key']}:{i}" for i in range(1, a["sets"] + 1)]
                added.append({"key": a["key"], "name": a["name"], "equipment": catalog_equipment.get(a["name"], "bodyweight"),
                              "sets": a["sets"], "reps": a["reps"],
                              "reps_max": a["reps_max"], "per_side": bool(a["per_side"]),
                              "logs": [_log_dict(logged.get(sl)) | {"slot": sl} for sl in slots]})
        aux = [{"aux_id": a["aux_id"], "exercise": a["exercise"], "weight": a["weight"], "reps": a["reps"],
                "note": a["note"], "added_at": a["added_at"]}
               for a in conn.execute("SELECT * FROM aux_sets WHERE session_id = ? ORDER BY added_at, aux_id", (session_id,))]
        props = [proposal_dict(p) for p in conn.execute(
            "SELECT * FROM tm_proposals WHERE trigger_session = ? ORDER BY id", (session_id,))]
        events = [{"id": e["id"], "type": e["type"], "at": e["device_time"], "received_at": e["received_at"],
                   "payload": json.loads(e["payload_json"])}
                  for e in conn.execute("SELECT * FROM events WHERE session_id = ? ORDER BY device_time, id", (session_id,))]
        return {**_summary(conn, program, r), "deleted": bool(r["deleted"]), "deleted_at": r["deleted_at"], "tms": tms,
                "plates": {"bar": program.plates.bar, "inventory": settings["plate_inventory"]}, "prescription": pres, "added_accessories": added, "aux_sets": aux, "proposals": props, "events": events}


def _log_dict(s: sqlite3.Row | None) -> dict:
    if s is None:
        return {"status": "unlogged", "weight": None, "reps": None, "skip_reason": None}
    return {"status": "skipped" if s["skipped"] else ("logged" if s["reps"] is not None else "unlogged"),
            "weight": s["weight"], "reps": s["reps"], "prescribed_weight": s["prescribed_weight"],
            "skip_reason": s["skip_reason"], "logged_at": s["logged_at"]}


# ------------------------------------------------------------------------------------------------ bundles

def program_info(program: ProgramConfig) -> dict:
    """The program in force, with what Settings needs: each lift's step and increment, each prescribed accessory's slot."""
    slot_of = {c.name: c.slot for c in program.catalog}
    accessories = [{"key": a.key, "name": a.name, "slot": slot_of.get(a.name), "session_key": t.key, "lifts": list(t.lifts),
                    "pairs_with": a.pairs_with.lift if a.pairs_with else None}
                   for t in program.sessions.values() for a in t.accessories]
    return {"id": program.id, "name": program.name, "units": program.units,
            "lifts": [{"key": k, "name": c.name, "step": c.step, "tm_increment": c.tm_increment} for k, c in program.lifts.items()],
            "accessories": accessories}


def program_list(program: ProgramConfig) -> list[dict]:
    """Every program file the server knows (Settings > Program), the one in force flagged."""
    return [{"id": p.id, "name": p.name, "file": p.source, "active": p.id == program.id, "session_order": list(p.session_order),
             "lifts": list(p.lifts), "blocks": [b.name for b in p.blocks]} for p in program.all_programs.values()]


def program_state(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime) -> dict:
    """Body of GET /program: position of the next session, TMs in force, pending proposals, block layout, recent sessions."""
    with read_transaction(conn):
        count = completed_count(conn)
        cur = in_progress_session(conn)
        pos = position_for(program, cur["seq"] if cur else next_seq(conn))
        return {"program": program_info(program),
                "generated_at": iso_z(now), "completed_sessions": count, "position": position_dict(program, pos),
                "tms": _tm_rows(conn, program), "pending_proposals": list_proposals(conn, "pending"),
                "blocks": block_layout(program, pos.macro_cycle),
                "recent_sessions": history(conn, program, limit=RECENT_SESSIONS)}


def app_state(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime) -> dict:
    """Body of GET /state: everything the client needs after a sync, from one snapshot."""
    from .payload import build_next_session
    with read_transaction(conn):
        cur = in_progress_session(conn)
        base = program_state(conn, program, now=now)
        return {"server": {"api": 2, "schema": 2, "cursor": event_cursor(conn), "generated_at": iso_z(now),
                           "events": conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]},
                "program": base["program"], "programs": program_list(program), "position": base["position"], "blocks": base["blocks"],
                "completed_sessions": base["completed_sessions"],
                "current_session": None if cur is None else _summary(conn, program, cur),
                "next_session": build_next_session(conn, program, now=now),
                "tms": base["tms"], "pending_proposals": base["pending_proposals"],
                "pending_suggestions": pending_suggestions(conn, program),
                "settings": {**read_settings(conn), "program": program.id}, "recent_history": base["recent_sessions"]}


# ------------------------------------------------------------------------------------------------ export

def export_json(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime) -> dict:
    """Everything: the raw event log (enough to rebuild all state) plus the projected tables."""
    with read_transaction(conn):
        events = [{"ord": e["ord"], "id": e["id"], "type": e["type"], "at": e["device_time"],
                   "received_at": e["received_at"], "program_id": e["program_id"], "session_id": e["session_id"],
                   "payload": json.loads(e["payload_json"])} for e in conn.execute("SELECT * FROM events ORDER BY ord")]
        tables = {t: [dict(r) for r in conn.execute(f"SELECT * FROM {t}")]
                  for t in ("sessions", "set_logs", "aux_sets", "session_accessories", "tm_proposals", "tm_history",
                            "suggestion_decisions", "settings")}
    return {"export_schema": EXPORT_SCHEMA, "exported_at": iso_z(now), "program": {"id": program.id, "name": program.name},
            "events": events, "projection": tables, "rest_summary": rest_summary(events, tables["sessions"])}


CSV_COLUMNS = ["session_id", "seq", "session_key", "block_key", "wave", "started_at", "ended_at", "deleted",
               "exercise", "slot", "kind", "n", "pct", "prescribed_weight", "weight", "reps", "skipped", "note",
               "gap_s", "paused_s", "rest_s", "weekday", "local_time"]


def export_csv(conn: sqlite3.Connection) -> str:
    """One row per logged or skipped set plus one per aux set (kind 'aux'), oldest session first."""
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(CSV_COLUMNS)
    with read_transaction(conn):
        events = [{"ord": e["ord"], "type": e["type"], "at": e["device_time"], "session_id": e["session_id"],
                   "payload": json.loads(e["payload_json"])}
                  for e in conn.execute("SELECT * FROM events WHERE session_id IS NOT NULL ORDER BY ord")]
        summ = {r["session_id"]: r for r in rest_summary(events, [dict(r) for r in conn.execute("SELECT * FROM sessions")])}
        for s in conn.execute("SELECT * FROM sessions ORDER BY seq, started_at"):
            head = [s["id"], s["seq"], s["session_key"], s["block_key"], s["wave"], s["started_at"], s["ended_at"] or "",
                    s["deleted"]]
            ss = summ[s["id"]]
            per_set = {x["slot"]: x for x in ss["sets"]}
            for r in conn.execute("SELECT * FROM set_logs WHERE session_id = ? ORDER BY ord", (s["id"],)):
                x = per_set.get(r["slot"]) or {}
                w.writerow(head + [r["exercise"], r["slot"], r["kind"], r["n"], _n(r["pct"]), _n(r["prescribed_weight"]),
                                   _n(r["weight"]), _n(r["reps"]), r["skipped"], "",
                                   _n(x.get("gap_s")), _n(x.get("paused_s")), _n(x.get("rest_s")), ss["weekday"], ss["local_time"]])
            for a in conn.execute("SELECT * FROM aux_sets WHERE session_id = ? ORDER BY added_at, aux_id", (s["id"],)):
                w.writerow(head + [a["exercise"], f"aux:{a['aux_id']}", "aux", "", "", "", _n(a["weight"]), a["reps"], 0,
                                   a["note"] or "", "", "", "", ss["weekday"], ss["local_time"]])
    return out.getvalue()


def _n(v):
    return "" if v is None else v
