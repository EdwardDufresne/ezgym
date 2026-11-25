"""Helpers shared by the chunk 3 API tests."""
import uuid as uuidlib

PREFIX = "/api/v2"
PERFORMED = "2026-11-26T18:02:11Z"


def new_uuid() -> str:
    return str(uuidlib.uuid4())


def get(client, path, **kw):
    return client.get(PREFIX + path, **kw)


def post(client, path, body):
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
