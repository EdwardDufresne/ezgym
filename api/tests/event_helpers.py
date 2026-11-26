"""Helpers for tests that talk to the event API directly (no legacy translation)."""
import uuid

from tests.api_helpers import PREFIX, event, new_uuid, post_events, raw_get as get, tick


def send(client, *events):
    """POST the events as one batch, return the per-event results."""
    return post_events(client, list(events))["results"]


def one(client, ev) -> dict:
    return send(client, ev)[0]


def start(client, *, seq=None, key=None, sid=None, id=None):
    """session_started for the next session (or the given seq/key). Returns (session_id, next payload)."""
    nxt = get(client, "/sessions/next").json()
    sid = sid or new_uuid()
    r = one(client, event("session_started", {"seq": nxt["seq"] if seq is None else seq,
                                              "session_key": key or nxt["session_key"]}, session_id=sid, id=id))
    assert r["status"] == "accepted", r
    return sid, nxt


def set_events(sid, payload, *, reps=None, calibration_extra=0, skip=()):
    """set_logged events for every prescribed lift set of `payload`, as prescribed (calibration sets get extra reps)."""
    out = []
    for lift in payload["lifts"]:
        for s in lift["sets"]:
            if s["slot"] in skip:
                continue
            r = (reps or {}).get(s["slot"], s["reps"] + (calibration_extra if s["calibration"] else 0))
            out.append(event("set_logged", {"slot": s["slot"], "reps": r, "weight": s["weight"],
                                            "prescribed_weight": s["weight"]}, session_id=sid))
    return out


def accessory_events(sid, payload, reps=10):
    return [event("set_logged", {"slot": slot, "reps": reps}, session_id=sid)
            for a in payload["accessories"] for slot in a["slots"]]


def do_session(client, *, calibration_extra=0, reps=None, end=None, minimum=False):
    """Start, log everything as prescribed, end. Returns (session_id, payload)."""
    sid, nxt = start(client)
    evs = set_events(sid, nxt, reps=reps, calibration_extra=calibration_extra) + accessory_events(sid, nxt)
    evs.append(event("session_ended", end or {"minimum": minimum}, session_id=sid))
    res = send(client, *evs)
    assert all(r["status"] == "accepted" for r in res), [r for r in res if r["status"] != "accepted"]
    return sid, nxt


def pending(client):
    return get(client, "/tm-proposals").json()["proposals"]


def decide_event(prop, decision="accept", **kw):
    p = {"proposal": prop["id"], "decision": decision}
    if decision == "accept":
        p["tm"] = kw.pop("tm", prop["proposed_tm"])
        p["proposed_tm"] = prop["proposed_tm"]
    p.update(kw)
    return event("tm_proposal_decided", p)


def state(client) -> dict:
    return get(client, "/state").json()


def detail(client, sid) -> dict:
    r = get(client, f"/history/{sid}")
    assert r.status_code == 200, r.text
    return r.json()
