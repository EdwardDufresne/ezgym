"""Review r2 of chunk 3 (data, sync, API): randomised model check plus targeted probes.

The model below is written from docs/spec-v2.md and plan section 6 only (exact Fraction arithmetic,
round half up). It reuses the r1 position/prescription oracle for expected weights, never production
code. Tests that FAIL are confirmed defects; the message names the rule that is broken.
"""
import copy
import json
import math
import random
import sqlite3
import threading
from fractions import Fraction as F

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.api_helpers import build_body, decide, get, lift_sets, new_uuid, next_payload, post, top_slot
from tests.test_review_data_r1 import (START_TMS, SESSION_LIFTS, STEP, assert_payload_matches_oracle,
                                       oracle_lift_sets, oracle_position, payload_lift_sets, rhu)

INC = {"squat": F(10), "bench": F(5), "deadlift": F(10), "press": F(5)}


def ceil_step(x, step):
    return math.ceil(F(x) / step) * step


def floor_step(x, step):
    return math.floor(F(x) / step) * step


class Model:
    """Independent model of TM history, proposals and session count."""

    def __init__(self):
        self.count = 0
        self.hist = [(l, F(t), 0, "initial", None) for l, t in START_TMS.items()]   # lift, tm, eff, source, pid
        self.props = {}            # id -> dict
        self.next_id = 1

    def tm_at(self, lift, seq):
        rows = [h for h in self.hist if h[0] == lift and h[2] <= seq]
        return rows[-1][1]          # appended in id order; latest eff wins because eff never decreases

    def all_tms(self, seq):
        return {l: self.tm_at(l, seq) for l in START_TMS}

    def derive(self, seq, tops, presc):
        """tops: lift -> (weight, reps) of the logged top set (weight > 0); presc: lift -> prescribed (loaded) weight."""
        pos = oracle_position(seq)
        tms = self.all_tms(seq)
        lifts = SESSION_LIFTS[pos["session_key"]]
        out = []
        if seq < 2:
            for lift in lifts:
                if lift not in tops:
                    continue
                w, reps = tops[lift]
                tm, step = tms[lift], STEP[lift]
                if reps < 5:
                    prop = rhu(tm * 90 / 100, step)
                else:
                    raw = F(str(w)) * (1 + F(reps + 2, 30)) * 85 / 100          # RIR-adjusted: reps + 2
                    lo, hi = rhu(tm * 90 / 100, step), floor_step(tm * 110 / 100, step)
                    prop = min(max(rhu(raw, step), lo), hi)
                if prop != tm:
                    out.append((lift, tm, prop, "calibration"))
        if pos["is_block_end"] and pos["kind"] in ("leader", "anchor"):
            out += [(l, tms[l], tms[l] + INC[l], "cycle_end") for l in START_TMS]
        if pos["kind"] == "tm_test":
            for lift in lifts:
                if lift in tops and (tops[lift][1] < 3 or F(str(tops[lift][0])) < F(str(presc[lift]))):
                    out.append((lift, tms[lift], rhu(tms[lift] * 90 / 100, STEP[lift]), "tm_test_fail"))
        return out

    def log(self, seq, tops, presc):
        new = []
        for lift, cur, prop, reason in self.derive(seq, tops, presc):
            for p in self.props.values():
                if p["lift"] == lift and p["status"] == "pending":
                    p["status"] = "superseded"
            p = {"id": self.next_id, "lift": lift, "current_tm": cur, "proposed_tm": prop, "reason": reason,
                 "trigger_seq": seq, "status": "pending"}
            self.props[self.next_id] = p
            self.next_id += 1
            new.append(copy.deepcopy(p))
        self.count += 1
        return new

    def decide(self, pid, decision, tm=None):
        p = self.props[pid]
        assert p["status"] == "pending"
        if decision == "accept":
            applied = p["proposed_tm"] if tm is None else F(str(tm))
            manual = tm is not None and applied != p["proposed_tm"]
            self.hist.append((p["lift"], applied, self.count, "manual" if manual else "accepted", pid))
            p["status"] = "accepted"
            return float(applied)
        p["status"] = "held"
        return None


def prop_tuple(p):
    return (p["lift"], F(str(p["current_tm"])), F(str(p["proposed_tm"])), p["reason"], p["trigger_seq"])


def prop_tuple_m(p):
    return (p["lift"], p["current_tm"], p["proposed_tm"], p["reason"], p["trigger_seq"])


def check_payload(payload, seq, tms):
    """Full r1 oracle check when every TM is sane; nominal weights only when a TM is so low that the 45 lb
    bar floor pushes a warm-up more than 5 lb off its exact value (a spec rule, not a defect)."""
    if all(t >= 110 for t in tms.values()):
        assert_payload_matches_oracle(payload, seq, tms)
        return
    assert payload["seq"] == seq
    for lift in SESSION_LIFTS[oracle_position(seq)["session_key"]]:
        assert payload_lift_sets(payload, lift) == oracle_lift_sets(seq, lift, tms[lift]), (seq, lift)


def run_random(client, seed, n_sessions):
    rnd = random.Random(seed)
    m = Model()
    posted = []                # (uuid, body, stored first response json)
    decisions = []             # (pid, uuid, body, stored response)
    for seq in range(n_sessions):
        payload = next_payload(client)
        tms = m.all_tms(seq)
        check_payload(payload, seq, tms)
        assert payload["pending_proposal_count"] == sum(p["status"] == "pending" for p in m.props.values())
        # choose top-set results for each lift of the session
        overrides, tops, presc_w = {}, {}, {}
        for lift in SESSION_LIFTS[payload["session_key"]]:
            slot = top_slot(payload, lift)
            presc = next(s for s in lift_sets(payload, lift) if s["slot"] == slot)
            roll = rnd.random()
            if roll < 0.15:
                continue                               # top set not logged: no proposal for the lift
            weight = presc["weight"] if roll < 0.6 else float(rnd.choice(range(95, 400, 5)))
            reps = rnd.choice([0, 1, 2, 2, 3, 4, 5, 5, 6, 8, 9, 11, 13, 15])
            overrides[slot] = (weight, reps)
            tops[lift] = (weight, reps)
            presc_w[lift] = presc["weight"]
        only = None
        if rnd.random() < 0.3:                         # a "minimum" session: main sets only
            only = {s["slot"] for l in payload["lifts"] for s in l["sets"] if s["main"]}
            only &= set(overrides) | {s["slot"] for l in payload["lifts"] for s in l["sets"] if s["main"]}
        body = build_body(payload, overrides=overrides, only=only, minimum=only is not None)
        # drop the top slot if we decided not to log it
        for lift in SESSION_LIFTS[payload["session_key"]]:
            if lift not in tops:
                body["sets"] = [s for s in body["sets"] if s["slot"] != top_slot(payload, lift)]
        # a premature future-seq post is a clean 409 and changes nothing
        gap = dict(body, client_uuid=new_uuid(), seq=seq + 1 + rnd.randrange(3),
                   session_key="AB"[(seq + 1) % 2], sets=[])
        r = post(client, "/sessions", gap)
        assert r.status_code == 409 and r.json()["detail"]["code"] == "seq_gap", r.text
        assert r.json()["detail"]["expected_seq"] == seq
        r = post(client, "/sessions", body)
        assert r.status_code == 201, r.text
        out = r.json()
        want = m.log(seq, tops, presc_w)
        assert [prop_tuple(p) for p in out["new_proposals"]] == [prop_tuple_m(p) for p in want], (seed, seq)
        assert all(p["status"] == "pending" for p in out["new_proposals"])
        assert out["next"] == {"seq": seq + 1, "session_key": "AB"[(seq + 1) % 2]}
        posted.append((body["client_uuid"], body, out))
        # random replays of any earlier session (late / duplicate delivery) change nothing
        for uuid, b, first in rnd.sample(posted, min(2, len(posted))):
            r = post(client, "/sessions", b)
            assert r.status_code == 200
            assert r.json() == {**first, "duplicate": True}
        # random decisions on pending proposals
        pend = [p for p in m.props.values() if p["status"] == "pending"]
        rnd.shuffle(pend)
        for p in pend[:rnd.randrange(0, len(pend) + 1)]:
            how = rnd.choice(["accept", "accept", "hold", "manual"])
            uuid = new_uuid()
            tm = None
            if how == "manual":
                step = STEP[p["lift"]]
                tm = float(F(p["current_tm"]) + step * rnd.choice([-4, -1, 1, 3, 6]))
            r = decide(client, p["id"], "hold" if how == "hold" else "accept", tm=tm, uuid=uuid, confirm=True)
            assert r.status_code == 200, r.text
            applied = m.decide(p["id"], "hold" if how == "hold" else "accept", tm)
            assert r.json()["tm_applied"] == applied
            decisions.append((p["id"], uuid, {"decision": "hold" if how == "hold" else "accept", "tm": tm}, r.json()))
            # replay the same decision uuid: stored body, no second history row
            r2 = decide(client, p["id"], "hold" if how == "hold" else "accept", tm=tm, uuid=uuid, confirm=True)
            assert r2.status_code == 200 and r2.json() == {**r.json(), "duplicate": True}
        # deciding something already decided is a 409 (other decision) or a duplicate (same decision)
        if decisions:
            pid, _, b, first = rnd.choice(decisions)
            st = m.props[pid]["status"]
            other = "hold" if st == "accepted" else "accept"
            r = decide(client, pid, other)
            assert r.status_code == 409 and r.json()["detail"]["code"] == "already_decided"
    # final state agrees with the model
    api_props = get(client, "/tm-proposals?status=all").json()["proposals"]
    assert [(p["id"], p["status"], prop_tuple(p)) for p in api_props] == \
        [(i, p["status"], (p["lift"], p["current_tm"], p["proposed_tm"], p["reason"], p["trigger_seq"]))
         for i, p in sorted(m.props.items())]
    hist = get(client, "/tm-history").json()["history"]
    assert [(h["lift"], F(str(h["tm"])), h["effective_from_seq"], h["source"], h["proposal_id"]) for h in hist] == m.hist
    st = get(client, "/program").json()
    assert st["completed_sessions"] == n_sessions
    assert {l: F(str(v["tm"])) for l, v in st["tms"].items()} == m.all_tms(n_sessions)
    check_payload(next_payload(client), n_sessions, m.all_tms(n_sessions))


@pytest.mark.parametrize("seed", [1, 2, 3, 4])
def test_random_session_and_decision_traffic_matches_independent_model(client, seed):
    run_random(client, seed, 46)       # a bit over two macro cycles (22 sessions each)


# ---------------------------------------------------------------------------------------------------
# Idempotency and sync edges
# ---------------------------------------------------------------------------------------------------
def test_uuid_spellings_are_the_same_write(client, db):
    """Upper case, braces and dashless forms of one UUID must replay, never log a second session."""
    u = new_uuid()
    body = build_body(next_payload(client), uuid=u.upper())
    assert post(client, "/sessions", body).status_code == 201
    for spelling in (u, "{" + u + "}", u.replace("-", ""), "urn:uuid:" + u):
        r = post(client, "/sessions", dict(body, client_uuid=spelling))
        assert r.status_code == 200 and r.json()["duplicate"] is True, (spelling, r.text)
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 1
    assert db.execute("SELECT id FROM sessions").fetchone()[0] == u


def test_huge_seq_is_a_clean_409_not_a_500(client):
    body = build_body(next_payload(client), seq=2 ** 80)
    r = post(client, "/sessions", body)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "seq_gap"


def test_performed_at_offsets_are_normalised_to_utc(client):
    body = build_body(next_payload(client), performed_at="2026-11-26T10:02:11-08:00")
    r = post(client, "/sessions", body)
    assert r.status_code == 201 and r.json()["session"]["performed_at"] == "2026-11-26T18:02:11Z"


def test_restart_keeps_data_and_does_not_reseed(db_path, clock_box):
    with TestClient(create_app(db_path=db_path, clock=lambda: clock_box[0])) as c:
        body = build_body(next_payload(c))
        assert post(c, "/sessions", body).status_code == 201
        first = get(c, "/tm-history").json()
    with TestClient(create_app(db_path=db_path, clock=lambda: clock_box[0])) as c2:
        assert get(c2, "/tm-history").json() == first
        assert get(c2, "/program").json()["completed_sessions"] == 1
        r = post(c2, "/sessions", body)                       # a replay across a restart is still a replay
        assert r.status_code == 200 and r.json()["duplicate"] is True


def test_omitted_seq_with_wrong_session_is_retryable_conflict_not_a_permanent_422(client):
    """An offline queue that omits `seq` and delivers B before A gets a retryable 409 session_not_due (with the
    expected seq and key), the same class as seq_gap, and the same body succeeds once A has landed."""
    first = next_payload(client)
    b_body = dict(build_body(first), client_uuid=new_uuid(), session_key="B", seq=None, sets=[])
    r = post(client, "/sessions", b_body)
    assert r.status_code == 409, f"{r.status_code} {r.text}: B arriving before A should be retryable"
    assert r.json()["detail"]["code"] == "session_not_due"
    assert (r.json()["detail"]["expected_seq"], r.json()["detail"]["expected_session_key"]) == (0, "A")
    assert post(client, "/sessions", build_body(first)).status_code == 201          # A lands
    assert post(client, "/sessions", b_body).status_code == 201                      # the identical retry now succeeds


def test_top_set_without_weight_is_not_silently_ignored(client):
    """A null weight on the top set falls back to the prescribed weight: the proposal is still derived."""
    p = next_payload(client)
    top = top_slot(p, "squat")
    body = build_body(p, only={top}, overrides={top: (205.0, 8)})
    body["sets"][0]["weight"] = None
    r = post(client, "/sessions", body)
    assert [x["lift"] for x in r.json()["new_proposals"]] == ["squat"], r.text


@pytest.mark.parametrize("tm", [5.0, 17.5, 1500.0])
def test_manual_tm_typos_are_rejected(client, tm):
    for _ in range(2):
        build = build_body(next_payload(client))
        assert post(client, "/sessions", build).status_code == 201
    bench = next(p for p in get(client, "/tm-proposals").json()["proposals"] if p["lift"] == "bench")
    assert decide(client, bench["id"], tm=tm).status_code == 422


# ---------------------------------------------------------------------------------------------------
# Concurrency: decisions and a session log racing each other stay consistent
# ---------------------------------------------------------------------------------------------------
def test_decisions_racing_a_session_log_leave_consistent_tm_in_force(client, db):
    p0 = next_payload(client)
    assert post(client, "/sessions", build_body(p0, overrides={top_slot(p0, "squat"): (205.0, 6),
                                                                top_slot(p0, "bench"): (152.5, 6)})).status_code == 201
    p1 = next_payload(client)
    assert post(client, "/sessions", build_body(p1, overrides={top_slot(p1, "deadlift"): (270.0, 5),
                                                                top_slot(p1, "press"): (90.0, 7)})).status_code == 201
    pending = get(client, "/tm-proposals").json()["proposals"]
    assert len(pending) == 4
    p2 = next_payload(client)
    body2 = build_body(p2)
    results = {}

    def accept(p):
        results[p["id"]] = decide(client, p["id"]).status_code

    def log():
        results["log"] = post(client, "/sessions", body2).status_code

    threads = [threading.Thread(target=accept, args=(p,)) for p in pending] + [threading.Thread(target=log)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert set(results.values()) == {200, 201} and results["log"] == 201
    rows = db.execute("SELECT lift, tm, effective_from_seq, proposal_id FROM tm_history WHERE source = 'accepted'"
                      " ORDER BY idx").fetchall()
    by_number = {n: k for k, n in __import__("tests.api_helpers", fromlist=["x"]).legacy_ids(client).items()}
    assert len(rows) == 4 and {r["proposal_id"] for r in rows} == {by_number[p["id"]] for p in pending}
    assert all(r["effective_from_seq"] in (2, 3) for r in rows)
    # the TM stored on session 2's squat/bench sets is the TM in force at seq 2 per the history, whichever won
    for lift in ("squat", "bench"):
        eff = {r["lift"]: (r["tm"], r["effective_from_seq"]) for r in rows}[lift]
        stored = {r["tm"] for r in db.execute(
            "SELECT tm FROM set_logs WHERE exercise = ? AND session_id = (SELECT id FROM sessions WHERE seq = 2)", (lift,))}
        start = float(START_TMS[lift])
        assert stored == {eff[0] if eff[1] <= 2 else start}, (lift, stored, eff)
