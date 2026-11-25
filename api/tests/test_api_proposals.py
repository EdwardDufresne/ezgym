"""Chunk 3: TM proposals list, Accept/Hold, history, and the effect on the next prescription (plan 7.3)."""
import pytest

from tests.api_helpers import (
    accept_all_pending, decide, get, log_next, new_uuid, next_payload, post, work_weights,
)

CAL_A = {"squat:work:3": (205.0, 6), "bench:work:3": (152.5, 6)}
CAL_B = {"deadlift:work:3": (270.0, 5), "press:work:3": (90.0, 7)}


@pytest.fixture
def two_sessions(client):
    """Sessions 0 and 1 logged: four pending calibration proposals (squat 220, bench 165, deadlift 285, press 100)."""
    log_next(client, overrides=CAL_A)
    log_next(client, overrides=CAL_B)
    return {p["lift"]: p for p in get(client, "/tm-proposals").json()["proposals"]}


def history(client, lift=None):
    return get(client, "/tm-history", params={"lift": lift} if lift else None).json()["history"]


def test_empty_list_on_fresh_database(client):
    for status in ("pending", "accepted", "held", "superseded", "all"):
        assert get(client, "/tm-proposals", params={"status": status}).json() == {"proposals": []}


def test_four_pending_after_two_sessions(client, two_sessions):
    r = get(client, "/tm-proposals").json()["proposals"]
    assert [(p["lift"], p["current_tm"], p["proposed_tm"], p["status"]) for p in r] == [
        ("squat", 240.0, 220.0, "pending"), ("bench", 180.0, 165.0, "pending"),
        ("deadlift", 315.0, 285.0, "pending"), ("press", 105.0, 100.0, "pending")]
    assert [p["id"] for p in r] == [1, 2, 3, 4] and all(p["reason"] == "calibration" for p in r)
    assert [p["trigger_seq"] for p in r] == [0, 0, 1, 1]
    assert get(client, "/tm-proposals", params={"status": "all"}).json()["proposals"] == r
    assert get(client, "/tm-proposals", params={"status": "held"}).json()["proposals"] == []


def test_bad_status_filter(client):
    assert get(client, "/tm-proposals", params={"status": "nope"}).status_code == 422


def test_accept_applies_tm_from_next_session(client, two_sessions, db):
    r = decide(client, two_sessions["squat"]["id"])
    assert r.status_code == 200
    body = r.json()
    assert body["duplicate"] is False and body["tm_applied"] == 220.0
    assert body["proposal"]["status"] == "accepted" and body["proposal"]["decided_at"] == "2026-11-26T18:00:00Z"
    h = history(client, "squat")
    assert [(x["tm"], x["effective_from_seq"], x["source"], x["proposal_id"]) for x in h] == [
        (240.0, 0, "initial", None), (220.0, 2, "accepted", two_sessions["squat"]["id"])]
    assert get(client, "/program").json()["tms"]["squat"]["tm"] == 220.0
    # the session already logged keeps the TM it was prescribed with
    assert db.execute("SELECT tm FROM set_logs WHERE slot = 'squat:work:3'").fetchone()[0] == 240.0


def test_hold_changes_nothing(client, two_sessions):
    r = decide(client, two_sessions["bench"]["id"], "hold")
    assert r.status_code == 200
    assert r.json()["tm_applied"] is None and r.json()["proposal"]["status"] == "held"
    assert len(history(client, "bench")) == 1
    assert get(client, "/program").json()["tms"]["bench"]["tm"] == 180.0
    assert [p["id"] for p in get(client, "/tm-proposals", params={"status": "held"}).json()["proposals"]] == [two_sessions["bench"]["id"]]
    assert len(get(client, "/tm-proposals").json()["proposals"]) == 3


def test_accept_twice_with_new_uuid_is_duplicate(client, two_sessions):
    pid = two_sessions["squat"]["id"]
    decide(client, pid)
    r = decide(client, pid)
    assert r.status_code == 200 and r.json()["duplicate"] is True and r.json()["tm_applied"] == 220.0
    assert len(history(client, "squat")) == 2


def test_hold_twice_is_duplicate(client, two_sessions):
    pid = two_sessions["bench"]["id"]
    decide(client, pid, "hold")
    r = decide(client, pid, "hold")
    assert r.status_code == 200 and r.json()["duplicate"] is True and r.json()["tm_applied"] is None


def test_hold_after_accept_conflicts(client, two_sessions):
    pid = two_sessions["squat"]["id"]
    decide(client, pid)
    r = decide(client, pid, "hold")
    assert r.status_code == 409 and r.json()["detail"]["code"] == "already_decided"
    assert r.json()["detail"]["proposal_status"] == "accepted"
    r = decide(client, two_sessions["bench"]["id"], "hold")
    r = decide(client, two_sessions["bench"]["id"], "accept")
    assert r.status_code == 409 and r.json()["detail"]["code"] == "already_decided"
    assert len(history(client, "bench")) == 1


def test_replaying_the_same_uuid(client, two_sessions):
    u = new_uuid()
    pid = two_sessions["squat"]["id"]
    first = decide(client, pid, uuid=u)
    again = decide(client, pid, uuid=u)
    assert again.status_code == 200 and again.json() == {**first.json(), "duplicate": True}
    assert len(history(client, "squat")) == 2
    third = post(client, f"/tm-proposals/{pid}/decision", {"client_uuid": u, "decision": "hold"})     # replay wins
    assert third.status_code == 200 and third.json()["proposal"]["status"] == "accepted"


def test_replay_of_a_duplicate_decision(client, two_sessions):
    pid = two_sessions["squat"]["id"]
    decide(client, pid)
    u = new_uuid()
    a = decide(client, pid, uuid=u)
    b = decide(client, pid, uuid=u)
    assert a.json()["duplicate"] is True and b.json() == a.json()


def test_uuid_cannot_be_reused_for_another_proposal(client, two_sessions):
    u = new_uuid()
    decide(client, two_sessions["squat"]["id"], uuid=u)
    r = decide(client, two_sessions["bench"]["id"], uuid=u)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "uuid_reuse"
    assert len(history(client, "bench")) == 1


def test_manual_override_must_be_on_the_lift_step(client, two_sessions):
    pid = two_sessions["squat"]["id"]
    r = decide(client, pid, tm=217.5)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_tm"
    assert len(history(client, "squat")) == 1
    assert get(client, "/tm-proposals", params={"status": "pending"}).json()["proposals"][0]["status"] == "pending"
    r = decide(client, pid, tm=215)
    assert r.status_code == 200 and r.json()["tm_applied"] == 215.0
    assert [(x["tm"], x["source"]) for x in history(client, "squat")][-1] == (215.0, "manual")


def test_override_equal_to_proposal_counts_as_accepted(client, two_sessions):
    r = decide(client, two_sessions["squat"]["id"], tm=220)
    assert r.status_code == 200
    assert history(client, "squat")[-1]["source"] == "accepted"


def test_bench_override_uses_2_5_step(client, two_sessions):
    pid = two_sessions["bench"]["id"]
    assert decide(client, pid, tm=166.0).status_code == 422
    assert decide(client, pid, tm=167.5).json()["tm_applied"] == 167.5


@pytest.mark.parametrize("tm", [0, -5, 1501])
def test_nonpositive_or_huge_override_is_422(client, two_sessions, tm):
    assert decide(client, two_sessions["squat"]["id"], tm=tm).status_code == 422


def test_hold_with_tm_is_rejected(client, two_sessions):
    assert decide(client, two_sessions["squat"]["id"], "hold", tm=220).status_code == 422


def test_bad_decision_value(client, two_sessions):
    r = post(client, f"/tm-proposals/{two_sessions['squat']['id']}/decision", {"client_uuid": new_uuid(), "decision": "maybe"})
    assert r.status_code == 422


def test_unknown_proposal_is_404(client, two_sessions):
    r = decide(client, 999)
    assert r.status_code == 404 and r.json()["detail"]["code"] == "proposal_not_found"


def test_superseded_proposal_cannot_be_decided(client, two_sessions):
    """A cycle-end proposal replaces the undecided calibration one."""
    for _ in range(4):
        log_next(client)
    sup = get(client, "/tm-proposals", params={"status": "superseded"}).json()["proposals"]
    assert [p["lift"] for p in sup] == ["squat", "bench", "deadlift", "press"]
    r = decide(client, sup[0]["id"])
    assert r.status_code == 409 and r.json()["detail"] == {
        "code": "already_decided", "message": f"proposal {sup[0]['id']} is already superseded", "proposal_status": "superseded"}
    r = decide(client, sup[0]["id"], "hold")
    assert r.status_code == 409


def test_next_prescription_uses_accepted_tms(client, two_sessions):
    decide(client, two_sessions["squat"]["id"])
    decide(client, two_sessions["bench"]["id"])
    p = next_payload(client)
    assert (p["seq"], p["session_key"], p["block"]["wave_number"]) == (2, "A", 2)
    assert p["tms"] == {"squat": 220.0, "bench": 165.0}
    assert work_weights(p, "squat") == [155, 175, 200]
    assert work_weights(p, "bench") == [115, 132.5, 147.5]
    sup = [s for l in p["lifts"] for s in l["sets"] if s["kind"] == "supplemental"]
    assert [(s["lift"] if "lift" in s else s["slot"].split(":")[0], s["weight"]) for s in sup] == \
        [("squat", 155.0)] * 5 + [("bench", 115.0)] * 5
    assert p["pending_proposal_count"] == 2          # deadlift and press are still undecided


def test_held_bench_keeps_old_tm(client, two_sessions):
    decide(client, two_sessions["squat"]["id"])
    decide(client, two_sessions["bench"]["id"], "hold")
    p = next_payload(client)
    assert work_weights(p, "squat") == [155, 175, 200]
    assert work_weights(p, "bench") == [125, 145, 162.5]


def test_undecided_proposals_never_block_training(client, two_sessions):
    p = next_payload(client)
    assert p["tms"]["squat"] == 240.0 and p["pending_proposal_count"] == 4
    assert log_next(client)["session"]["seq"] == 2


def test_accept_after_more_sessions_applies_from_then_on(client, two_sessions):
    log_next(client)                                 # seq 2 logged under TM 240
    decide(client, two_sessions["squat"]["id"])
    assert history(client, "squat")[-1]["effective_from_seq"] == 3
    log_next(client)                                 # seq 3 (B) unaffected
    p = next_payload(client)                         # seq 4 A wave 3: squat TM 220 -> 75/85/95 %
    assert (p["seq"], p["tms"]["squat"]) == (4, 220.0)
    assert work_weights(p, "squat") == [165, 185, 210]


def test_accept_all_helper_and_history_order(client, two_sessions):
    accept_all_pending(client)
    assert [(h["lift"], h["tm"], h["effective_from_seq"]) for h in history(client)][4:] == [
        ("squat", 220.0, 2), ("bench", 165.0, 2), ("deadlift", 285.0, 2), ("press", 100.0, 2)]
    assert [h["id"] for h in history(client)] == list(range(1, 9))
    assert get(client, "/tm-proposals").json()["proposals"] == []
    accepted = get(client, "/tm-proposals", params={"status": "accepted"}).json()["proposals"]
    assert len(accepted) == 4 and all(p["decided_at"] for p in accepted)


def test_concurrent_accepts_apply_once(client, two_sessions):
    import threading
    pid = two_sessions["squat"]["id"]
    barrier = threading.Barrier(10)
    out = []

    def go():
        barrier.wait()
        out.append(decide(client, pid))

    ts = [threading.Thread(target=go) for _ in range(10)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert [r.status_code for r in out] == [200] * 10
    assert sorted(r.json()["duplicate"] for r in out) == [False] + [True] * 9
    assert len(history(client, "squat")) == 2
