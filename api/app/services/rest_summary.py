"""Rest-timer telemetry, derived (never stored): per session paused time and per set real rest.

Input is the raw event list as the export shows it (`at` = device time, `ord`, `type`, `session_id`, `payload`) and the
sessions rows. Nothing here touches the projection: `rest_event`s are exported, not decided on. deploy/vault_export.py
carries a copy of this logic (it must run without the app package); a test keeps the two exports identical.

Per set: `gap_s` is the time since the previous logged set of the session, `paused_s` the part of that gap the rest timer
was paused, `rest_s` = gap - paused (null for a session's first set: no rest came before it), `hidden_s` the part the app
was in the background (informational, not subtracted). A pause or a hidden spell with no matching resume / visible event
ends at the next logged set (pause) or the session's last event (hidden). `telemetry` is false for sessions without any
rest_event (older sessions): their rest_s still includes the set itself.
"""
import os
from datetime import datetime, timezone

DEFAULT_TZ = "America/Los_Angeles"
WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def local_tz(name: str | None = None):
    """The zone weekday / time of day are reported in: EZGYM_TZ, default America/Los_Angeles (UTC if unavailable)."""
    from zoneinfo import ZoneInfo
    try:
        return ZoneInfo(name or os.environ.get("EZGYM_TZ") or DEFAULT_TZ)
    except Exception:
        return timezone.utc


def _t(s: str) -> float:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()


def _overlap(spans, lo: float, hi: float) -> float:
    return sum(max(0.0, min(b, hi) - max(a, lo)) for a, b in spans)


def _spans(evs, open_kind, close_kind, closers, end):
    """[(start, end)] for open_kind ... close_kind pairs; an open span also ends at any `closers` event or at `end`."""
    spans, start = [], None
    for e in evs:
        kind = e["payload"].get("kind") if e["type"] == "rest_event" else None
        if start is None:
            start = e["t"] if kind == open_kind else None
        elif kind == close_kind or e["type"] in closers:
            spans.append((start, max(start, e["t"]))); start = None
    if start is not None:
        spans.append((start, max(start, end)))
    return spans


def rest_summary(events: list[dict], sessions: list[dict], tz=None) -> list[dict]:
    tz = tz or local_tz()
    by: dict[str, list[dict]] = {}
    for e in events:
        if e.get("session_id") and e["type"] in ("rest_event", "set_logged", "set_skipped", "set_unskipped", "set_cleared", "set_corrected",
                                                  "session_ended"):
            by.setdefault(e["session_id"], []).append({**e, "t": _t(e["at"])})
    out = []
    for s in sorted(sessions, key=lambda r: (r["seq"], r["started_at"])):
        evs = sorted(by.get(s["id"], []), key=lambda e: (e["t"], e["ord"]))
        start = _t(s["started_at"])
        end = max([e["t"] for e in evs] + [start])
        logged: dict[str, tuple[float, str]] = {}     # slot -> (when, device time text) its current value was logged
        skipped: set[str] = set()
        for e in evs:
            slot = e["payload"].get("slot")
            if e["type"] == "set_logged":
                logged[slot] = (e["t"], e["at"]); skipped.discard(slot)
            elif e["type"] == "set_skipped":
                skipped.add(slot)
            elif e["type"] == "set_corrected":     # reps in a correction un-skip the slot, and log it again after a set_cleared (as the projection does)
                if "reps" in e["payload"]:
                    skipped.discard(slot)
                    if slot not in logged:
                        logged[slot] = (e["t"], e["at"])
            elif e["type"] == "set_unskipped":
                skipped.discard(slot)
            elif e["type"] == "set_cleared":
                logged.pop(slot, None); skipped.discard(slot)
        pauses = _spans(evs, "pause", "resume", ("set_logged", "session_ended"), end)
        hidden = _spans(evs, "app_hidden", "app_visible", ("session_ended",), end)
        sets, prev = [], None
        for slot, (at, at_s) in sorted(logged.items(), key=lambda kv: (kv[1][0], kv[0])):
            if slot in skipped:
                continue
            row = {"slot": slot, "logged_at": at_s, "gap_s": None, "paused_s": None, "hidden_s": None, "rest_s": None}
            if prev is not None:
                gap, paused = at - prev, _overlap(pauses, prev, at)
                row.update(gap_s=round(gap), paused_s=round(paused), hidden_s=round(_overlap(hidden, prev, at)),
                           rest_s=round(gap - paused))
            sets.append(row); prev = at
        local = datetime.fromtimestamp(start, tz)
        rest_evs = [e for e in evs if e["type"] == "rest_event"]
        out.append({"session_id": s["id"], "seq": s["seq"], "deleted": s["deleted"], "started_at": s["started_at"],
                    "weekday": WEEKDAYS[local.weekday()], "local_time": local.strftime("%H:%M"),
                    "telemetry": bool(rest_evs),
                    "paused_s": round(sum(b - a for a, b in pauses)), "hidden_s": round(sum(b - a for a, b in hidden)),
                    "target_reached": sum(1 for e in rest_evs if e["payload"].get("kind") == "target_reached"),
                    "sets": sets})
    return out
