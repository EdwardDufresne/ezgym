"""Next-session payload (chunk 3): the glue between the program engine and the plate engine.

build_next_session() returns the one JSON document the offline client caches: every set with its weight,
plate stack and delta, the accessories, and a content hash. See docs/plan-sprint1.md sections 5.3 and 6.4.
"""
import hashlib
import json
import sqlite3
from datetime import datetime

from ..db import read_transaction
from ..plates import PlateInventory, PlatePlan, PlateSet, Stack, format_stack, plan_plates
from ..program.config_types import ProgramConfig
from ..program.position import position_for
from ..program.prescription import AccessoryPrescription, LiftPrescription, prescribe_session
from ..timeutil import iso_z
from .suggestions import accessory_next
from .state import current_tms, in_progress_session, inventory_from_settings, next_seq, read_settings

PAYLOAD_VERSION = 1


def plate_inventory(program: ProgramConfig, entries: list[dict] | None = None) -> PlateInventory:
    """The plate engine's inventory: the program's `[plates]` table, or `entries` ([{plate, count}], the
    plate_inventory setting) in place of its plate list."""
    p = program.plates
    counts = tuple((e.plate, e.count) for e in p.inventory) if entries is None else tuple((e["plate"], e["count"]) for e in entries)
    return PlateInventory(p.bar, counts, frozenset(p.avoid_by_default))


def _stack_json(stack: Stack) -> list[dict]:
    return [{"plate": plate, "count": count} for plate, count in stack]


def plan_lift(program: ProgramConfig, lp: LiftPrescription, inventory: PlateInventory) -> PlatePlan:
    """Plate plan for one lift in prescription order. The empty-bar set and work/supplemental sets are
    fixed; warm-ups are adjustable by up to `warmups.max_adjust` lb to save plate changes."""
    sets = [PlateSet(s.weight, exact=s.exact if s.kind == "warmup" else None) for s in lp.sets]
    return plan_plates(sets, inventory, step=lp.step, max_adjust=program.warmups.max_adjust)


def _lift_json(program: ProgramConfig, lp: LiftPrescription, inventory: PlateInventory) -> dict:
    plan = plan_lift(program, lp, inventory)
    sets = []
    for s, load in zip(lp.sets, plan.loads):
        sets.append({
            "slot": s.slot, "kind": s.kind, "n": s.n, "pct": s.pct, "reps": s.reps, "reps_max": s.reps_max,
            "weight": load.weight, "nominal_weight": s.weight, "exact_weight": s.exact,
            "amrap": s.amrap, "calibration": s.calibration, "main": s.main,
            "label": {"kind": s.label.kind, "text": s.label.text, "long_text": s.label.long_text} if s.label else None,
            "plates": {"per_side": _stack_json(load.per_side), "delta": _stack_json(load.delta),
                       "removed": _stack_json(load.removed), "added": _stack_json(load.added),
                       "changes": load.changes, "flags": list(load.flags), "text": format_stack(load.per_side)}})
    return {"lift": lp.lift, "name": lp.name, "tm": lp.tm, "step": lp.step, "sets": sets,
            # whole-lift plate moves: loads + transitions + the final strip (the lift starts empty and ends stripped)
            "plate_changes": plan.total_moves, "plate_strip_moves": plan.strip_moves}


def _accessory_json(a: AccessoryPrescription) -> dict:
    return {"key": a.key, "name": a.name, "sets": a.sets, "reps": a.reps, "reps_max": a.reps_max,
            "per_side": a.per_side, "equipment": a.equipment, "equipment_note": a.equipment_note,
            "alternatives": list(a.alternatives),
            "pairs_with": {"lift": a.pairs_with.lift, "kind": a.pairs_with.kind} if a.pairs_with else None,
            "slots": a.slots}


def payload_hash(payload: dict) -> str:
    """SHA-256 hex of the canonical JSON of the payload without `generated_at` and `payload_hash`:
    equal prescriptions hash equal, so a client can tell whether its cached copy is stale."""
    body = {k: v for k, v in payload.items() if k not in ("generated_at", "payload_hash")}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def prescription_json(program: ProgramConfig, pos, tms: dict, inventory: PlateInventory) -> dict:
    """Lifts (with plate plans) and accessories for the session at `pos` with these TMs and plates."""
    rx = prescribe_session(program, tms, pos)
    return {"tms": dict(rx.tms), "lifts": [_lift_json(program, lp, inventory) for lp in rx.lifts],
            "accessories": [_accessory_json(a) for a in rx.accessories]}


def build_next_session(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime) -> dict:
    """Body of GET /sessions/next: the full prescription of the session to do (weights in lb).

    That is the in-progress session if there is one (rebuilt from the TMs and settings frozen when it started, so
    a settings change mid-workout does not move it), else the next one with the TMs and settings in force now.
    Warm-up `weight` is the loaded weight (the plate engine may move it a few lb); `nominal_weight` is the
    program's rounded value. Everything is read in one snapshot.
    """
    with read_transaction(conn):
        cur = in_progress_session(conn)
        settings = read_settings(conn)
        if cur is not None:
            seq, tms, plan_settings = cur["seq"], json.loads(cur["tms_json"]), json.loads(cur["settings_json"])
            accessory_rows = {a["key"]: a for a in conn.execute("SELECT * FROM session_accessories WHERE session_id = ?", (cur["id"],))}
        else:
            seq, tms, plan_settings, accessory_rows = next_seq(conn), current_tms(conn, program), settings, {}
        pending = conn.execute("SELECT COUNT(*) FROM tm_proposals WHERE status = 'pending'").fetchone()[0]
    program = program.resolve(plan_settings.get("program"))        # an in-progress session keeps the program it started on
    pos = position_for(program, seq)
    inventory = inventory_from_settings(program, plan_settings)
    body = prescription_json(program, pos, tms, inventory)
    defaults = settings["default_accessories"]
    for a in body["accessories"]:
        a["configured_name"] = a["name"]
        if a["key"] in accessory_rows:
            a["name"] = accessory_rows[a["key"]]["name"]
        elif a["key"] in defaults:
            a["name"] = defaults[a["key"]]
        a["added"] = False
    for a in accessory_rows.values():
        if a["added"]:
            body["accessories"].append({"key": a["key"], "name": a["name"], "configured_name": a["name"], "sets": a["sets"],
                                        "reps": a["reps"], "reps_max": a["reps_max"], "per_side": bool(a["per_side"]),
                                        "equipment": None, "equipment_note": "", "alternatives": [], "pairs_with": None,
                                        "slots": [f"added:{a['key']}:{i}" for i in range(1, a["sets"] + 1)], "added": True})
    scheme = program.schemes[pos.scheme_key]
    payload = {
        "payload_version": PAYLOAD_VERSION, "program_id": program.id, "units": program.units,
        "generated_at": iso_z(now), "seq": seq, "session_key": pos.session_key,
        "session_id": cur["id"] if cur else None, "in_progress": cur is not None,
        "title": program.sessions[pos.session_key].name,
        "block": {"key": pos.block_key, "name": program.blocks[pos.block_index].name, "scheme": pos.scheme_key,
                  "label": scheme.label, "wave": pos.wave, "wave_number": pos.wave + 1,
                  "waves_in_block": pos.waves_in_block, "macro_cycle": pos.macro_cycle, "kind": pos.scheme_kind},
        "tms": body["tms"], "pending_proposal_count": pending,
        "accessory_next": accessory_next(conn, program),
        "plates": {"bar": program.plates.bar, "inventory": plan_settings["plate_inventory"]},
        "settings": {k: v for k, v in settings.items() if k != "plate_inventory"},
        "lifts": body["lifts"], "accessories": body["accessories"],
        "catalog": [{"name": c.name, "slot": c.slot, "equipment": c.equipment, "start_weight": c.start_weight, "reps": c.reps,
                     "reps_max": c.reps_max, "per_side": c.per_side} for c in program.catalog],
        "rack_rule": {"equipment": program.rack_rule.equipment, "lifts": list(program.rack_rule.lifts)} if program.rack_rule else None,
    }
    payload["payload_hash"] = payload_hash(payload)
    return payload
