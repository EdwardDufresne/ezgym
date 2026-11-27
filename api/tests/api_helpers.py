"""Helpers shared by the chunk 3 API tests."""
import json
import uuid as uuidlib
from datetime import datetime, timedelta, timezone

PREFIX = "/api/v2"
PERFORMED = "2026-11-26T18:02:11Z"


def new_uuid() -> str:
    return str(uuidlib.uuid4())


def get(client, path, **kw):
    r = client.get(PREFIX + path, **kw)
    base = path.split("?")[0]
    if r.status_code == 200 and base in ("/tm-proposals", "/program", "/tm-history"):
        data = _legacy_view(client, base, r.json())
        r.json = lambda **_: data
    return r


def raw_get(client, path, **kw):
    """GET without the legacy view (string proposal ids, `idx` in the TM history): what the API really returns."""
    return client.get(PREFIX + path, **kw)


def legacy_ids(client) -> dict:
    """Proposals have string ids ("reason:lift:session") now. The older oracle-style tests number them 1, 2, 3 in
    creation order; this per-client registry gives them those numbers so the tests keep checking the same rules."""
    ids = client.__dict__.setdefault("_legacy_ids", {})
    for p in client.get(PREFIX + "/tm-proposals", params={"status": "all"}).json()["proposals"]:
        ids.setdefault(p["id"], len(ids) + 1)
    return ids


def _legacy_view(client, base, data):
    ids = legacy_ids(client)
    if base == "/tm-proposals":
        data = {"proposals": [{**p, "id": ids[p["id"]]} for p in data["proposals"]]}
    elif base == "/program":
        data = {**data, "pending_proposals": [{**p, "id": ids[p["id"]]} for p in data["pending_proposals"]]}
    else:
        data = {"history": [{**{k: v for k, v in h.items() if k != "idx"}, "id": h["idx"] + 1,
                             "proposal_id": ids.get(h["proposal_id"]) if h["proposal_id"] else None}
                            for h in data["history"]]}
    return data


_clock = [0]


def tick() -> str:
    """A strictly increasing device time (ms precision), as a real client must produce."""
    _clock[0] += 1
    return (datetime(2026, 11, 26, 18, 0, 0, tzinfo=timezone.utc) + timedelta(milliseconds=_clock[0])).strftime(
        "%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def eid(base: str, *parts) -> str:
    """Deterministic event id, so replaying the same logical write is a duplicate."""
    return str(uuidlib.uuid5(uuidlib.UUID(base), ":".join(str(p) for p in parts)))


def post_events(client, events):
    r = client.post(PREFIX + "/events", json={"events": events})
    assert r.status_code == 200, r.text
    return r.json()


def event(type_, payload, *, session_id=None, id=None, at=None) -> dict:
    ev = {"id": id or new_uuid(), "type": type_, "at": at or tick(), "payload": payload}
    if session_id:
        ev["session_id"] = session_id
    return ev


def _err(status, code, message="", **extra):
    return _Resp(status, {"detail": {"code": code, "message": message, **extra}})


class _Resp:
    """Looks like a TestClient response for the legacy-shaped write helpers below."""

    def __init__(self, status_code, body):
        self.status_code, self._body = status_code, body
        self.text = json.dumps(body)

    def json(self):
        return self._body


def _proposals(client):
    return client.get(PREFIX + "/tm-proposals", params={"status": "all"}).json()["proposals"]


def _legacy_props(client, uuid):
    ids = legacy_ids(client)
    return [{**p, "id": ids[p["id"]]} for p in _proposals(client) if p["trigger_session"] == uuid]


def post_session(client, body):
    """Legacy-shaped "log a whole session" write, translated into events on the one write path (POST /events)."""
    try:
        uuid = str(uuidlib.UUID(body["client_uuid"]))
    except ValueError:
        return _err(422, "invalid_uuid")
    slots = [s["slot"] for s in body["sets"]]
    if len(set(slots)) != len(slots):
        dup = next(s for s in slots if slots.count(s) > 1)
        return _err(422, "duplicate_slot", f"slot {dup!r} appears more than once", slot=dup)
    nxt = client.get(PREFIX + "/sessions/next").json()
    seq = body.get("seq")
    if uuid in _STORED and seq is None:             # a seq-less replay re-sends what the first attempt resolved to
        seq = _STORED[uuid]["session"]["seq"]
        body = dict(body, session_key=_STORED[uuid]["session"]["session_key"])
    if seq is None:
        seq = nxt["seq"]
        if body["session_key"] in nxt_keys(client) and body["session_key"] != nxt["session_key"]:
            return _err(409, "session_not_due", "retry once the sessions before it are logged", expected_seq=seq,
                        expected_session_key=nxt["session_key"])
    valid = {s["slot"] for l in nxt["lifts"] for s in l["sets"]} | {sl for a in nxt["accessories"] for sl in a["slots"]}
    if seq == nxt["seq"] and body["session_key"] == nxt["session_key"]:
        bad = next((s for s in slots if s not in valid), None)
        if bad:
            return _err(422, "unknown_slot", f"slot {bad!r} is not part of this session", slot=bad)
    evs = [event("session_started", {"seq": seq, "session_key": body["session_key"]}, session_id=uuid,
                 id=eid(uuid, "started"))]
    for s in body["sets"]:
        p = {"slot": s["slot"], "reps": s["reps"]}
        if s.get("weight") is not None:
            p["weight"] = s["weight"]
        if s.get("prescribed_weight") is not None:
            p["prescribed_weight"] = s["prescribed_weight"]
        evs.append(event("set_logged", p, session_id=uuid, id=eid(uuid, "set", s["slot"])))
    end = {"minimum": bool(body.get("minimum"))}
    if body.get("note"):
        end["note"] = body["note"]
    evs.append(event("session_ended", end, session_id=uuid, id=eid(uuid, "ended")))
    res = client.post(PREFIX + "/events", json={"events": evs})
    assert res.status_code == 200, res.text
    first = res.json()["results"][0]
    if first["status"] == "duplicate":                                                        # a replay: the server kept
        d = client.get(PREFIX + f"/history/{uuid}").json()                                    # one copy; answer as the old
        stored = _STORED.get(uuid) or {"session": _session_body(d, _PERFORMED.get(uuid)),     # API did, with the first body
                                       "new_proposals": _legacy_props(client, uuid), "next": _next(client)}
        return _Resp(200, {**stored, "duplicate": True})
    if first["status"] != "accepted":
        code = first.get("code")
        status = {"seq_conflict": 409, "seq_gap": 409, "uuid_reuse": 409, "session_mismatch": 422,
                  "unknown_session_key": 422}.get(code, 422)
        extra = {k: v for k, v in first.items() if k not in ("id", "status", "code", "message")}
        return _err(status, code, first.get("message", ""), **extra)
    d = client.get(PREFIX + f"/history/{uuid}").json()
    _PERFORMED[uuid] = _iso_z(body.get("performed_at"))
    out = {"duplicate": False, "session": _session_body(d, _PERFORMED[uuid]),
           "new_proposals": _legacy_props(client, uuid), "next": _next(client)}
    _STORED[uuid] = out
    return _Resp(201, out)


def nxt_keys(client):
    return ["A", "B"]


def _next(client):
    n = client.get(PREFIX + "/sessions/next").json()
    return {"seq": n["seq"], "session_key": n["session_key"]}


_PERFORMED: dict[str, str | None] = {}
_STORED: dict[str, dict] = {}        # the first response per session uuid: the old API replayed it verbatim


def _iso_z(value):
    if not value:
        return None
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    dt = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt
    try:
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except OverflowError:
        return None


def _session_body(d, performed_at):
    counted = d["sets_logged"] if not d["minimum"] else sum(
        1 for t in d["prescription"]["lifts"] for s in t["sets"] if s["kind"] in ("work", "amrap") and s["log"]["status"] == "logged")
    return {"id": d["id"], "seq": d["seq"], "session_key": d["session_key"], "client_uuid": d["id"],
            "performed_at": performed_at, "minimum": d["minimum"], "sets_logged": d["sets_logged"],
            "sets_counted": counted}


def post_decision(client, proposal_id, body):
    """Legacy-shaped Accept/Hold, translated into a tm_proposal_decided event."""
    try:
        if int(proposal_id) < 1:
            return _err(422, "bad_id")
    except ValueError:
        pass
    ids = legacy_ids(client)
    by_number = {n: key for key, n in ids.items()}
    key = by_number.get(proposal_id) if isinstance(proposal_id, int) or str(proposal_id).isdigit() else str(proposal_id)
    key = by_number.get(int(proposal_id)) if str(proposal_id).isdigit() else key
    props = {p["id"]: p for p in _proposals(client)}
    prop = props.get(key)
    if prop is None:
        return _err(404, "proposal_not_found", f"no proposal {proposal_id}")
    payload = {"proposal": prop["id"], "decision": body["decision"]}
    if body["decision"] == "accept":
        payload["tm"] = body["tm"] if body.get("tm") is not None else prop["proposed_tm"]
        payload["proposed_tm"] = prop["proposed_tm"]
    elif body.get("tm") is not None:
        payload["tm"] = body["tm"]                 # the event model refuses this: hold takes no tm
    if body.get("confirm") is not None:
        payload["confirm"] = body["confirm"]
    res = post_events(client, [event("tm_proposal_decided", payload, id=body["client_uuid"])])["results"][0]
    after = {p["id"]: p for p in _proposals(client)}[prop["id"]]
    if res["status"] == "rejected":
        code = res["code"]
        status = {"already_decided": 409, "uuid_reuse": 409}.get(code, 422)
        extra = {k: v for k, v in res.items() if k not in ("id", "status", "code", "message")}
        return _err(status, code, res.get("message", ""), **extra)
    dup = res["status"] == "duplicate" or prop["status"] == after["status"] and prop["status"] != "pending"
    return _Resp(200, {"duplicate": dup, "proposal": {**after, "id": ids[after["id"]]}, "tm_applied": after["applied_tm"]})


def post(client, path, body):
    if path == "/sessions":
        return post_session(client, body)
    if path.startswith("/tm-proposals/") and path.endswith("/decision"):
        return post_decision(client, path.split("/")[2], body)
    return client.post(PREFIX + path, json=body)


def next_payload(client) -> dict:
    r = get(client, "/sessions/next")
    assert r.status_code == 200, r.text
    return r.json()


def lift_sets(payload, lift) -> list[dict]:
    return next(l for l in payload["lifts"] if l["lift"] == lift)["sets"]


def top_slot(payload, lift) -> str:
    return [s["slot"] for s in lift_sets(payload, lift) if s["main"]][-1]


def build_body(payload, *, overrides=None, only=None, uuid=None, seq="payload", minimum=False, note=None,
               performed_at=PERFORMED) -> dict:
    """A POST /sessions body for the prescription in `payload`.

    Every set is logged as prescribed (loaded weight, target reps) unless `only` (a collection of slots)
    restricts it. `overrides` maps slot -> reps or (weight, reps).
    """
    overrides = overrides or {}
    sets = []

    def add(slot, weight, reps):
        if only is not None and slot not in only:
            return
        ov = overrides.get(slot)
        if isinstance(ov, tuple):
            weight, reps = ov
        elif ov is not None:
            reps = ov
        sets.append({"slot": slot, "prescribed_weight": weight, "weight": weight, "reps": reps})

    for lift in payload["lifts"]:
        for s in lift["sets"]:
            add(s["slot"], s["weight"], s["reps"])
    for a in payload["accessories"]:
        for slot in a["slots"]:
            if only is None or slot in only:
                reps = overrides.get(slot, a["reps"])
                sets.append({"slot": slot, "weight": None, "reps": reps})
    return {"client_uuid": uuid or new_uuid(), "seq": payload["seq"] if seq == "payload" else seq,
            "session_key": payload["session_key"], "performed_at": performed_at, "minimum": minimum,
            "note": note, "sets": sets}


def log_next(client, *, overrides=None, only=None, uuid=None, minimum=False, expect=201):
    """GET the next payload, log it (as prescribed unless overridden), return the response JSON."""
    body = build_body(next_payload(client), overrides=overrides, only=only, uuid=uuid, minimum=minimum)
    r = post(client, "/sessions", body)
    assert r.status_code == expect, r.text
    return r.json()


def decide(client, proposal_id, decision="accept", *, tm=None, uuid=None, confirm=None):
    body = {"client_uuid": uuid or new_uuid(), "decision": decision, "tm": tm}
    if confirm is not None:
        body["confirm"] = confirm
    return post(client, f"/tm-proposals/{proposal_id}/decision", body)


def accept_all_pending(client):
    for p in get(client, "/tm-proposals").json()["proposals"]:
        assert decide(client, p["id"]).status_code == 200


def weights(payload, lift) -> list[float]:
    return [s["weight"] for s in lift_sets(payload, lift)]


def work_weights(payload, lift) -> list[float]:
    return [s["weight"] for s in lift_sets(payload, lift) if s["kind"] in ("work", "amrap")]


def cost_vector(payload, lift):
    """(total_changes, avoided_sets, total_deviation, total_plates) of one lift's plate plan."""
    sets = lift_sets(payload, lift)
    return (sum(s["plates"]["changes"] for s in sets),
            sum("avoided_plate" in s["plates"]["flags"] for s in sets),
            sum(abs(s["weight"] - s["nominal_weight"]) for s in sets),
            sum(p["count"] for s in sets for p in s["plates"]["per_side"]))


def assert_payload_invariants(payload, program):
    """Plate-plan invariants (plan 7.2) for every lift of a next-session payload."""
    bar = program.plates.bar
    pairs = {e.plate: e.count // 2 for e in program.plates.inventory}
    for lift in payload["lifts"]:
        prev: dict[float, int] = {}
        for s in lift["sets"]:
            plates = s["plates"]
            stack = {p["plate"]: p["count"] for p in plates["per_side"]}
            assert [p["plate"] for p in plates["per_side"]] == sorted(stack, reverse=True)
            assert s["weight"] == bar + 2 * sum(p * c for p, c in stack.items())
            assert s["weight"] >= bar
            assert all(c <= pairs[p] for p, c in stack.items())
            delta = {p["plate"]: p["count"] for p in plates["delta"]}
            flat = lambda st: [pl for pl, c in sorted(st.items(), reverse=True) for _ in range(c)]  # noqa: E731
            removed = {p: c for p, c in ((d["plate"], d["count"]) for d in plates["removed"])}
            added = {p: c for p, c in ((d["plate"], d["count"]) for d in plates["added"])}
            assert plates["changes"] == sum(removed.values()) + sum(added.values())   # moves, not |delta|
            old_flat = flat(prev)
            assert old_flat[:len(old_flat) - sum(removed.values())] + flat(added) == flat(stack)
            recon = dict(prev)
            for p, c in delta.items():
                recon[p] = recon.get(p, 0) + c
            assert {p: c for p, c in recon.items() if c} == stack
            prev = stack
            assert plates["text"] == (" + ".join(f"{p:g}" for p, c in stack.items() for _ in range(c)) or "bar")
