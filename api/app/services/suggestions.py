"""Server-derived suggestions (accessory double progression and rest targets), docs/api-v2.md "Suggestions".

Nothing here writes. Suggestions are a pure function of the projection tables plus the raw set_logged timestamps, so
they are never stored: they are recomputed per read and always agree with the log. Decisions arrive as
`suggestion_decided` events and live in `suggestion_decisions`; an id that was decided (accepted or kept) is no longer
pending. The server is the only place that derives them; the phone only shows and decides.

Ids carry the evidence, so "keep dismisses until the evidence changes" falls out of the id:
  accessory:<name slug>:<session id>        the session whose sets hit the top of the rep range
  rest:<key>:<current s>:<proposed s>      key = lift:kind for work/FSL ("squat:work"), else the kind; the target in force and the proposal; a different median gives a new id
"""
import json
import re
import sqlite3
import statistics
from fractions import Fraction

from ..program.config_types import ProgramConfig

# ---- accessory double progression -----------------------------------------------------------------------------
POWERBLOCK_MIN, POWERBLOCK_MAX = 5.0, 50.0
BAR = 45.0
MAX_LOAD = 700.0

# ---- rest targets ------------------------------------------------------------------------------------------------
REST_SESSIONS = 3              # sessions looked at, per rest kind
REST_MIN_SAMPLES = 4           # gaps needed across those sessions before anything is suggested
REST_MIN_SESSIONS = 2          # finished sessions the gaps must come from (one session is one evening, not a habit)
REST_OUTLIER_X = 2             # a rest longer than this many times the larger of the target in force and the median rest is an interruption, dropped before the median
REST_DIFF_S = 30               # median must differ from the target by at least this much
REST_ROUND_S = 15
# A log gap is rest plus the next set itself (unrack, reps, re-rack, plate changes), because a set is logged when it
# ends. Seconds taken off a gap per kind of the NEXT set, so a lifter who obeys the timer measures about the target.
SET_DURATION_S = {"bar": 20, "warmup": 30, "work": 45, "amrap": 60, "supplemental": 45, "accessory": 40}
GAP_MIN_S, GAP_MAX_S = 10, 20 * 60     # a gap outside this is a batch-logged set or a break, not a rest
REST_LOOKBACK_SESSIONS = 8
PER_LIFT_KINDS = ("work", "supplemental")
REST_LABEL = {"bar": "Empty-bar", "warmup": "Warm-up", "work": "Work set", "amrap": "AMRAP set",
              "supplemental": "FSL set", "accessory": "Accessory"}


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def fmt_clock(secs: int) -> str:
    return f"{secs // 60}:{secs % 60:02d}"


def _num(w: float) -> str:
    return f"{w:g}"


# ------------------------------------------------------------------------------------------------ loadable weights
def powerblock_loadable(w: float) -> bool:
    """Elite USA 90 stage 1: handle 5, shells of 10 (15, 25, 35, 45), up to two 2.5 lb adders, 50 lb per hand."""
    if w < POWERBLOCK_MIN or w > POWERBLOCK_MAX:
        return False
    band = 0 if w < 15 else int((w - 15) // 10) + 1
    base = 5.0 if band == 0 else 15.0 + (band - 1) * 10
    adders = (w - base) / 2.5
    return adders in (0, 1, 2)


def _per_side_sums(inventory: list[dict]) -> list[Fraction]:
    sums = {Fraction(0)}
    for e in inventory:
        pairs, plate = e["count"] // 2, Fraction(str(e["plate"]))
        if pairs <= 0:
            continue
        sums = {s + k * plate for s in sums for k in range(pairs + 1)}
    return sorted(sums)


def next_loadable(equipment: str | None, weight: float, inventory: list[dict]) -> float | None:
    """The next weight above `weight` the equipment can load, or None (bodyweight, unknown, or already at the top)."""
    if equipment == "powerblock":
        w = weight
        while w < POWERBLOCK_MAX:
            w = round(w + 2.5, 2)
            if powerblock_loadable(w):
                return w
        return None
    if equipment in ("pulley", "barbell"):
        base = Fraction(0) if equipment == "pulley" else Fraction(str(BAR))
        for s in _per_side_sums(inventory):
            total = base + 2 * s
            if total > Fraction(str(weight)) and total <= Fraction(str(MAX_LOAD)):
                return float(total)
        return None
    return None


# ------------------------------------------------------------------------------------------------ helpers
def _settings(conn: sqlite3.Connection) -> dict:
    return {r["key"]: json.loads(r["value_json"]) for r in conn.execute("SELECT * FROM settings")}


def _decisions(conn: sqlite3.Connection) -> dict[str, dict]:
    """suggestion id -> its decision (the first one wins, like proposals)."""
    out: dict[str, dict] = {}
    for r in conn.execute("SELECT * FROM suggestion_decisions ORDER BY decided_at, event_id"):
        out.setdefault(r["suggestion_id"], {"decision": r["decision"], "kind": r["kind"], "decided_at": r["decided_at"]})
    return out


def _ended_sessions(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute("SELECT * FROM sessions WHERE deleted = 0 AND ended = 1 ORDER BY seq, started_at").fetchall()


def _accessory_facts(conn: sqlite3.Connection, program: ProgramConfig, s: sqlite3.Row) -> list[dict]:
    """Every accessory of one ended session with what was lifted: name, rep range, equipment, sets (logged rows)."""
    template = {a.key: a for a in program.sessions[s["session_key"]].accessories}
    rows = {r["key"]: r for r in conn.execute("SELECT * FROM session_accessories WHERE session_id = ?", (s["id"],))}
    defaults = json.loads(s["settings_json"]).get("default_accessories", {})
    catalog = {c.name: c for c in program.catalog}
    logs: dict[str, list[sqlite3.Row]] = {}
    for r in conn.execute("SELECT * FROM set_logs WHERE session_id = ? AND kind = 'accessory' AND skipped = 0 AND reps IS NOT NULL ORDER BY ord", (s["id"],)):
        logs.setdefault(r["exercise"], []).append(r)
    out = []
    for key in sorted(set(template) | {k for k, r in rows.items() if r["added"]}):
        row, t = rows.get(key), template.get(key)
        if row is not None and row["added"]:
            name, sets, reps, reps_max = row["name"], row["sets"], row["reps"], row["reps_max"]
            cat = catalog.get(name)
            equipment = cat.equipment if cat else None
        else:
            name = row["name"] if row is not None else defaults.get(key, t.name)
            sets = t.sets
            if name == t.name:
                reps, reps_max, equipment = t.reps, t.reps_max, t.equipment
            else:
                cat = catalog.get(name)
                reps, reps_max, equipment = (cat.reps, cat.reps_max, cat.equipment) if cat else (t.reps, t.reps_max, None)
        out.append({"key": key, "name": name, "sets": sets, "reps": reps, "reps_max": reps_max, "equipment": equipment,
                    "logs": logs.get(key, [])})
    return out


def _clean_top(f: dict) -> float | None:
    """The one weight every set was lifted at when all sets hit the top of the rep range, else None."""
    logs = f["logs"]
    top = f["reps_max"] or f["reps"]
    if len(logs) != f["sets"] or any(r["skipped"] or r["reps"] is None or r["reps"] < top for r in logs):
        return None
    weights = {r["weight"] for r in logs}
    if len(weights) != 1 or None in weights or next(iter(weights)) <= 0:
        return None
    return float(next(iter(weights)))


def _latest_accessory_sessions(conn: sqlite3.Connection, program: ProgramConfig) -> dict[str, tuple[sqlite3.Row, dict]]:
    """name -> (newest ended session, facts) in which that accessory had any logged set."""
    latest: dict[str, tuple[sqlite3.Row, dict]] = {}
    for s in _ended_sessions(conn):                       # oldest first, so the newest wins
        for f in _accessory_facts(conn, program, s):
            if f["logs"]:
                latest[f["name"]] = (s, f)
    return latest


# ------------------------------------------------------------------------------------------------ accessories
def accessory_suggestions(conn: sqlite3.Connection, program: ProgramConfig, inventory: list[dict]) -> list[dict]:
    out = []
    for name, (s, f) in _latest_accessory_sessions(conn, program).items():
        weight = _clean_top(f)
        if weight is None:
            continue
        nxt = next_loadable(f["equipment"], weight, inventory)
        if nxt is None:
            continue
        bottom, top = f["reps"], f["reps_max"] or f["reps"]
        out.append({
            "id": f"accessory:{slug(name)}:{s['id']}", "kind": "accessory", "title": name, "accessory": name,
            "was": f"{_num(weight)} lb", "now": f"{_num(nxt)} lb", "current": weight, "proposed": nxt,
            "reps": bottom, "session_id": s["id"], "seq": s["seq"],
            "detail": f"All {f['sets']} sets hit {top} reps at {_num(weight)} lb. Next time {_num(nxt)} lb, back to {bottom} reps.",
            "apply": None})
    return out


def accessory_next(conn: sqlite3.Connection, program: ProgramConfig, inventory: list[dict] | None = None) -> dict[str, float]:
    """Accepted accessory bumps still in effect: name -> the weight to start from next time. In effect until that
    accessory is lifted again (after that the phone's own memory of what was lifted is the truth)."""
    inventory = inventory if inventory is not None else _settings(conn)["plate_inventory"]
    decisions = _decisions(conn)
    out = {}
    for sg in accessory_suggestions(conn, program, inventory):
        d = decisions.get(sg["id"])
        if d and d["decision"] == "accept":
            out[sg["accessory"]] = sg["proposed"]
    return out


# ------------------------------------------------------------------------------------------------ rest
def _rest_samples(conn: sqlite3.Connection, program: ProgramConfig, sessions: list[sqlite3.Row]) -> dict[str, dict[str, list[int]]]:
    """kind -> session id -> gaps (seconds) between a logged set and the next one, attributed to the kind of the
    earlier set (that is the rest timer that ran), less an allowance for the time the later set took
    (SET_DURATION_S, by the later set's kind). Only pairs of one exercise, or a main lift and its paired
    accessory, count: a move to another lift is not a rest. FSL straight into its partner has no timer at all."""
    from datetime import datetime
    out: dict[str, dict[str, list[int]]] = {}
    for s in sessions:
        slots = {r["slot"]: r for r in conn.execute(
            "SELECT * FROM set_logs WHERE session_id = ? AND skipped = 0 AND reps IS NOT NULL", (s["id"],))}
        last: dict[str, str] = {}
        for e in conn.execute("SELECT device_time, payload_json FROM events WHERE type = 'set_logged' AND session_id = ? "
                              "ORDER BY device_time, id", (s["id"],)):
            slot = json.loads(e["payload_json"])["slot"]
            if slot in slots:
                last[slot] = e["device_time"]            # a re-logged slot keeps its newest time
        seq = sorted(last.items(), key=lambda kv: kv[1])
        partner = {a.key: a.pairs_with for a in program.sessions[s["session_key"]].accessories if a.pairs_with}

        def related(a, b) -> bool:
            if a["exercise"] == b["exercise"]:
                return True
            for acc, lift in ((a, b), (b, a)):
                p = partner.get(acc["exercise"])
                if acc["kind"] == "accessory" and p is not None and lift["exercise"] == p.lift:
                    return True
            return False

        for (sa, ta), (sb, tb) in zip(seq, seq[1:]):
            a, b = slots[sa], slots[sb]
            if not related(a, b):
                continue
            if a["kind"] == "supplemental" and b["kind"] == "accessory":
                continue                                  # straight into the partner: no rest timer ran
            gap = (datetime.fromisoformat(tb.replace("Z", "+00:00")) - datetime.fromisoformat(ta.replace("Z", "+00:00"))).total_seconds()
            if GAP_MIN_S <= gap <= GAP_MAX_S:
                allowance = SET_DURATION_S.get(b["kind"], 0)
                pair = partner.get(a["exercise"]) if a["kind"] == "accessory" else None
                if pair is not None and b["kind"] == "supplemental" and b["exercise"] == pair.lift:
                    # superset pair: the timer after the partner is the lift's FSL rest, and the next FSL set AND its partner set
                    # were both done (then tapped together) inside this gap
                    key = f"{pair.lift}:supplemental" if pair.lift in program.lifts else "supplemental"
                    allowance += SET_DURATION_S["accessory"]
                else:
                    ak = "amrap" if a["kind"] == "work" and a["calibration"] else a["kind"]   # week-1 calibration set: the AMRAP timer ran
                    # work and FSL rests have a target per lift (Settings), so they are measured per lift
                    key = f"{a['exercise']}:{ak}" if ak in PER_LIFT_KINDS and a["exercise"] in program.lifts else ak
                out.setdefault(key, {}).setdefault(s["id"], []).append(round(max(gap - allowance, 0)))
    return out


def rest_suggestions(conn: sqlite3.Connection, program: ProgramConfig, settings: dict) -> list[dict]:
    sessions = _ended_sessions(conn)[-REST_LOOKBACK_SESSIONS:]
    samples = _rest_samples(conn, program, sessions)
    order = {s["id"]: i for i, s in enumerate(sessions)}
    out = []
    keys = [(kind, kind, label) for kind, label in REST_LABEL.items()]
    for lift_key, lift in program.lifts.items():
        for kind in PER_LIFT_KINDS:
            keys.append((f"{lift_key}:{kind}", kind, f"{lift.name} {'FSL' if kind == 'supplemental' else 'work'}"))
    for key, kind, label in keys:
        per = samples.get(key)
        if not per:
            continue
        targets = settings["rest_targets"]
        current = int(targets.get(key, targets.get(kind, 0)))
        ids = sorted(per, key=order.get)[-REST_SESSIONS:]
        # a 6 minute "rest" among 2 minute rests is a phone call. Judged against the lifter's own rests too (the median of all of them), not only the
        # target: otherwise rests that run past 2x the target drop out entirely and a longer-rest suggestion could never appear.
        every = [g for i in ids for g in per[i]]
        limit = REST_OUTLIER_X * max(current, statistics.median(every) if every else 0)
        kept = {i: [g for g in per[i] if g <= limit] for i in ids}
        ids = [i for i in ids if kept[i]]
        gaps = [g for i in ids for g in kept[i]]
        if len(ids) < REST_MIN_SESSIONS or len(gaps) < REST_MIN_SAMPLES:
            continue
        median = statistics.median(gaps)
        proposed = int(round(median / REST_ROUND_S)) * REST_ROUND_S
        if abs(median - current) < REST_DIFF_S or proposed == current or proposed <= 0:
            continue
        out.append({
            "id": f"rest:{key}:{current}:{proposed}", "kind": "rest", "title": f"{label} rest", "rest_kind": kind,
            "was": fmt_clock(current), "now": fmt_clock(proposed), "current": current, "proposed": proposed,
            "detail": f"Median {fmt_clock(int(round(median)))} between sets over the last {len(ids)} session{'s' if len(ids) > 1 else ''} "
                      f"({len(gaps)} rests). Target is {fmt_clock(current)}.",
            "samples": len(gaps), "sessions": len(ids), "median": float(median),
            "apply": {"rest_targets": {key: proposed}}})
    return out


# ------------------------------------------------------------------------------------------------ public
def all_suggestions(conn: sqlite3.Connection, program: ProgramConfig) -> list[dict]:
    """Every derived suggestion with `status` (pending | accepted | kept)."""
    settings = _settings(conn)
    decisions = _decisions(conn)
    out = rest_suggestions(conn, program, settings) + accessory_suggestions(conn, program, settings["plate_inventory"])
    for sg in out:
        d = decisions.get(sg["id"])
        sg["status"] = "pending" if d is None else ("accepted" if d["decision"] == "accept" else "kept")
    return out


def pending_suggestions(conn: sqlite3.Connection, program: ProgramConfig) -> list[dict]:
    return [s for s in all_suggestions(conn, program) if s["status"] == "pending"]
