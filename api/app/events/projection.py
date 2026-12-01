"""Pure projection of the event log (ADR 0002): project(events, program) -> Projection.

Deterministic: the result depends only on the SET of events, never on arrival order or wall-clock time. Events are
folded in (device time, id) order; clients must keep `at` strictly increasing per device (documented in
docs/api-v2.md), the id tie-break only keeps equal timestamps deterministic.

Two levels:
 1. Fold in time order into per-entity registers: sessions (set registers keyed by slot, last writer wins), aux sets,
    swaps, decisions (first decision per proposal wins), settings (with a snapshot taken when each session starts).
 2. Walk the non-deleted sessions in seq order. Each session's TMs are the initial TMs plus the accepted decisions made
    before it started whose proposal exists; its slot table comes from the prescription; proposals are derived from its
    logged sets with the engine in app.program.progression. Because everything a session produces is derived from
    its own events, deleting a session removes its proposals (and any TM they changed) and restoring it brings them back.

Rows in `Projection.rows` are what app.events.store writes to the cache tables.
"""
import copy
import hashlib
import json
from dataclasses import dataclass, field, replace
from typing import Iterable

from ..program.config_types import ProgramConfig
from ..program.position import position_for
from ..program.prescription import SessionPrescription, prescribe_session
from ..program.progression import derive_proposals, top_set_results

# Rest targets in seconds. `work` / `supplemental` are the defaults for every lift; "<lift>:work" / "<lift>:supplemental"
# override them for one lift (squat and deadlift rest longer: brief 5.8). Accessories 1:15, FSL 2:00, warm-ups 1:00.
DEFAULT_REST_TARGETS = {"bar": 60, "warmup": 60, "work": 180, "amrap": 240, "supplemental": 120, "accessory": 75,
                        "squat:work": 210, "deadlift:work": 210}


@dataclass(frozen=True)
class Ev:
    """An event as the projection sees it."""
    id: str
    type: str
    at: str                      # canonical device time (see models.device_time)
    program_id: str | None
    session_id: str | None
    payload: dict
    ord: int = 0                 # arrival order: not used by the projection

    @property
    def key(self) -> tuple[str, str]:
        return (self.at, self.id)


def default_settings(program: ProgramConfig) -> dict:
    return {
        "plate_inventory": [{"plate": e.plate, "count": e.count} for e in program.plates.inventory],
        "rest_targets": dict(DEFAULT_REST_TARGETS),
        "increments": {k: c.tm_increment for k, c in program.lifts.items()},
        "default_accessories": {},
        "rest_buzz": True,
        "second_buzz_offset_s": 180,
        "keep_awake": True,
        "program": program.id,
        "ha_hooks": {"start": True, "end": True, "rest": True},
    }


def apply_settings(settings: dict, changes: dict) -> dict:
    """A new settings dict with `changes` applied (dict settings merge key by key, null default clears)."""
    out = copy.deepcopy(settings)
    for k, v in changes.items():
        if k in ("rest_targets", "increments", "ha_hooks"):
            out[k] = {**out[k], **v}
        elif k == "default_accessories":
            merged = {**out[k], **v}
            out[k] = {a: n for a, n in merged.items() if n is not None}
        elif k == "plate_inventory":
            out[k] = sorted(({"plate": e["plate"], "count": e["count"]} for e in v), key=lambda e: -e["plate"])
        else:
            out[k] = v
    return out


def _switch_fill(program: ProgramConfig, old: dict, new: dict) -> dict:
    """After a program switch, a lift the settings know nothing about yet starts at its new program's increment
    (lifts both programs share keep what was set). Unknown program ids keep the startup program."""
    if new.get("program") == old.get("program"):
        return new
    target = program.resolve(new.get("program"))
    new["increments"] = {**{k: c.tm_increment for k, c in target.lifts.items()}, **new["increments"]}
    return new


_INC_CACHE: dict = {}
_PROGRAM_KEYS: dict[int, tuple] = {}


def program_key(program: ProgramConfig) -> str:
    """A digest of the whole program config, for memo keys. (id() alone could be reused by a different program once
    the first is garbage collected, so the program is kept referenced next to its digest.)"""
    entry = _PROGRAM_KEYS.get(id(program))
    if entry is None or entry[0] is not program:
        entry = _PROGRAM_KEYS[id(program)] = (program, hashlib.sha1(repr(program).encode()).hexdigest())
    return entry[1]


def program_with_increments(program: ProgramConfig, increments: dict) -> ProgramConfig:
    key = (program_key(program), tuple(sorted(increments.items())))
    cached = _INC_CACHE.get(key)
    if cached is None:
        lifts = {k: replace(c, tm_increment=float(increments.get(k, c.tm_increment))) for k, c in program.lifts.items()}
        cached = _INC_CACHE[key] = replace(program, lifts=lifts)
    return cached


@dataclass
class _Session:
    id: str
    seq: int
    started: Ev
    settings: dict
    ended: bool = False
    ended_at: str | None = None
    ended_key: tuple | None = None                # sort key of the FIRST session_ended: TMs decided before it are in force for its proposals
    ended_early: bool = False
    minimum: bool = False
    note: str | None = None
    deleted: bool = False
    deleted_at: str | None = None
    regs: dict[str, dict] = field(default_factory=dict)
    aux: dict[str, dict] = field(default_factory=dict)
    swaps: dict[str, str] = field(default_factory=dict)
    added: dict[str, dict] = field(default_factory=dict)


@dataclass
class Projection:
    rows: dict[str, list[dict]]
    sessions: dict[str, dict]                     # id -> sessions row
    slots: dict[str, dict[str, dict]]             # session id -> slot -> meta
    proposals: dict[str, dict]                    # key -> tm_proposals row
    tms: dict[str, float]                         # TM in force for the next session
    settings: dict
    next_seq: int
    in_progress: str | None
    aux_ids: dict[str, set]                       # session id -> live aux ids
    all_aux_ids: dict[str, set]
    accessory_keys: dict[str, set]                # session id -> added accessory keys
    ignored: dict[str, str]
    event_ids: set


def _slot_table(rx: SessionPrescription, added: dict[str, dict]) -> dict[str, dict]:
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
    for key in sorted(added):
        for i in range(1, added[key]["sets"] + 1):
            table[f"added:{key}:{i}"] = {"exercise": key, "kind": "accessory", "n": i, "ord": ord_, "pct": None,
                                         "tm": None, "amrap": False, "calibration": False}
            ord_ += 1
    return table


def project(events: Iterable[Ev], program: ProgramConfig) -> Projection:
    evs = sorted(events, key=lambda e: e.key)
    # A session's own events cannot happen before it started, whatever the device clocks say (an NTP step, a time-zone
    # fix, two devices with skew): they fold at-or-after their session_started (clamped to its time, original time and
    # id kept as the tie-break), so a set stamped before its start is never dropped.
    first_start: dict[str, Ev] = {}
    for e in evs:
        if e.type == "session_started" and e.session_id not in first_start:
            first_start[e.session_id] = e

    def fold_key(e: Ev) -> tuple:
        st = first_start.get(e.session_id) if e.session_id and e.type != "session_started" else None
        if st is not None and e.at <= st.at:
            return (st.at, 1, e.at, e.id)
        return (e.at, 0, e.at, e.id)

    evs_fold = sorted(evs, key=fold_key)
    settings = default_settings(program)
    sessions: dict[str, _Session] = {}
    decisions: dict[str, Ev] = {}
    suggestions: list[dict] = []
    ignored: dict[str, str] = {}

    # ---- level 1 -------------------------------------------------------------------------------------------
    for e in evs_fold:
        p, t = e.payload, e.type
        if t == "settings_changed":
            settings = _switch_fill(program, settings, apply_settings(settings, p["changes"]))
            continue
        if t == "suggestion_decided":
            applied = p.get("apply")
            if p["decision"] == "accept" and applied:
                settings = _switch_fill(program, settings, apply_settings(settings, applied))
            suggestions.append({"event_id": e.id, "suggestion_id": p["suggestion"], "kind": p["kind"],
                                "decision": p["decision"],
                                "applied_json": json.dumps(applied, sort_keys=True) if applied else None,
                                "decided_at": e.at})
            continue
        if t == "tm_proposal_decided":
            if p["proposal"] in decisions:
                ignored[e.id] = "proposal was already decided by an earlier decision"
            else:
                decisions[p["proposal"]] = e
            continue
        if t == "session_started":
            if e.session_id in sessions:
                ignored[e.id] = "session_started repeated for a known session"
            else:
                sessions[e.session_id] = _Session(e.session_id, p["seq"], e, copy.deepcopy(settings))
            continue
        s = sessions.get(e.session_id)
        if s is None:
            ignored[e.id] = "no session_started for this session"
            continue
        if t in ("set_logged", "set_corrected", "set_skipped", "set_unskipped", "set_cleared"):
            reg = s.regs.setdefault(p["slot"], {"reps": None, "weight": None, "prescribed_weight": None,
                                                "skipped": False, "skip_reason": None, "logged_at": e.at, "event": e.id})
            reg["event"], reg["logged_at"] = e.id, e.at
            if t == "set_logged":
                reg.update(reps=p["reps"], weight=p.get("weight"), prescribed_weight=p.get("prescribed_weight"),
                           skipped=False, skip_reason=None)
            elif t == "set_corrected":
                for f in ("reps", "weight"):
                    if f in p:
                        reg[f] = p[f]
                if "reps" in p:
                    reg["skipped"], reg["skip_reason"] = False, None
            elif t == "set_skipped":
                reg["skipped"], reg["skip_reason"] = True, p.get("reason")
            elif t == "set_cleared":
                reg.update(reps=None, weight=None, prescribed_weight=None, skipped=False, skip_reason=None)
            else:
                reg["skipped"], reg["skip_reason"] = False, None
        elif t == "aux_set_added":
            s.aux[p["aux_id"]] = {"exercise": p["exercise"], "weight": p.get("weight"), "reps": p["reps"],
                                  "note": p.get("note"), "added_at": e.at, "deleted": False}
        elif t == "aux_set_corrected":
            a = s.aux.get(p["aux_id"])
            if a is None:
                ignored[e.id] = "aux set unknown at this point in time"
            else:
                for f in ("reps", "weight"):
                    if f in p:
                        a[f] = p[f]
        elif t == "aux_set_deleted":
            if p["aux_id"] in s.aux:
                s.aux[p["aux_id"]]["deleted"] = True
            else:
                ignored[e.id] = "aux set unknown at this point in time"
        elif t == "accessory_swapped":
            s.swaps[p["accessory"]] = p["to"]
        elif t == "accessory_added":
            s.added.setdefault(p["key"], {"name": p["name"], "sets": p["sets"], "reps": p["reps"],
                                          "reps_max": p.get("reps_max"), "per_side": p.get("per_side", False)})
        elif t == "session_ended":
            if not s.ended:
                s.ended_key = e.key
            s.ended, s.ended_at = True, e.at
            s.ended_early, s.minimum, s.note = p.get("ended_early", False), p.get("minimum", False), p.get("note")
        elif t == "session_deleted":
            s.deleted, s.deleted_at = True, e.at
        elif t == "session_restored":
            s.deleted, s.deleted_at = False, None

    # ---- level 2 -------------------------------------------------------------------------------------------
    order = sorted(sessions.values(), key=lambda s: (s.seq, s.started.key))
    initial: dict[str, float] = {}
    for prog in (program, *program.all_programs.values()):       # the startup program's TMs lead; others fill in new lifts
        for lift in prog.lifts:
            initial.setdefault(lift, float(prog.starting_tms[lift]))
    startup = program
    proposals: dict[str, dict] = {}
    rows: dict[str, list[dict]] = {k: [] for k in (
        "sessions", "set_logs", "aux_sets", "session_accessories", "tm_proposals", "tm_history",
        "suggestion_decisions", "settings", "ignored_events")}
    slots_by_session: dict[str, dict] = {}
    accepted = sorted((d for d in decisions.values() if d.payload["decision"] == "accept"), key=lambda d: d.key)

    def decision_tm(d: Ev, prop: dict) -> float:
        return float(d.payload["tm"])

    for s in order:
        program = startup.resolve(s.settings.get("program"))        # each session keeps the program it was started on
        tms = dict(initial)
        for d in accepted:
            prop = proposals.get(d.payload["proposal"])
            if prop is not None and d.key < s.started.key:
                tms[prop["lift"]] = decision_tm(d, prop)
        pos = position_for(program, s.seq)
        rx = prescribe_session(program, tms, pos)
        table = _slot_table(rx, s.added)
        slots_by_session[s.id] = table
        rows["sessions"].append({
            "id": s.id, "seq": s.seq, "session_key": pos.session_key, "program_id": program.id,
            "macro_cycle": pos.macro_cycle, "block_key": pos.block_key, "wave": pos.wave, "started_at": s.started.at,
            "ended_at": s.ended_at, "ended": int(s.ended), "ended_early": int(s.ended_early), "minimum": int(s.minimum),
            "note": s.note, "deleted": int(s.deleted), "deleted_at": s.deleted_at,
            "tms_json": json.dumps(tms, sort_keys=True), "settings_json": json.dumps(s.settings, sort_keys=True)})
        logged: dict[str, tuple] = {}
        for slot in sorted(s.regs, key=lambda x: (table[x]["ord"] if x in table else 10**9, x)):
            reg = s.regs[slot]
            if slot not in table:
                ignored[reg["event"]] = f"unknown slot {slot!r} for this session"
                continue
            if reg["reps"] is None and not reg["skipped"]:
                continue
            t = table[slot]
            rows["set_logs"].append({
                "session_id": s.id, "slot": slot, "exercise": t["exercise"], "kind": t["kind"], "n": t["n"],
                "ord": t["ord"], "pct": t["pct"], "tm": t["tm"], "prescribed_weight": reg["prescribed_weight"],
                "weight": reg["weight"], "reps": reg["reps"], "amrap": int(t["amrap"]), "calibration": int(t["calibration"]),
                "skipped": int(reg["skipped"]), "skip_reason": reg["skip_reason"], "logged_at": reg["logged_at"]})
            counted = t["kind"] in ("work", "amrap") or not s.minimum      # minimum: only main sets count
            if counted and t["kind"] != "accessory" and not reg["skipped"] and reg["reps"] is not None:
                logged[slot] = (reg["weight"], reg["reps"])
        for aux_id in sorted(s.aux, key=lambda a: (s.aux[a]["added_at"], a)):
            a = s.aux[aux_id]
            if not a["deleted"]:
                rows["aux_sets"].append({"session_id": s.id, "aux_id": aux_id, "exercise": a["exercise"],
                                         "weight": a["weight"], "reps": a["reps"], "note": a["note"], "added_at": a["added_at"]})
        template = {a.key: a for a in program.sessions[pos.session_key].accessories}
        for key in sorted(s.swaps):
            if key in template or key in s.added:
                rows["session_accessories"].append({"session_id": s.id, "key": key, "name": s.swaps[key], "added": 0,
                                                    "sets": None, "reps": None, "reps_max": None, "per_side": 0}
                                                   if key not in s.added else _added_row(s, key, s.swaps[key]))
        for key in sorted(s.added):
            if key not in s.swaps:
                rows["session_accessories"].append(_added_row(s, key, s.added[key]["name"]))

        if s.deleted or not s.ended:
            continue
        loaded = _loaded_top_weights(program, rx, s.settings["plate_inventory"], logged) if logged else {}
        results = top_set_results(rx, logged, loaded)
        prog = program_with_increments(program, s.settings["increments"])
        # Proposals are built on the TMs in force when the session ENDED, not when it started: a bump accepted while the
        # session was under way must be part of the base, or the next block-end proposal re-proposes it and one bump is lost.
        tms_end = dict(tms)
        for d in accepted:
            prop = proposals.get(d.payload["proposal"])
            if prop is not None and s.ended_key is not None and d.key < s.ended_key:
                tms_end[prop["lift"]] = decision_tm(d, prop)
        for p in derive_proposals(prog, pos, tms_end, results):
            key = f"{p.reason}:{p.lift}:{s.id}"
            proposals[key] = {
                "id": key, "lift": p.lift, "current_tm": float(p.current_tm), "proposed_tm": float(p.proposed_tm),
                "reason": p.reason, "trigger_seq": s.seq, "trigger_session": s.id,
                "detail_json": json.dumps(dict(p.detail), sort_keys=True), "status": "pending",
                "created_at": s.ended_at, "decided_at": None, "applied_tm": None, "decision_event": None}

    # proposal statuses: decided > superseded (a later proposal exists for the lift) > pending
    by_lift: dict[str, list[dict]] = {}
    for prop in proposals.values():
        by_lift.setdefault(prop["lift"], []).append(prop)
    for lst in by_lift.values():
        lst.sort(key=lambda r: (r["trigger_seq"], r["created_at"], r["id"]))
        for prop in lst[:-1]:
            prop["status"] = "superseded"
    for key, d in decisions.items():
        prop = proposals.get(key)
        if prop is None:
            ignored[d.id] = "proposal does not exist (its session is deleted or was never ended)"
            continue
        prop["status"] = "accepted" if d.payload["decision"] == "accept" else "held"
        prop["decided_at"], prop["decision_event"] = d.at, d.id
        if prop["status"] == "accepted":
            prop["applied_tm"] = decision_tm(d, prop)
    program = startup
    lift_ix = {lift: i for i, lift in enumerate(initial)}
    rows["tm_proposals"] = sorted(proposals.values(), key=lambda r: (r["trigger_seq"], r["created_at"], lift_ix[r["lift"]], r["id"]))

    live = [s for s in order if not s.deleted]
    next_seq = max((s.seq for s in live), default=-1) + 1
    tms_now = dict(initial)
    hist = [{"idx": i, "lift": lift, "tm": initial[lift], "effective_from_seq": 0, "set_at": None, "source": "initial",
             "proposal_id": None} for i, lift in enumerate(initial)]
    for d in accepted:
        prop = proposals.get(d.payload["proposal"])
        if prop is None:
            continue
        tm = decision_tm(d, prop)
        tms_now[prop["lift"]] = tm
        eff = max((s.seq for s in live if s.started.key < d.key), default=-1) + 1
        manual = (d.payload.get("proposed_tm") or prop["proposed_tm"]) != d.payload["tm"]
        hist.append({"idx": len(hist), "lift": prop["lift"], "tm": tm, "effective_from_seq": eff, "set_at": d.at,
                     "source": "manual" if manual else "accepted", "proposal_id": prop["id"]})
    rows["tm_history"] = hist
    rows["suggestion_decisions"] = suggestions
    rows["settings"] = [{"key": k, "value_json": json.dumps(v, sort_keys=True)} for k, v in sorted(settings.items())]
    rows["ignored_events"] = [{"event_id": k, "reason": v} for k, v in sorted(ignored.items())]
    open_ = [s for s in live if not s.ended]
    return Projection(
        rows=rows, sessions={r["id"]: r for r in rows["sessions"]}, slots=slots_by_session, proposals=proposals,
        tms=tms_now, settings=settings, next_seq=next_seq, in_progress=open_[-1].id if open_ else None,
        aux_ids={s.id: {a for a, v in s.aux.items() if not v["deleted"]} for s in order},
        all_aux_ids={s.id: set(s.aux) for s in order},
        accessory_keys={s.id: set(s.added) for s in order}, ignored=ignored, event_ids={e.id for e in evs})


def _added_row(s: _Session, key: str, name: str) -> dict:
    a = s.added[key]
    return {"session_id": s.id, "key": key, "name": name, "added": 1, "sets": a["sets"], "reps": a["reps"],
            "reps_max": a["reps_max"], "per_side": int(a["per_side"])}


_LOADED_CACHE: dict = {}


def _loaded_top_weights(program: ProgramConfig, rx: SessionPrescription, inventory: list[dict], logged: dict) -> dict[str, float]:
    """slot -> the weight the plate plan loads for each lift's TOP set (what the payload showed), never what the client
    claims it was prescribed. Needed only for the TM-test "lighter than prescribed" rule and for a top set logged
    without a weight; planning is memoised because it is the one slow step."""
    from ..services.payload import plan_lift, plate_inventory
    out: dict[str, float] = {}
    for lp in rx.lifts:
        main = [x for x in lp.sets if x.main]
        if not main or main[-1].slot not in logged:
            continue
        top = main[-1].slot
        weight = logged[top][0]
        if rx.position.scheme_kind != "tm_test" and weight:
            continue
        key = (program_key(program), lp.lift, lp.tm, rx.position.block_key, rx.position.wave, json.dumps(inventory, sort_keys=True))
        loads = _LOADED_CACHE.get(key)
        if loads is None:
            plan = plan_lift(program, lp, plate_inventory(program, inventory))
            loads = _LOADED_CACHE[key] = {x.slot: ld.weight for x, ld in zip(lp.sets, plan.loads)}
        out[top] = float(loads[top])
    return out
