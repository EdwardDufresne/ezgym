"""Review r1 of chunk 3 (data, sync, API): independent oracle and defect probes.

Nothing here imports the production program/plate engines for expected values. The oracle below is
re-derived from docs/spec-v2.md with exact Fraction arithmetic (round half up, 5 lb steps for squat and
deadlift, 2.5 lb for bench and press, never below the 45 lb bar). Tests that FAIL are confirmed defects
in the production code; the failure message says which spec/plan rule is broken.
"""
import math
import sqlite3
from fractions import Fraction as F

import pytest

from tests.api_helpers import (accept_all_pending, build_body, decide, get, lift_sets, log_next, new_uuid,
                               next_payload, post, top_slot)

# ---------------------------------------------------------------------------------------------------
# Independent oracle (spec-v2.md "Program", "Starting TMs", "Rounding", "Accessories")
# ---------------------------------------------------------------------------------------------------
STEP = {"squat": F(5), "bench": F(5, 2), "deadlift": F(5), "press": F(5, 2)}
SESSION_LIFTS = {"A": ["squat", "bench"], "B": ["deadlift", "press"]}
BAR = F(45)
START_TMS = {"squat": F(240), "bench": F(180), "deadlift": F(315), "press": F(105)}
# (kind, number of waves); wave tables are (pct, reps, reps_max, amrap)
BLOCKS = [("leader", "leader_1", 3), ("leader", "leader_2", 3), ("deload", "deload", 1),
          ("anchor", "anchor", 3), ("tm_test", "tm_test", 1)]
LEADER = [[(65, 5, None, False), (75, 5, None, False), (85, 5, None, False)],
          [(70, 5, None, False), (80, 5, None, False), (90, 5, None, False)],
          [(75, 5, None, False), (85, 5, None, False), (95, 5, None, False)]]
ANCHOR = [[(65, 5, None, False), (75, 5, None, False), (85, 5, None, True)],
          [(70, 3, None, False), (80, 3, None, False), (90, 3, None, True)],
          [(75, 5, None, False), (85, 3, None, False), (95, 1, None, True)]]
DELOAD = [[(70, 5, None, False), (80, 3, 5, False), (90, 1, None, False), (100, 1, None, False)]]
TM_TEST = [[(70, 5, None, False), (80, 5, None, False), (90, 5, None, False), (100, 3, 5, False)]]
WAVES = {"leader": LEADER, "anchor": ANCHOR, "deload": DELOAD, "tm_test": TM_TEST}
SUPP_SETS = {"leader": 5, "anchor": 3}
WARMUPS = [(40, 5), (50, 5), (60, 3)]


def rhu(x, step):
    """Round half up to a multiple of step."""
    return math.floor(F(x) / F(step) + F(1, 2)) * F(step)


def oracle_position(seq):
    wave_global = seq // 2
    macro, w = divmod(wave_global, 11)
    for kind, key, n in BLOCKS:
        if w < n:
            return {"macro_cycle": macro, "block_key": key, "kind": kind, "wave": w, "waves_in_block": n,
                    "session_key": "AB"[seq % 2], "is_block_end": seq % 2 == 1 and w == n - 1,
                    "is_wave_end": seq % 2 == 1}
        w -= n
    raise AssertionError


def oracle_lift_sets(seq, lift, tm):
    """[(slot, kind, n, pct, reps, reps_max, amrap, weight)] for one lift in prescription order."""
    pos = oracle_position(seq)
    tm, step = F(tm), STEP[lift]
    out = []
    if lift in ("squat", "deadlift"):
        out.append((f"{lift}:bar:1", "bar", 1, None, 5, None, False, float(BAR)))
    for i, (pct, reps) in enumerate(WARMUPS, 1):
        out.append((f"{lift}:warmup:{i}", "warmup", i, pct, reps, None, False,
                    float(max(BAR, rhu(tm * pct / 100, step)))))
    counts = {"work": 0, "amrap": 0}
    wave = WAVES[pos["kind"]][pos["wave"]]
    for pct, reps, rmax, amrap in wave:
        kind = "amrap" if amrap else "work"
        counts[kind] += 1
        out.append((f"{lift}:{kind}:{counts[kind]}", kind, counts[kind], pct, reps, rmax, amrap,
                    float(max(BAR, rhu(tm * pct / 100, step)))))
    if pos["kind"] in SUPP_SETS:
        pct = wave[0][0]
        w = float(max(BAR, rhu(tm * pct / 100, step)))
        for i in range(1, SUPP_SETS[pos["kind"]] + 1):
            out.append((f"{lift}:supplemental:{i}", "supplemental", i, pct, 5, None, False, w))
    return out


def payload_lift_sets(payload, lift):
    return [(s["slot"], s["kind"], s["n"], s["pct"], s["reps"], s["reps_max"], s["amrap"], s["nominal_weight"])
            for s in lift_sets(payload, lift)]


def assert_payload_matches_oracle(payload, seq, tms):
    pos = oracle_position(seq)
    assert payload["seq"] == seq
    assert payload["session_key"] == pos["session_key"]
    assert payload["title"] == f"Session {pos['session_key']}"
    b = payload["block"]
    assert (b["key"], b["kind"], b["wave"], b["wave_number"], b["waves_in_block"], b["macro_cycle"]) == \
        (pos["block_key"], pos["kind"], pos["wave"], pos["wave"] + 1, pos["waves_in_block"], pos["macro_cycle"])
    assert [l["lift"] for l in payload["lifts"]] == SESSION_LIFTS[pos["session_key"]]
    assert set(payload["tms"]) == set(SESSION_LIFTS[pos["session_key"]])
    for lift in SESSION_LIFTS[pos["session_key"]]:
        assert payload["tms"][lift] == float(tms[lift])
        assert payload_lift_sets(payload, lift) == oracle_lift_sets(seq, lift, tms[lift]), (seq, lift)
        sets = lift_sets(payload, lift)
        calib = [s["slot"] for s in sets if s["calibration"]]
        mains = [s["slot"] for s in sets if s["main"]]
        assert calib == ([mains[-1]] if seq < 2 else []), (seq, lift)
        # loaded weights: fixed sets are loaded exactly; warm-ups move at most 5 lb, on the lift's grid
        for s in sets:
            if s["kind"] == "warmup":
                assert abs(s["weight"] - s["exact_weight"]) <= 5
                assert F(str(s["weight"])) % STEP[lift] == 0 and s["weight"] >= 45
                assert ("adjusted" in s["plates"]["flags"]) == (s["weight"] != s["nominal_weight"])
            else:
                assert s["weight"] == s["nominal_weight"], (seq, s["slot"])
                assert s["exact_weight"] is not None
        ws = [s["weight"] for s in sets if s["kind"] in ("bar", "warmup")] + [next(s["weight"] for s in sets if s["main"])]
        assert all(a < b for a, b in zip(ws, ws[1:])), (seq, lift, ws)
    accessory_keys = {"A": ["face_pull", "one_arm_row", "lateral_raise"],
                      "B": ["curl", "chin_up", "triceps_pushdown"]}[pos["session_key"]]
    assert [a["key"] for a in payload["accessories"]] == accessory_keys
    for a in payload["accessories"]:
        assert a["slots"] == [f"{a['key']}:{i}" for i in range(1, a["sets"] + 1)]
        assert not any("weight" in k for k in a)   # the app never prescribes accessory weight


# ---------------------------------------------------------------------------------------------------
# 1. Two full macro cycles, TMs never touched: every set of every session vs the oracle
# ---------------------------------------------------------------------------------------------------
def test_two_macro_cycles_match_oracle_for_every_session(client):
    tms = dict(START_TMS)
    for seq in range(44):
        payload = next_payload(client)
        assert_payload_matches_oracle(payload, seq, tms)
        st = get(client, "/program").json()
        pos = oracle_position(seq)
        assert st["completed_sessions"] == seq
        assert st["position"]["block_key"] == pos["block_key"]
        assert st["position"]["wave_number"] == pos["wave"] + 1
        assert st["position"]["is_block_end"] == pos["is_block_end"]
        assert st["position"]["is_wave_end"] == pos["is_wave_end"]
        assert st["position"]["macro_cycle"] == pos["macro_cycle"]
        assert [(b["first_seq"], b["last_seq"]) for b in st["blocks"]] == \
            [(22 * pos["macro_cycle"] + a, 22 * pos["macro_cycle"] + b)
             for a, b in [(0, 5), (6, 11), (12, 13), (14, 19), (20, 21)]]
        log_next(client)
    assert get(client, "/program").json()["completed_sessions"] == 44


# ---------------------------------------------------------------------------------------------------
# 2. Whole macro cycle with Accept at every step: TM progression, effective_from_seq and rounding
# ---------------------------------------------------------------------------------------------------
def test_full_macro_cycle_with_accepts_follows_independent_tm_oracle(client):
    table = [(0, dict(START_TMS))]          # (effective_from_seq, tms) as the oracle expects them

    def tms_at(seq):
        return [t for eff, t in table if eff <= seq][-1]

    def run(seq, overrides=None):
        payload = next_payload(client)
        assert_payload_matches_oracle(payload, seq, tms_at(seq))
        out = log_next(client, overrides=overrides)
        return payload, out

    def proposals(out):
        return {p["lift"]: (p["current_tm"], p["proposed_tm"], p["reason"], p["trigger_seq"])
                for p in out["new_proposals"]}

    # calibration: 205x6 squat, 152.5x6 bench, 270x5 deadlift, 90x7 press (hand-derived in plan 7.1; e1RM counts reps + 2)
    p0 = next_payload(client)
    _, out0 = run(0, {top_slot(p0, "squat"): (205.0, 6), top_slot(p0, "bench"): (152.5, 6)})
    assert proposals(out0) == {"squat": (240, 220, "calibration", 0), "bench": (180, 165, "calibration", 0)}
    p1 = next_payload(client)
    _, out1 = run(1, {top_slot(p1, "deadlift"): (270.0, 5), top_slot(p1, "press"): (90.0, 7)})
    assert proposals(out1) == {"deadlift": (315, 285, "calibration", 1), "press": (105, 100, "calibration", 1)}
    accept_all_pending(client)                      # applies from seq 2
    table.append((2, {"squat": F(220), "bench": F(165), "deadlift": F(285), "press": F(100)}))

    for seq in range(2, 5):
        _, out = run(seq)
        assert out["new_proposals"] == [] or seq == 5
    _, out = run(5)
    assert proposals(out) == {"squat": (220, 230, "cycle_end", 5), "bench": (165, 170, "cycle_end", 5),
                              "deadlift": (285, 295, "cycle_end", 5), "press": (100, 105, "cycle_end", 5)}
    accept_all_pending(client)
    table.append((6, {"squat": F(230), "bench": F(170), "deadlift": F(295), "press": F(105)}))

    for seq in range(6, 11):
        _, out = run(seq)
        assert out["new_proposals"] == []
    _, out = run(11)
    assert proposals(out) == {"squat": (230, 240, "cycle_end", 11), "bench": (170, 175, "cycle_end", 11),
                              "deadlift": (295, 305, "cycle_end", 11), "press": (105, 110, "cycle_end", 11)}
    accept_all_pending(client)
    table.append((12, {"squat": F(240), "bench": F(175), "deadlift": F(305), "press": F(110)}))

    for seq in (12, 13):                             # deload: no proposals, no supplemental
        payload, out = run(seq)
        assert out["new_proposals"] == []
        assert all(s["kind"] in ("bar", "warmup", "work") for l in payload["lifts"] for s in l["sets"])
    for seq in range(14, 19):
        _, out = run(seq)
        assert out["new_proposals"] == []
    _, out = run(19)
    assert proposals(out) == {"squat": (240, 250, "cycle_end", 19), "bench": (175, 180, "cycle_end", 19),
                              "deadlift": (305, 315, "cycle_end", 19), "press": (110, 115, "cycle_end", 19)}
    accept_all_pending(client)
    table.append((20, {"squat": F(250), "bench": F(180), "deadlift": F(315), "press": F(115)}))

    # TM test: squat 100% (=250) for 2 reps fails (-10% = 225); bench 3 reps passes
    p20 = next_payload(client)
    assert lift_sets(p20, "squat")[-1]["weight"] == 250.0 and lift_sets(p20, "squat")[-1]["pct"] == 100
    _, out = run(20, {top_slot(p20, "squat"): 2, top_slot(p20, "bench"): 3})
    assert proposals(out) == {"squat": (250, 225, "tm_test_fail", 20)}
    # deadlift 2 reps: 315 * 0.9 = 283.5 rounds half up to 285; press 5 reps passes
    p21 = next_payload(client)
    _, out = run(21, {top_slot(p21, "deadlift"): 2, top_slot(p21, "press"): 5})
    assert proposals(out) == {"deadlift": (315, 285, "tm_test_fail", 21)}
    for p in get(client, "/tm-proposals").json()["proposals"]:
        assert decide(client, p["id"]).status_code == 200
    table.append((22, {"squat": F(225), "bench": F(180), "deadlift": F(285), "press": F(115)}))

    # macro cycle 2 starts on the new TMs
    assert_payload_matches_oracle(next_payload(client), 22, tms_at(22))
    hist = [(h["lift"], h["tm"], h["effective_from_seq"], h["source"])
            for h in get(client, "/tm-history").json()["history"]]
    expected = [(l, float(t), 0, "initial") for l, t in START_TMS.items()]
    for eff, tms in table[1:]:
        prev = tms_at(eff - 1)
        expected += [(l, float(t), eff, "accepted") for l, t in tms.items() if t != prev[l]]
    assert sorted(hist) == sorted(expected)


# ---------------------------------------------------------------------------------------------------
# 3. Rounding ties (half up, not banker's) and unloadable weights through the API
# ---------------------------------------------------------------------------------------------------
def test_half_up_ties_with_manual_tms_through_the_api(client):
    log_next(client)
    log_next(client)
    ids = {p["lift"]: p["id"] for p in get(client, "/tm-proposals").json()["proposals"]}
    assert decide(client, ids["squat"], tm=250.0).status_code == 200       # manual, multiple of 5
    assert decide(client, ids["bench"], tm=187.5).status_code == 200       # manual, multiple of 2.5
    p2 = next_payload(client)                                              # seq 2 = A, wave 2
    # bench 70% of 187.5 = 131.25 is an exact tie: half up gives 132.5 (banker's would give 130)
    assert [s["weight"] for s in lift_sets(p2, "bench") if s["kind"] == "work"] == [132.5, 150.0, 170.0]
    assert [s["weight"] for s in lift_sets(p2, "bench") if s["kind"] == "supplemental"] == [132.5] * 5
    assert_payload_matches_oracle(p2, 2, {"squat": F(250), "bench": F(F(375, 2)), "deadlift": F(315), "press": F(105)})
    log_next(client)
    log_next(client)
    p4 = next_payload(client)                                              # seq 4 = A, wave 3
    # squat 85% of 250 = 212.5 is a tie: 215 (banker's gives 210)
    assert [s["weight"] for s in lift_sets(p4, "squat") if s["kind"] == "work"] == [190.0, 215.0, 240.0]


def test_manual_tm_beyond_the_inventory_is_flagged_not_a_crash(client):
    log_next(client)
    log_next(client)
    ids = {p["lift"]: p["id"] for p in get(client, "/tm-proposals").json()["proposals"]}
    assert decide(client, ids["deadlift"], tm=700.0).status_code == 422          # > 25% away: needs confirm
    assert decide(client, ids["deadlift"], tm=700.0, confirm=True).status_code == 200
    log_next(client)                                                       # seq 2 (A)
    p3 = next_payload(client)                                              # seq 3 (B), deadlift wave 2
    work = [s for s in lift_sets(p3, "deadlift") if s["kind"] == "work"]
    assert [s["nominal_weight"] for s in work] == [490.0, 560.0, 630.0]
    assert [s["weight"] for s in work] == [490.0, 560.0, 587.5]            # max loadable is 587.5 (45 + 2 x 271.25); 560 now loads
    assert [("unloadable" in s["plates"]["flags"]) for s in work] == [False, False, True]
    body = build_body(p3)
    assert post(client, "/sessions", body).status_code == 201


# ---------------------------------------------------------------------------------------------------
# 4. Calibration glue (logged weight and reps -> proposal), independent formula
# ---------------------------------------------------------------------------------------------------
def oracle_calibration(lift, tm, weight, reps):
    tm, step = F(tm), STEP[lift]
    if reps < 5:
        proposed = rhu(tm * F(9, 10), step)
    else:
        e1rm = F(str(weight)) * (1 + F(reps + 2, 30))       # RIR-adjusted: the set was stopped with 2 in reserve
        proposed = rhu(e1rm * F(85, 100), step)
        lo = rhu(tm * F(9, 10), step)                       # the fail rule's -10% value
        hi = math.floor(tm * F(11, 10) / step) * step
        proposed = min(max(proposed, lo), hi)
    return None if proposed == tm else float(proposed)


@pytest.mark.parametrize("reps", [0, 1, 4, 5, 6, 8, 10, 12, 15, 20, 30])
def test_calibration_proposals_match_independent_formula(client, reps):
    expected = {}
    for a, b, wa, wb in (("squat", "bench", 205.0, 152.5), ("deadlift", "press", 270.0, 90.0)):
        p = next_payload(client)
        ov = {top_slot(p, a): (wa, reps), top_slot(p, b): (wb, reps)}
        out = log_next(client, overrides=ov)
        got = {x["lift"]: x["proposed_tm"] for x in out["new_proposals"]}
        for lift, w in ((a, wa), (b, wb)):
            exp = oracle_calibration(lift, START_TMS[lift], w, reps)
            if exp is None:
                assert lift not in got
            else:
                assert got[lift] == exp, (lift, reps)


def test_calibration_only_applies_to_the_first_two_sessions(client):
    log_next(client)
    log_next(client)
    accept_all_pending(client)
    p = next_payload(client)                       # seq 2: a 85%-ish top set with 20 reps must not calibrate
    out = log_next(client, overrides={top_slot(p, "squat"): 20, top_slot(p, "bench"): 20})
    assert out["new_proposals"] == []


# ---------------------------------------------------------------------------------------------------
# 5. Idempotency details
# ---------------------------------------------------------------------------------------------------
def two_sessions(client):
    log_next(client)
    log_next(client)
    return {p["lift"]: p["id"] for p in get(client, "/tm-proposals").json()["proposals"]}


def test_decision_uuid_replay_with_other_decision_returns_the_stored_one(client):
    ids = two_sessions(client)
    u = new_uuid()
    assert decide(client, ids["squat"], "accept", uuid=u).status_code == 200
    r = decide(client, ids["squat"], "hold", uuid=u)         # same id, different content: refused, the stored one stands
    assert r.status_code == 409 and r.json()["detail"]["code"] == "uuid_reuse"
    assert get(client, "/tm-proposals", params={"status": "accepted"}).json()["proposals"][0]["id"] == ids["squat"]
    assert [h["tm"] for h in get(client, "/tm-history?lift=squat").json()["history"]] == [240.0, 215.0]


def test_rejected_decisions_do_not_burn_the_uuid(client):
    ids = two_sessions(client)
    u = new_uuid()
    assert decide(client, ids["squat"], tm=217.5, uuid=u).status_code == 422        # off the 5 lb grid
    assert decide(client, 9999, uuid=u).status_code == 404
    r = decide(client, ids["squat"], tm=220.0, uuid=u)
    assert r.status_code == 200 and r.json()["duplicate"] is False and r.json()["tm_applied"] == 220.0
    assert [h["source"] for h in get(client, "/tm-history?lift=squat").json()["history"]] == ["initial", "manual"]


def test_double_accept_never_writes_two_history_rows(client):
    ids = two_sessions(client)
    for _ in range(3):
        assert decide(client, ids["bench"]).status_code == 200
    assert len(get(client, "/tm-history?lift=bench").json()["history"]) == 2


def test_each_replayed_session_leaves_exactly_one_row(client, db):
    payload = next_payload(client)
    body = build_body(payload)
    codes = [post(client, "/sessions", body).status_code for _ in range(4)]
    assert codes == [201, 200, 200, 200]
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 1
    assert db.execute("SELECT COUNT(*) FROM set_logs").fetchone()[0] == len(body["sets"])
    assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == len(body["sets"]) + 2     # started + sets + ended
    assert db.execute("SELECT COUNT(*) FROM tm_proposals").fetchone()[0] == 2     # squat + bench only


def test_late_batch_replayed_out_of_order_and_twice_converges(client, db):
    """Three sessions built offline against the real prescription, delivered 2,1,0,1,2,0,1,2 (by uuid)."""
    bodies = []
    for _ in range(3):
        payload = next_payload(client)
        body = build_body(payload)
        bodies.append(body)
        assert post(client, "/sessions", body).status_code == 201
    # rebuild a clean DB state by replaying everything against the already-populated app
    codes = [post(client, "/sessions", bodies[i]).status_code for i in (2, 1, 0, 1, 2, 0)]
    assert codes == [200] * 6
    assert [r[0] for r in db.execute("SELECT seq FROM sessions ORDER BY seq")] == [0, 1, 2]


def test_out_of_order_first_delivery_is_rejected_cleanly_then_converges(app, db_path):
    """Build 3 offline sessions on one app, deliver in reverse to a second fresh app: no partial writes."""
    from datetime import datetime, timezone
    from fastapi.testclient import TestClient
    from app.main import create_app
    bodies = []
    with TestClient(app) as src:
        for _ in range(3):
            body = build_body(next_payload(src))
            assert post(src, "/sessions", body).status_code == 201
            bodies.append(body)
    fresh = create_app(db_path=db_path.parent / "fresh.db", clock=lambda: datetime(2026, 11, 26, tzinfo=timezone.utc))
    with TestClient(fresh) as c:
        pending = list(reversed(bodies))
        codes = []
        for _ in range(5):                       # a naive retry loop, as the client queue would do
            nxt = []
            for b in pending:
                r = post(c, "/sessions", b)
                codes.append(r.status_code)
                if r.status_code == 409:
                    assert r.json()["detail"]["code"] == "seq_gap"
                    nxt.append(b)
            pending = nxt
            if not pending:
                break
        assert pending == []
        assert get(c, "/program").json()["completed_sessions"] == 3
        assert [s["seq"] for s in get(c, "/program").json()["recent_sessions"]] == [2, 1, 0]


# ---------------------------------------------------------------------------------------------------
# 6. Injection and hostile input
# ---------------------------------------------------------------------------------------------------
HOSTILE = ["x'; DROP TABLE sessions;--", "squat:work:1' OR '1'='1", "\x00", "%", "squat:work:1‮"]


@pytest.mark.parametrize("slot", HOSTILE)
def test_hostile_slot_names_are_rejected_and_tables_survive(client, db, slot):
    body = build_body(next_payload(client))
    body["sets"][0]["slot"] = slot
    r = post(client, "/sessions", body)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "unknown_slot"
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
    assert get(client, "/program").status_code == 200


@pytest.mark.parametrize("path", ["/tm-history?lift=' OR 1=1--", "/tm-history?lift=squat'", "/tm-proposals?status=all'--",
                                  "/tm-proposals?status=pending' OR '1'='1"])
def test_hostile_query_strings_are_422(client, path):
    assert get(client, path).status_code == 422


def test_hostile_note_is_stored_verbatim_not_executed(client, db):
    note = "'); DELETE FROM tm_history; --"
    body = build_body(next_payload(client), note=note)
    assert post(client, "/sessions", body).status_code == 201
    assert db.execute("SELECT note FROM sessions").fetchone()[0] == note
    assert db.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == 4


# ---------------------------------------------------------------------------------------------------
# 7. DEFECTS: unhandled exceptions (HTTP 500) on out-of-range input
# ---------------------------------------------------------------------------------------------------
def test_defect_huge_proposal_id_is_404_not_500(app):
    """/tm-proposals/{id}/decision with an id beyond SQLite's 64-bit INTEGER range raises OverflowError."""
    from fastapi.testclient import TestClient
    with TestClient(app, raise_server_exceptions=False) as c:
        r = c.post("/api/v2/tm-proposals/99999999999999999999/decision",
                   json={"client_uuid": new_uuid(), "decision": "hold"})
        assert r.status_code in (404, 422), r.text


@pytest.mark.parametrize("stamp", ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-14:00"])
def test_defect_extreme_performed_at_is_not_500(app, stamp):
    """performed_at at the datetime limits overflows when converted to UTC (iso_z): unhandled OverflowError."""
    from fastapi.testclient import TestClient
    with TestClient(app, raise_server_exceptions=False) as c:
        body = build_body(next_payload(c), performed_at=stamp)
        r = post(c, "/sessions", body)
        assert r.status_code in (201, 422), r.text
        # whatever happens the write is atomic: either fully logged or not at all
        assert get(c, "/program").json()["completed_sessions"] == (1 if r.status_code == 201 else 0)


# ---------------------------------------------------------------------------------------------------
# 8. HTTP caching of the payload (ETag / If-None-Match)
# ---------------------------------------------------------------------------------------------------
def test_etag_matches_payload_hash_and_304_on_exact_match(client):
    r = get(client, "/sessions/next")
    etag = r.headers["etag"]
    assert etag == f'"{r.json()["payload_hash"]}"'
    assert get(client, "/sessions/next", headers={"If-None-Match": etag}).status_code == 304


@pytest.mark.parametrize("header", ["W/{etag}", '"deadbeef", {etag}', "*"])
def test_defect_if_none_match_uses_weak_comparison_and_lists(client, header):
    """RFC 9110 13.1.2: If-None-Match is a list and uses weak comparison; a proxy that compresses the body
    (Traefik) turns the ETag into W/"..." and the browser then revalidates with that form."""
    etag = get(client, "/sessions/next").headers["etag"]
    r = get(client, "/sessions/next", headers={"If-None-Match": header.format(etag=etag)})
    assert r.status_code == 304


def test_payload_hash_changes_with_content_only(client, clock_box):
    from datetime import timedelta
    a = get(client, "/sessions/next").json()
    clock_box[0] = clock_box[0] + timedelta(hours=3)
    b = get(client, "/sessions/next").json()
    assert a["generated_at"] != b["generated_at"] and a["payload_hash"] == b["payload_hash"]
    log_next(client)
    c = get(client, "/sessions/next").json()
    assert c["payload_hash"] != b["payload_hash"]


# ---------------------------------------------------------------------------------------------------
# 9. Stored rows are derived from the prescription, not trusted from the client
# ---------------------------------------------------------------------------------------------------
def test_set_log_columns_come_from_the_prescription(client, db):
    p = next_payload(client)
    body = build_body(p)
    for s in body["sets"]:                           # a client lying about weight must not change derived columns
        if s["slot"] == "squat:work:2":
            s["weight"], s["reps"] = 190.0, 7
    assert post(client, "/sessions", body).status_code == 201
    row = db.execute("SELECT * FROM set_logs WHERE slot = 'squat:work:2'").fetchone()
    assert (row["exercise"], row["kind"], row["n"], row["pct"], row["tm"], row["amrap"], row["calibration"]) == \
        ("squat", "work", 2, 75, 240.0, 0, 0)
    assert (row["prescribed_weight"], row["weight"], row["reps"]) == (180.0, 190.0, 7)
    top = db.execute("SELECT calibration FROM set_logs WHERE slot = 'squat:work:3'").fetchone()
    assert top["calibration"] == 1
    ords = [r[0] for r in db.execute("SELECT ord FROM set_logs ORDER BY ord")]
    assert ords == sorted(set(ords))


def test_session_row_position_columns_are_derived(client, db):
    for _ in range(8):
        log_next(client)
    rows = db.execute("SELECT seq, session_key, macro_cycle, block_key, wave FROM sessions ORDER BY seq").fetchall()
    for r in rows:
        pos = oracle_position(r["seq"])
        assert (r["session_key"], r["macro_cycle"], r["block_key"], r["wave"]) == \
            (pos["session_key"], pos["macro_cycle"], pos["block_key"], pos["wave"])
