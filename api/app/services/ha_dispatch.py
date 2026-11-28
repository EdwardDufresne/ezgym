"""Turns freshly accepted events into Home Assistant hook posts (see app.ha_hooks and docs/ha-hooks.md).

Called after the ingest transaction has committed. Never raises: a hook problem must not block event ingest.
"""
import json
import logging
import sqlite3
from datetime import datetime, timezone
from typing import Any

from ..events.models import device_time, parse_event
from ..ha_hooks import HaHooks, is_fresh
from ..plates import format_stack
from ..program.config_types import ProgramConfig
from ..timeutil import iso_z
from .payload import build_next_session
from .state import read_settings

log = logging.getLogger("ezgym.ha")


def _parse_device_time(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)


def _next_set(conn: sqlite3.Connection, program: ProgramConfig, session_id: str, slot: str, now: datetime) -> tuple[dict, str] | None:
    """The next unlogged, unskipped slot after `slot` in the session's prescription order, with its plates.
    Order: each lift's sets in session-template order, then the accessories. Returns (body, logged kind)."""
    pay = build_next_session(conn, program, now=now)
    if pay.get("session_id") != session_id:
        return None
    order: list[dict] = []
    for lift in pay["lifts"]:
        for s in lift["sets"]:
            order.append({"slot": s["slot"], "kind": s["kind"], "exercise": lift["lift"], "name": lift["name"],
                          "weight": s["weight"], "reps": s["reps"], "reps_max": s["reps_max"], "amrap": s["amrap"],
                          "plates": s["plates"]["per_side"], "plates_text": s["plates"]["text"]})
    for a in pay["accessories"]:
        for i, sl in enumerate(a["slots"], start=1):
            order.append({"slot": sl, "kind": "accessory", "exercise": a["key"], "name": a["name"], "weight": None,
                          "reps": a["reps"], "reps_max": a["reps_max"], "amrap": False, "plates": [], "plates_text": "",
                          "per_side": a["per_side"]})
    idx = next((i for i, o in enumerate(order) if o["slot"] == slot), None)
    if idx is None:
        return None
    done = {r["slot"] for r in conn.execute("SELECT slot FROM set_logs WHERE session_id = ?", (session_id,))}
    nxt = next((o for o in order[idx + 1:] if o["slot"] not in done), None)
    if nxt is None:
        return None
    return nxt, order[idx]["kind"]


def _message(n: dict) -> str:
    reps = f"{n['reps']}{'+' if n['amrap'] else ''}" if n["reps_max"] in (None, n["reps"]) else f"{n['reps']}-{n['reps_max']}"
    if n["weight"] is None:
        return f"{n['name']}: {reps} reps"
    text = f"{n['name']}: {n['weight']:g} lb x {reps}"
    return text + f" (per side: {n['plates_text']})" if n["plates_text"] else text


def dispatch(hooks: HaHooks, conn: sqlite3.Connection, program: ProgramConfig, raw_events: list[Any],
             results: list[dict], now: datetime) -> None:
    """Fire hooks for the accepted events of one batch. Swallows every error."""
    try:
        _dispatch(hooks, conn, program, raw_events, results, now)
    except Exception as exc:
        log.warning("ha dispatch failed: %s", type(exc).__name__)


def _dispatch(hooks, conn, program, raw_events, results, now) -> None:
    accepted = []
    for raw, res in zip(raw_events, results):
        if res.get("status") != "accepted":
            continue
        try:
            ev, payload = parse_event(raw)
        except Exception:
            continue
        accepted.append((ev, payload))
    if not accepted:
        return
    settings = read_settings(conn)
    toggles = settings.get("ha_hooks", {})
    last_set = None
    for ev, payload in accepted:
        at = device_time(ev.at)
        if ev.type == "set_logged":
            hooks.cancel_rest(since=at)
            if last_set is None or at > last_set[2]:
                last_set = (ev, payload, at)
        elif ev.type == "session_ended":
            hooks.cancel_rest()
        if ev.type not in ("session_started", "session_ended") or not is_fresh(ev.at, now):
            continue
        hook = "start" if ev.type == "session_started" else "end"
        if not toggles.get(hook, True) or not hooks.configured(hook):
            continue
        row = conn.execute("SELECT seq, session_key FROM sessions WHERE id = ?", (str(ev.session_id),)).fetchone()
        body = {"event": ev.type, "session_id": str(ev.session_id), "at": iso_z(ev.at)}
        if row is not None:
            body |= {"seq": row["seq"], "session_key": row["session_key"],
                     "title": program.sessions[row["session_key"]].name}
        if hook == "end":
            body["ended_early"] = bool(payload.get("ended_early"))
        hooks.fire(hook, body)
    if last_set is None:
        return
    ev, payload, at = last_set
    if not toggles.get("rest", True) or not hooks.configured("rest") or not is_fresh(ev.at, now):
        return
    # a session_ended later in the same batch means no rest-end notification
    if any(e.type == "session_ended" and e.session_id == ev.session_id and device_time(e.at) > at for e, _ in accepted):
        return
    sid = str(ev.session_id)
    found = _next_set(conn, program, sid, payload["slot"], now)
    if found is None:
        return
    nxt, kind = found
    targets = settings["rest_targets"]
    rest_s = int(targets.get(f"{nxt['exercise']}:{kind}", targets.get(kind, 0)))      # a per-lift target (Settings) beats the kind's
    body = {"event": "rest_end", "session_id": sid, "logged_slot": payload["slot"], "rest_seconds": rest_s,
            "next": {"slot": nxt["slot"], "exercise": nxt["exercise"], "name": nxt["name"], "kind": nxt["kind"],
                     "weight": nxt["weight"], "reps": nxt["reps"], "reps_max": nxt["reps_max"], "amrap": nxt["amrap"],
                     "plates_per_side": nxt["plates"], "plates_text": nxt["plates_text"]},
            "message": _message(nxt)}
    delay = (_parse_device_time(at) - now).total_seconds() + rest_s
    hooks.schedule_rest(delay, body, event_at=at)
