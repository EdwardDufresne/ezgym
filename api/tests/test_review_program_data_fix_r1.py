"""Independent review r1 of the "program-data" change set (spec-v2 Calibration, TM test, Logging, Plates).

Every expected value is derived here from docs/spec-v2.md with exact Fraction arithmetic and a hand-written table of the
program (NOT read from the TOML or from the engine):

  * calibration oracle (reps + 2 Epley, 85%, clamp window) over a wide grid, plus the pinned boundary cases;
  * TM-test weight rule, null/0-weight fallback, manual-TM guards, session_not_due, minimum sessions;
  * an end-to-end unloadable-weight payload on a custom inventory;
  * the compact AMRAP / range labels on every shipped session;
  * a brute-force LIFO plate-move oracle (all multisets, own DP) against the planner for every shipped session at many
    TMs and for random set sequences.

Tests marked xfail(strict) document defects found in review; they flip to failures when the defect is fixed, so
remove the marker then.
"""
import itertools
import random
import re
import sqlite3
from fractions import Fraction as F

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.plates import PlateInventory, PlateSet, plan_plates
from app.program.config import default_program_path, load_program
from app.program.position import position_for
from app.program.prescription import prescribe_session
from app.program.progression import TopSetResult, propose_calibration, propose_tm_test
from tests.api_helpers import (
    accept_all_pending, assert_payload_invariants, build_body, decide, get, lift_sets, log_next, new_uuid,
    next_payload, post, top_slot,
)
from tests.conftest import FIXED_NOW

# ===================================================================================== spec tables, written by hand

STEP = {"squat": F(5), "bench": F(5, 2), "deadlift": F(5), "press": F(5, 2)}
START_TM = {"squat": 240, "bench": 180, "deadlift": 315, "press": 105}
BAR = F(45)
SESSION_LIFTS = {"A": ("squat", "bench"), "B": ("deadlift", "press")}
PCT_WORK = {  # (block kind, wave) -> [(pct, reps, reps_max, amrap)]
    ("leader", 0): [(65, 5, None, 0), (75, 5, None, 0), (85, 5, None, 0)],
    ("leader", 1): [(70, 5, None, 0), (80, 5, None, 0), (90, 5, None, 0)],
    ("leader", 2): [(75, 5, None, 0), (85, 5, None, 0), (95, 5, None, 0)],
    ("anchor", 0): [(65, 5, None, 0), (75, 5, None, 0), (85, 5, None, 1)],
    ("anchor", 1): [(70, 3, None, 0), (80, 3, None, 0), (90, 3, None, 1)],
    ("anchor", 2): [(75, 5, None, 0), (85, 3, None, 0), (95, 1, None, 1)],
    ("deload", 0): [(70, 5, None, 0), (80, 3, 5, 0), (90, 1, None, 0), (100, 1, None, 0)],
    ("tm_test", 0): [(70, 5, None, 0), (80, 5, None, 0), (90, 5, None, 0), (100, 3, 5, 0)],
}
BLOCKS = [("leader", 3), ("leader", 3), ("deload", 1), ("anchor", 3), ("tm_test", 1)]   # 11 waves = 22 sessions


def half_up(x, step) -> F:
    """Round to the nearest multiple of step, ties up (spec: round to nearest; ties are not specified, up is the
    shipped convention and no tie occurs in the pinned cases)."""
    x, step = F(x), F(step)
    return ((x / step + F(1, 2)) // 1) * step


def floor_to(x, step) -> F:
    return (F(x) / F(step) // 1) * F(step)


def where(seq: int):
    """(session letter, block kind, wave) of session `seq` from the spec's block sequence."""
    letter = "AB"[seq % 2]
    wave_global = (seq // 2) % 11
    for kind, n in BLOCKS:
        if wave_global < n:
            return letter, kind, wave_global
        wave_global -= n
    raise AssertionError


def spec_work_sets(seq: int, lift: str, tm) -> list[dict]:
    """Main work sets of a lift at `seq`: pct, reps, nominal weight (rounded to the lift step, never below the bar)."""
    _, kind, wave = where(seq)
    return [{"pct": p, "reps": r, "reps_max": rm, "amrap": bool(a),
             "weight": max(BAR, half_up(F(str(tm)) * p / 100, STEP[lift]))} for p, r, rm, a in PCT_WORK[(kind, wave)]]


# ============================================================================================ calibration oracle

def oracle_calibration(tm, lift, weight, reps):
    """Spec: reps < 5 -> -10%; else 85% of w * (1 + (reps + 2)/30), rounded per lift and clamped to the +/-10% window
    ([-10% rounded to nearest, +10% rounded down]: 5 reps at 205 must give 215 and 14 reps must not exceed +10%).
    Returns the proposed TM, or None if it equals the current TM (no proposal)."""
    tm, step, w = F(str(tm)), STEP[lift], F(str(weight))
    lo = half_up(tm * F(9, 10), step)
    hi = floor_to(tm * F(11, 10), step)
    if reps < 5:
        proposed = lo
    else:
        proposed = min(max(half_up(w * (1 + F(reps + 2, 30)) * F(85, 100), step), lo), hi)
    return None if proposed == tm else float(proposed)


def squat_cal(client, weight, reps):
    p = next_payload(client)
    body = build_body(p, only={"squat:work:3"}, overrides={"squat:work:3": (weight, reps)})
    out = post(client, "/sessions", body)
    assert out.status_code == 201, out.text
    return {x["lift"]: x for x in out.json()["new_proposals"]}.get("squat")


@pytest.mark.parametrize("reps, expected", [(5, 215.0), (9, None), (10, 245.0), (14, 260.0)])
def test_pinned_squat_boundaries_tm_240(client, reps, expected):
    """Task pin: Squat TM 240, the 85% set is 205 (e1RM 205 x (1 + (reps+2)/30) x 0.85)."""
    p = squat_cal(client, 205.0, reps)
    assert (p["proposed_tm"] if p else None) == expected
    assert oracle_calibration(240, "squat", 205, reps) == expected          # the oracle agrees with the pin
    if p:
        assert p["current_tm"] == 240.0 and p["reason"] == "calibration"


@pytest.mark.parametrize("reps, expected", [(9, 177.5), (10, 182.5)])
def test_pinned_bench_boundaries_tm_180(client, reps, expected):
    p = next_payload(client)
    w = next(s for s in lift_sets(p, "bench") if s["slot"] == "bench:work:3")["weight"]
    assert w == 152.5                                                          # 85% of 180 = 153 -> 152.5
    out = post(client, "/sessions", build_body(p, only={"bench:work:3"}, overrides={"bench:work:3": (w, reps)})).json()
    got = {x["lift"]: x for x in out["new_proposals"]}["bench"]
    assert got["proposed_tm"] == expected and oracle_calibration(180, "bench", w, reps) == expected


def test_nine_reps_holds_the_tm_so_no_proposal_at_all(client):
    assert squat_cal(client, 205.0, 9) is None
    assert get(client, "/tm-proposals").json()["proposals"] == []


def test_cap_is_never_exceeded_and_rounds_down_to_the_lift_step():
    """14 reps: raw 267.1 is capped at +10% = 264, which is not a multiple of 5, so the proposal is 260 (<= cap)."""
    prog = load_program()
    pos = position_for(prog, 0)
    top = TopSetResult("squat", 205.0, 14, "squat:work:3")
    assert propose_calibration(prog, pos, "squat", 240.0, top).proposed_tm == 260.0
    pos1 = position_for(prog, 1)
    for lift, tm, step in [("deadlift", 315.0, 5), ("press", 105.0, 2.5)]:
        t = TopSetResult(lift, 500.0, 30, f"{lift}:work:3")
        p = propose_calibration(prog, pos1, lift, tm, t)
        assert p.proposed_tm == float(floor_to(F(str(tm)) * F(11, 10), step)) <= tm * 1.1


@pytest.mark.parametrize("tm_scale", [0.5, 0.75, 1.0, 1.3, 1.6])
def test_calibration_matches_the_oracle_over_a_wide_grid(tm_scale):
    prog = load_program()
    for seq in (0, 1):
        pos = position_for(prog, seq)
        for lift in SESSION_LIFTS["AB"[seq]]:
            tm = float(half_up(F(START_TM[lift]) * F(str(tm_scale)), STEP[lift]))
            top_w = float(max(BAR, half_up(F(str(tm)) * F(85, 100), STEP[lift])))
            for weight in (top_w, top_w - 10, top_w + 15, 100.0, 45.0):
                for reps in range(0, 41):
                    top = TopSetResult(lift, weight, reps, f"{lift}:work:3")
                    got = propose_calibration(prog, pos, lift, tm, top)
                    want = oracle_calibration(tm, lift, weight, reps)
                    assert (got.proposed_tm if got else None) == want, (lift, tm, weight, reps)
                    if got:
                        assert got.proposed_tm <= tm * 1.1 + 1e-9 and got.proposed_tm >= tm * 0.9 - STEP[lift]


def test_fewer_than_five_actual_reps_is_the_minus_ten_percent_rule_not_the_estimate(client):
    """4 reps at a very heavy weight would estimate far above the TM if 'reps + 2' were applied before the 5-rep floor."""
    assert squat_cal(client, 300.0, 4)["proposed_tm"] == 215.0       # 216 -> 215
    assert oracle_calibration(240, "squat", 300, 4) == 215.0


def test_lighter_than_prescribed_calibration_weight_uses_the_logged_weight(client):
    """Weights are what was lifted: 195 x 12 -> 195 x (14/30 + 1) x .85 = 243.1 -> 245."""
    assert squat_cal(client, 195.0, 12)["proposed_tm"] == 245.0
    assert oracle_calibration(240, "squat", 195, 12) == 245.0


# ------------------------------------------------------------------------- (3) null / 0 weight on the top set

@pytest.mark.parametrize("missing", [None, 0, 0.0])
@pytest.mark.parametrize("reps, expected", [(5, 215.0), (10, 245.0), (14, 260.0)])
def test_missing_top_set_weight_derives_from_the_prescribed_weight(client, db, missing, reps, expected):
    p = next_payload(client)
    body = build_body(p, only={"squat:work:3"}, overrides={"squat:work:3": (205.0, reps)})
    body["sets"][0]["weight"] = missing
    out = post(client, "/sessions", body)
    assert out.status_code == 201, out.text
    sq = {x["lift"]: x for x in out.json()["new_proposals"]}["squat"]
    assert sq["proposed_tm"] == expected == oracle_calibration(240, "squat", 205, reps)
    row = db.execute("SELECT weight, prescribed_weight FROM set_logs WHERE slot = 'squat:work:3'").fetchone()
    assert (row["weight"] or 0) == 0                    # stored as sent: the fallback is for derivation only


def test_missing_weight_on_a_non_top_set_is_harmless_and_does_not_hijack_the_top_set(client):
    p = next_payload(client)
    body = build_body(p, overrides={"squat:work:3": (205.0, 10)})
    for s in body["sets"]:
        if s["slot"] in ("squat:warmup:1", "squat:work:1", "bench:work:2"):
            s["weight"] = None
    out = post(client, "/sessions", body).json()
    assert {x["lift"]: x["proposed_tm"] for x in out["new_proposals"]}["squat"] == 245.0


# ======================================================================================== (2) TM-test weight rule

def _client_for(path, tmp_path, name):
    dst = tmp_path / f"{name}.db"
    src = sqlite3.connect(path)
    out = sqlite3.connect(dst)
    src.backup(out)
    out.close(), src.close()
    return TestClient(create_app(db_path=dst, clock=lambda: FIXED_NOW))


@pytest.fixture(scope="module")
def seeded_db_paths(tmp_path_factory):
    """Databases at seq 20 (TM test, session A) and seq 21 (session B), sessions logged exactly as prescribed."""
    d = tmp_path_factory.mktemp("seeds")
    out = {}
    with TestClient(create_app(db_path=d / "seed.db", clock=lambda: FIXED_NOW)) as c:
        for n in range(21):
            if n in (20,):
                snap = sqlite3.connect(d / "at20.db")
                sqlite3.connect(d / "seed.db").backup(snap)
                snap.close()
            log_next(c)
        snap = sqlite3.connect(d / "at21.db")
        sqlite3.connect(d / "seed.db").backup(snap)
        snap.close()
    out[20], out[21] = d / "at20.db", d / "at21.db"
    return out


@pytest.fixture
def tm_test_client_factory(seeded_db_paths, tmp_path):
    made = []

    def make(seq):
        c = _client_for(seeded_db_paths[seq], tmp_path, f"t{seq}_{len(made)}")
        c.__enter__()
        made.append(c)
        return c

    yield make
    for c in made:
        c.__exit__(None, None, None)


def tm_test_fail_value(lift):
    return float(half_up(F(START_TM[lift]) * F(9, 10), STEP[lift]))


def _tm_test_proposals(client, lift_weights):
    """Log the TM-test session with each lift's top set at (weight, reps); returns {lift: tm_test_fail proposal}."""
    p = next_payload(client)
    overrides, only = {}, set()
    for lift, (w, reps) in lift_weights.items():
        slot = top_slot(p, lift)
        assert slot.endswith(":work:4")
        overrides[slot] = (w, reps)
        only.add(slot)
    body = build_body(p, only=only, overrides=overrides)
    for s in body["sets"]:
        if s["weight"] is not None and s["weight"] < 0:
            s["weight"] = None
    out = post(client, "/sessions", body)
    assert out.status_code == 201, out.text
    return {x["lift"]: x for x in out.json()["new_proposals"] if x["reason"] == "tm_test_fail"}


def test_seed_is_at_the_tm_test_with_unchanged_tms(tm_test_client_factory):
    c = tm_test_client_factory(20)
    p = next_payload(c)
    assert (p["seq"], p["block"]["key"], p["tms"]) == (20, "tm_test", {"squat": 240.0, "bench": 180.0})
    top = next(s for s in lift_sets(p, "squat") if s["slot"] == "squat:work:4")
    assert top["pct"] == 100 and top["weight"] == 240.0 and top["label"]["text"] == "3-5 reps"


# (delta from the prescribed 100% weight or None for not typed / 0, reps, fails)
TM_TEST_CASES = [
    (0, 3, False), (0, 5, False), (0, 4, False), (0, 2, True), (0, 0, True),
    (-0.5, 5, True), (-1.25, 3, True), ("step-", 5, True), ("step-", 3, True), ("step-", 10, True),
    ("step+", 3, False), ("step+", 2, True), (+20, 5, False),
    (None, 3, False), (None, 5, False), (None, 2, True), (None, 0, True), ("zero", 3, False), ("zero", 2, True),
]


@pytest.mark.parametrize("delta, reps, fails", TM_TEST_CASES)
@pytest.mark.parametrize("seq", [20, 21])
def test_tm_test_top_set_passes_only_at_or_above_the_prescribed_weight_with_three_reps(
        tm_test_client_factory, seq, delta, reps, fails):
    c = tm_test_client_factory(seq)
    p = next_payload(c)
    lifts = SESSION_LIFTS["AB"[seq % 2]]
    inputs = {}
    for lift in lifts:
        full = next(s for s in lift_sets(p, lift) if s["pct"] == 100)
        assert full["weight"] == full["nominal_weight"] == START_TM[lift]
        step = float(STEP[lift])
        w = {None: None, "zero": 0.0, "step-": full["weight"] - step, "step+": full["weight"] + step}.get(
            delta, None if delta is None else full["weight"] + (delta if isinstance(delta, (int, float)) else 0))
        inputs[lift] = (w, reps)
    got = _tm_test_proposals(c, inputs)
    for lift in lifts:
        if fails:
            assert got[lift]["proposed_tm"] == tm_test_fail_value(lift) and got[lift]["current_tm"] == START_TM[lift]
        else:
            assert lift not in got, (lift, delta, reps)


def test_tm_test_lighter_top_set_is_the_only_failure_when_reps_are_great(tm_test_client_factory):
    """Squat fails (lighter) while bench passes (heavier), in the same session: per-lift decisions."""
    c = tm_test_client_factory(20)
    got = _tm_test_proposals(c, {"squat": (235.0, 8), "bench": (182.5, 3)})
    assert set(got) == {"squat"} and got["squat"]["proposed_tm"] == 215.0


def test_tm_test_minimum_session_with_only_the_top_set_still_judges_it(tm_test_client_factory):
    c = tm_test_client_factory(20)
    p = next_payload(c)
    body = build_body(p, minimum=True, only={"squat:work:4"}, overrides={"squat:work:4": (235.0, 5)})
    out = post(c, "/sessions", body).json()
    assert out["session"]["sets_counted"] == 1
    assert [x["proposed_tm"] for x in out["new_proposals"] if x["reason"] == "tm_test_fail"] == [215.0]


def test_tm_test_lighter_set_logged_on_a_non_top_slot_is_ignored(tm_test_client_factory):
    """Only the 100% set decides: a light 90% set must not fail the lift."""
    c = tm_test_client_factory(20)
    p = next_payload(c)
    body = build_body(p, only={"squat:work:3", "squat:work:4"}, overrides={"squat:work:3": (100.0, 1)})
    out = post(c, "/sessions", body).json()
    assert [x for x in out["new_proposals"] if x["reason"] == "tm_test_fail"] == []


# ===================================================================================== (4) manual TM guards

@pytest.fixture
def pending(client):
    """Session 0 logged with squat calibrated to 245 (pending) and bench to 182.5; returns {lift: proposal id}."""
    p = next_payload(client)
    body = build_body(p, overrides={"squat:work:3": (205.0, 10), "bench:work:3": (152.5, 10)})
    out = post(client, "/sessions", body).json()
    ids = {x["lift"]: x["id"] for x in out["new_proposals"]}
    assert set(ids) == {"squat", "bench"}
    return ids


def err(r):
    return r.json()["detail"]


@pytest.mark.parametrize("lift, tm", [("squat", 40.0), ("squat", 0.5), ("squat", 5.0), ("squat", 40.0),
                                       ("bench", 42.5), ("bench", 2.5), ("bench", 40.0)])
@pytest.mark.parametrize("confirm", [None, False, True])
def test_manual_tm_below_the_bar_is_bad_tm_whatever_confirm_says(client, pending, lift, tm, confirm):
    r = decide(client, pending[lift], tm=tm, confirm=confirm)
    assert r.status_code == 422 and err(r)["code"] == "bad_tm", r.text
    assert get(client, "/tm-proposals").json()["proposals"][0]["status"] == "pending"


def test_manual_tm_exactly_the_bar_is_allowed_with_confirm_only(client, pending):
    r = decide(client, pending["bench"], tm=45.0)
    assert r.status_code == 422 and err(r)["code"] == "tm_needs_confirm"
    assert err(r)["current_tm"] == 180.0 and err(r)["requested_tm"] == 45.0 and err(r)["max_deviation_pct"] == 25
    r = decide(client, pending["bench"], tm=45.0, confirm=True)
    assert r.status_code == 200 and r.json()["tm_applied"] == 45.0
    assert get(client, "/program").json()["tms"]["bench"]["tm"] == 45.0
    assert get(client, "/program").json()["tms"]["bench"]["source"] == "manual"


@pytest.mark.parametrize("lift, tm, needs", [
    ("squat", 300.0, False), ("squat", 305.0, True), ("squat", 180.0, False), ("squat", 175.0, True),
    ("squat", 245.0, False), ("squat", 250.0, False), ("squat", 1500.0, True),
    ("bench", 225.0, False), ("bench", 227.5, True), ("bench", 135.0, False), ("bench", 132.5, True),
    ("bench", 182.5, False),
])
def test_manual_tm_more_than_25_percent_from_the_tm_in_force_needs_confirm(client, pending, lift, tm, needs):
    """The TM in force is 240 / 180 (the calibration proposal's own value does not move it until accepted)."""
    r = decide(client, pending[lift], tm=tm)
    if needs:
        assert r.status_code == 422 and err(r)["code"] == "tm_needs_confirm", r.text
        assert err(r)["current_tm"] == START_TM[lift] and err(r)["requested_tm"] == tm
        # nothing recorded: still pending, no history row, and the same uuid may be reused for the confirmed retry
        uid = new_uuid()
        assert decide(client, pending[lift], tm=tm, uuid=uid).status_code == 422
        ok = decide(client, pending[lift], tm=tm, uuid=uid, confirm=True)
        assert ok.status_code == 200 and ok.json()["tm_applied"] == tm and ok.json()["duplicate"] is False
    else:
        assert r.status_code == 200 and r.json()["tm_applied"] == tm


def test_422_confirm_does_not_leave_state_behind(client, pending, db):
    before = db.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0]
    assert decide(client, pending["squat"], tm=400.0).status_code == 422
    assert db.execute("SELECT COUNT(*) FROM tm_history").fetchone()[0] == before
    assert get(client, "/tm-proposals").json()["proposals"][0]["status"] == "pending"
    assert db.execute("SELECT COUNT(*) FROM events WHERE type = 'tm_proposal_decided'").fetchone()[0] == 0


def test_confirm_true_does_not_waive_the_step_rule(client, pending):
    r = decide(client, pending["squat"], tm=402.5, confirm=True)
    assert r.status_code == 422 and err(r)["code"] == "bad_tm"


def test_the_proposals_own_value_never_needs_confirm_even_if_far_from_the_tm(client, pending):
    assert decide(client, pending["squat"]).json()["tm_applied"] == 245.0
    assert decide(client, pending["bench"], tm=182.5).json()["tm_applied"] == 182.5     # equal to the proposal: not manual


def test_hold_ignores_confirm(client, pending):
    r = post(client, f"/tm-proposals/{pending['squat']}/decision",
             {"client_uuid": new_uuid(), "decision": "hold", "confirm": True})
    assert r.status_code == 200 and r.json()["tm_applied"] is None


def test_confirm_must_be_a_boolean(client, pending):
    r = post(client, f"/tm-proposals/{pending['squat']}/decision",
             {"client_uuid": new_uuid(), "decision": "accept", "tm": 400.0, "confirm": "maybe"})
    assert r.status_code == 422


def test_deviation_is_measured_from_the_tm_in_force_not_the_starting_tm(client):
    """Accept a manual 300 (+25%) for squat; at the cycle end the 25% window is around 300, not 240."""
    p = next_payload(client)
    out = post(client, "/sessions", build_body(p, overrides={"squat:work:3": (205.0, 10)})).json()
    sid = {x["lift"]: x["id"] for x in out["new_proposals"]}["squat"]
    assert decide(client, sid, tm=300.0).json()["tm_applied"] == 300.0
    for _ in range(5):
        log_next(client)                                       # seq 1..5: the Leader 1 block ends at seq 5
    props = {x["lift"]: x for x in get(client, "/tm-proposals").json()["proposals"]}
    cyc = props["squat"]
    assert cyc["reason"] == "cycle_end" and cyc["current_tm"] == 300.0 and cyc["proposed_tm"] == 310.0
    assert decide(client, cyc["id"], tm=380.0).status_code == 422          # +26.7%
    ok = decide(client, cyc["id"], tm=375.0)                               # exactly +25% of 300
    assert ok.status_code == 200 and ok.json()["tm_applied"] == 375.0
    # and again: now 375 is in force, 240 (-36%) is far
    log_next(client)
    for _ in range(5):
        log_next(client)
    cyc2 = {x["lift"]: x for x in get(client, "/tm-proposals").json()["proposals"]}["squat"]
    assert cyc2["current_tm"] == 375.0
    assert decide(client, cyc2["id"], tm=280.0).status_code == 422
    assert decide(client, cyc2["id"], tm=285.0).status_code == 200      # 285 is -24% of 375


# ===================================================================================== (5) session_not_due

def test_not_due_session_without_seq_is_a_409_that_records_nothing_and_succeeds_unchanged_later(client, db):
    p = next_payload(client)
    # build session B body by hand from a dry run: log A first on a second app instance is not possible, so craft B
    sets = [{"slot": "squat:work:3", "weight": 205.0, "reps": 5}]
    bodyB = {"client_uuid": new_uuid(), "session_key": "B", "performed_at": "2026-11-26T18:00:00Z", "sets": [
        {"slot": "deadlift:work:3", "weight": 270.0, "reps": 5}]}
    r = post(client, "/sessions", bodyB)
    assert r.status_code == 409
    d = err(r)
    assert d["code"] == "session_not_due" and d["expected_seq"] == 0 and d["expected_session_key"] == "A"
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0
    log_next(client)                                             # A lands
    r2 = post(client, "/sessions", bodyB)                          # the identical body now succeeds
    assert r2.status_code == 201 and r2.json()["session"]["seq"] == 1 and r2.json()["session"]["session_key"] == "B"
    assert sets and p


def test_explicit_seq_with_the_wrong_key_stays_a_permanent_422(client):
    bodyB = {"client_uuid": new_uuid(), "seq": 0, "session_key": "B", "performed_at": "2026-11-26T18:00:00Z", "sets": []}
    r = post(client, "/sessions", bodyB)
    assert r.status_code == 422 and err(r)["code"] == "session_mismatch" and err(r)["expected_session_key"] == "A"


def test_seq_gap_and_seq_conflict_are_unchanged(client):
    log_next(client)
    base = {"session_key": "B", "performed_at": "2026-11-26T18:00:00Z", "sets": []}
    r = post(client, "/sessions", {**base, "client_uuid": new_uuid(), "seq": 3})
    assert r.status_code == 409 and err(r)["code"] == "seq_gap" and err(r)["expected_seq"] == 1
    r = post(client, "/sessions", {**base, "client_uuid": new_uuid(), "seq": 0, "session_key": "A"})
    assert r.status_code == 201                          # a different id at a logged seq is a real second session: kept


def test_replay_of_a_landed_session_is_a_200_duplicate_even_though_its_key_is_no_longer_due(client):
    p = next_payload(client)
    body = build_body(p, seq=None)                        # seq omitted
    first = post(client, "/sessions", body)
    assert first.status_code == 201
    again = post(client, "/sessions", body)                # key A, but B is due now
    assert again.status_code == 200 and again.json()["duplicate"] is True


def test_seq_omitted_with_a_wrong_key_for_a_new_uuid_is_retryable_not_logged_later_by_accident(client, db):
    """A stale A (seq omitted, new uuid) while B is due: 409 and nothing stored."""
    log_next(client)
    stale = {"client_uuid": new_uuid(), "session_key": "A", "performed_at": "2026-11-26T18:00:00Z", "sets": []}
    r = post(client, "/sessions", stale)
    assert r.status_code == 409 and err(r)["code"] == "session_not_due" and err(r)["expected_session_key"] == "B"
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 1


@pytest.mark.parametrize("key", ["Z", "C", "a", "AB"])
def test_unknown_session_key_without_seq_is_a_permanent_422(client, key):
    r = post(client, "/sessions", {"client_uuid": new_uuid(), "session_key": key,
                                   "performed_at": "2026-11-26T18:00:00Z", "sets": []})
    assert r.status_code == 422 and err(r)["code"] == "unknown_session_key"
    assert err(r)["session_keys"] == ["A", "B"]


@pytest.mark.parametrize("key", ["Z", "a"])
def test_unknown_session_key_with_seq_is_the_same_permanent_422(client, db, key):
    r = post(client, "/sessions", {"client_uuid": new_uuid(), "seq": 0, "session_key": key,
                                   "performed_at": "2026-11-26T18:00:00Z", "sets": []})
    assert r.status_code == 422 and err(r)["code"] == "unknown_session_key"
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0


# ===================================================================================== (6) minimum sessions

def test_minimum_session_stores_every_set_but_counts_only_the_main_sets(client, db):
    p = next_payload(client)
    body = build_body(p, minimum=True)
    main = sum(1 for l in p["lifts"] for s in l["sets"] if s["kind"] in ("work", "amrap"))
    total = len(body["sets"])
    assert total > main > 0
    out = post(client, "/sessions", body).json()
    assert out["session"]["sets_logged"] == total and out["session"]["sets_counted"] == main == 6
    assert db.execute("SELECT COUNT(*) FROM set_logs").fetchone()[0] == total
    kinds = {r[0] for r in db.execute("SELECT DISTINCT kind FROM set_logs")}
    assert {"bar", "warmup", "work", "supplemental", "accessory"} <= kinds
    assert get(client, "/program").json()["completed_sessions"] == 1 and out["next"]["session_key"] == "B"
    assert get(client, "/program").json()["recent_sessions"][0]["minimum"] is True


def test_minimum_with_extra_sets_gives_the_same_proposals_as_main_only(client, tmp_path):
    p = next_payload(client)
    ov = {"squat:work:3": (205.0, 10), "bench:work:3": (152.5, 9)}
    full = post(client, "/sessions", build_body(p, minimum=True, overrides=ov)).json()
    with TestClient(create_app(db_path=tmp_path / "o.db", clock=lambda: FIXED_NOW)) as c2:
        mains = {s["slot"] for l in p["lifts"] for s in l["sets"] if s["kind"] in ("work", "amrap")}
        only = post(c2, "/sessions", build_body(next_payload(c2), minimum=True, only=mains, overrides=ov)).json()
    strip = lambda o: [(x["lift"], x["proposed_tm"], x["reason"]) for x in o["new_proposals"]]    # noqa: E731
    assert strip(full) == strip(only) == [("squat", 245.0, "calibration"), ("bench", 177.5, "calibration")]
    assert only["session"]["sets_counted"] == only["session"]["sets_logged"] == 6


def test_minimum_session_with_extra_sets_but_no_top_set_derives_nothing(client):
    """Heavy warm-ups and supplemental sets must never stand in for the missing top set."""
    p = next_payload(client)
    only = {s["slot"] for s in lift_sets(p, "squat") if s["kind"] in ("warmup", "supplemental")} | {"squat:work:1"}
    ov = {"squat:supplemental:5": (205.0, 20), "squat:warmup:3": (205.0, 20)}
    out = post(client, "/sessions", build_body(p, minimum=True, only=only, overrides=ov)).json()
    assert out["new_proposals"] == [] and out["session"]["sets_counted"] == 1
    assert out["session"]["sets_logged"] == len(only)


def test_non_minimum_sessions_count_every_set(client):
    out = log_next(client)
    assert out["session"]["sets_counted"] == out["session"]["sets_logged"] > 6


def test_minimum_session_with_null_weight_top_set_still_uses_the_fallback(client):
    p = next_payload(client)
    body = build_body(p, minimum=True, only={"squat:work:3"}, overrides={"squat:work:3": (205.0, 10)})
    body["sets"][0]["weight"] = None
    out = post(client, "/sessions", body).json()
    assert [x["proposed_tm"] for x in out["new_proposals"]] == [245.0]


# ======================================================================== (7) unloadable weights, end to end

INVENTORY_TEXT = "inventory = [\n  { plate = 45.0, count = 6 },\n  { plate = 25.0, count = 4 },\n  { plate = 10.0, count = 4 },\n  { plate = 5.0, count = 4 },\n]"
THIN_PAIRS = {45: 3, 25: 2, 10: 2, 5: 2}


@pytest.fixture
def thin(tmp_path):
    text = default_program_path().read_text()
    new, n = re.subn(r"inventory = \[.*?\n\]", INVENTORY_TEXT, text, flags=re.S)
    assert n == 1
    path = tmp_path / "thin.toml"
    path.write_text(new)
    with TestClient(create_app(program_path=path, db_path=tmp_path / "thin.db", clock=lambda: FIXED_NOW)) as c:
        yield c, load_program(path)


def thin_loadable() -> list[F]:
    sums = {F(0)}
    for plate, pairs in THIN_PAIRS.items():
        sums = {s + k * plate for s in sums for k in range(pairs + 1)}
    return sorted(BAR + 2 * s for s in sums)


def nearest_thin(w) -> F:
    return min(thin_loadable(), key=lambda c: (abs(c - F(str(w))), c))     # ties go to the lower weight


def test_unloadable_weights_end_to_end_payload(thin):
    c, prog = thin
    p = next_payload(c)
    assert_payload_invariants(p, prog)
    loadable = set(thin_loadable())
    seen_unloadable = 0
    for lift in p["lifts"]:
        name = lift["lift"]
        for s, n in zip(lift["sets"], lift["sets"]):
            nominal = F(str(s["nominal_weight"]))
            flags = s["plates"]["flags"]
            assert (nominal not in loadable) == ("unloadable" in flags), (s["slot"], nominal, flags)
            assert F(str(s["weight"])) in loadable
            if s["kind"] != "warmup":
                assert F(str(s["weight"])) == nearest_thin(nominal), s["slot"]
                assert "adjusted" not in flags
            else:
                assert abs(F(str(s["weight"])) - F(str(s["exact_weight"]))) <= 5 or "unloadable" in flags
            seen_unloadable += "unloadable" in flags
        # the nominal weights are the spec's: pct of TM, rounded to the lift step, never below the bar
        tm = START_TM[name]
        for s in (x for x in lift["sets"] if x["kind"] == "work"):
            assert F(str(s["nominal_weight"])) == max(BAR, half_up(F(tm) * s["pct"] / 100, STEP[name]))
    assert seen_unloadable >= 4
    bench_top = next(s for s in lift_sets(p, "bench") if s["slot"] == "bench:work:3")
    assert (bench_top["nominal_weight"], bench_top["weight"]) == (152.5, 155.0)         # nearest is ABOVE the nominal
    assert bench_top["plates"]["flags"] == ["unloadable"]
    assert [(x["plate"], x["count"]) for x in bench_top["plates"]["per_side"]] == [(45.0, 1), (10.0, 1), (5.0, 1)] or \
        sum(x["plate"] * x["count"] for x in bench_top["plates"]["per_side"]) == 55
    squat_w2 = next(s for s in lift_sets(p, "squat") if s["slot"] == "squat:work:2")
    assert squat_w2["nominal_weight"] == 180.0 and squat_w2["weight"] == 175.0     # 180 -> per side 67.5 is not buildable; 175/185 tie, lower wins


def test_unloadable_top_set_derives_from_the_weight_shown_on_screen(thin):
    c, _ = thin
    p = next_payload(c)
    top = next(s for s in lift_sets(p, "bench") if s["slot"] == "bench:work:3")
    assert top["weight"] == 155.0 and top["nominal_weight"] == 152.5
    body = build_body(p, only={"bench:work:3"}, overrides={"bench:work:3": (top["weight"], 10)})
    body["sets"][0]["weight"] = None
    got = {x["lift"]: x for x in post(c, "/sessions", body).json()["new_proposals"]}["bench"]
    want = half_up(F(155) * (1 + F(12, 30)) * F(85, 100), STEP["bench"])         # 184.45 -> 185 (nominal would give 182.5)
    assert got["proposed_tm"] == float(want) == 185.0
    assert got["detail"]["weight"] == 155.0


def test_unloadable_loaded_weight_is_what_the_tm_test_compares_against(thin, tmp_path):
    """Pure check of the TM-test rule against the plate plan's loaded weight (the lifter loads what is shown)."""
    from app.program.progression import propose_tm_test
    c, prog = thin
    pos = position_for(prog, 20)
    tms = {k: float(v) for k, v in START_TM.items()}
    top = TopSetResult("squat", 240.0, 3, "squat:work:4", prescribed_weight=245.0)       # lighter than the 245 loaded
    assert [p.lift for p in propose_tm_test(prog, pos, tms, {"squat": top})] == ["squat"]
    top = TopSetResult("squat", 245.0, 3, "squat:work:4", prescribed_weight=245.0)
    assert propose_tm_test(prog, pos, tms, {"squat": top}) == []


# =============================================================================================== (8) labels

AMRAP_TEXT, AMRAP_LONG = "AMRAP @ 2 RIR", "As many reps as possible, stop with 2 reps in reserve"


def expected_label(seq: int, s: dict):
    """Spec: calibration rep-out (85% set of seq 0 and 1), Anchor '+' sets -> AMRAP; TM-test 100% (and the deload
    80% 3-5) -> '3-5 reps'; everything else none."""
    _, kind, wave = where(seq)
    if s["kind"] not in ("work", "amrap"):
        return None
    if seq < 2 and s["pct"] == 85:
        return ("amrap", AMRAP_TEXT, AMRAP_LONG)
    if kind == "anchor" and s["amrap"]:
        return ("amrap", AMRAP_TEXT, AMRAP_LONG)
    if kind == "tm_test" and s["pct"] == 100:
        return ("range", "3-5 reps", "Aim for 3 to 5 reps")
    if kind == "deload" and s["pct"] == 80:
        return ("range", "3-5 reps", "Aim for 3 to 5 reps")
    return None


def test_labels_and_payload_over_the_whole_macro_cycle():
    """Walk all 22 shipped sessions through the API (accepting every proposal, so TMs move) and check, per set, the
    label, the amrap flags, the nominal weights against the hand-written spec, and the plate-move totals against
    the brute-force oracle."""
    import tempfile
    from pathlib import Path
    prog = load_program()
    with tempfile.TemporaryDirectory() as d, TestClient(create_app(db_path=Path(d) / "m.db", clock=lambda: FIXED_NOW)) as c:
        for seq in range(22):
            p = next_payload(c)
            assert p["seq"] == seq
            assert_payload_invariants(p, prog)
            for lift in p["lifts"]:
                name, tm = lift["lift"], lift["tm"]
                works = [s for s in lift["sets"] if s["main"]]
                spec = spec_work_sets(seq, name, tm)
                assert [(s["pct"], s["reps"], s["reps_max"], s["amrap"]) for s in works] == \
                       [(w["pct"], w["reps"], w["reps_max"], w["amrap"]) for w in spec]
                assert [s["nominal_weight"] for s in works] == [float(w["weight"]) for w in spec]
                for s in lift["sets"]:
                    want = expected_label(seq, s)
                    got = s["label"]
                    assert (got and (got["kind"], got["text"], got["long_text"])) == (want or None), (seq, s["slot"], got)
                    if want and want[0] == "amrap":
                        assert s["main"]
                # the oracle for plate moves
                sets_in = [(F(str(s["nominal_weight"])), None if s["kind"] != "warmup" else F(str(s["exact_weight"])))
                           for s in lift["sets"]]
                opt = oracle_plan(sets_in, STEP[name])
                assert lift["plate_changes"] == opt[0], (seq, name, lift["plate_changes"], opt)
            accept_all_pending(c)
            log_next(c)


# ======================================================================================== plate oracle

PAIRS = {F(45): 3, F(35): 1, F(25): 2, F(15): 1, F(10): 2, F(5): 2, F(5, 2): 2, F(5, 4): 1}       # 45x6 35x2 25x4 15x2 10x4 5x4 2.5x4 1.25x2
PLATES = sorted(PAIRS, reverse=True)


def _build_side_stacks():
    by_sum: dict[F, list[tuple]] = {}
    for counts in itertools.product(*(range(PAIRS[p] + 1) for p in PLATES)):
        stack = tuple(p for p, k in zip(PLATES, counts) for _ in range(k))
        by_sum.setdefault(sum(stack, F(0)), []).append(stack)
    return by_sum


SIDE_STACKS = _build_side_stacks()
LOADABLE = sorted(BAR + 2 * s for s in SIDE_STACKS)


def lifo(old, new) -> int:
    c = 0
    while c < min(len(old), len(new)) and old[c] == new[c]:
        c += 1
    return len(old) + len(new) - 2 * c


def nearest_loadable(w: F) -> F:
    return min(LOADABLE, key=lambda c: (abs(c - w), c))


def oracle_plan(sets, step, max_adjust=F(5)):
    """Brute force: minimise (moves, avoided-35 sets, deviation, plates) over every loadable multiset of every
    candidate weight, with the LIFO cost model of the spec. `sets` = [(requested weight, exact or None)].
    Moves = load of the first set + LIFO transitions + strip of the last stack (each lift starts empty and ends
    stripped). Returns the optimal cost tuple. Written independently of app.plates (own enumeration and own DP)."""
    layers, bases, reqs = [], [], []
    for w, exact in sets:
        base = w if (w - BAR) / 2 in SIDE_STACKS else nearest_loadable(w)
        cands = [base]
        if exact is not None:
            k = -((-(exact - max_adjust)) // F(step))
            while k * step <= exact + max_adjust:
                cw = k * F(step)
                if cw >= BAR and cw != base and (cw - BAR) / 2 in SIDE_STACKS:
                    cands.append(cw)
                k += 1
        nodes = [(cw, st) for cw in cands for st in SIDE_STACKS[(cw - BAR) / 2]]
        layers.append(nodes), bases.append(base), reqs.append(w)

    def own(i, node):
        cw, st = node
        return (int(F(35) in st), abs(cw - reqs[i]), len(st))

    best = []
    for i, nodes in enumerate(layers):
        row = {}
        for node in nodes:
            o = own(i, node)
            if i == 0:
                row[node] = (len(node[1]), *o)
                continue
            pick = None
            for prev, pc in best[i - 1].items():
                if not (node[0] > prev[0] or (node[0] == bases[i] and prev[0] == bases[i - 1])):
                    continue
                cost = (pc[0] + lifo(prev[1], node[1]), pc[1] + o[0], pc[2] + o[1], pc[3] + o[2])
                if pick is None or cost < pick:
                    pick = cost
            if pick is not None:
                row[node] = pick
        best.append(row)
    # terminal cost: the lift ends with the bar stripped, so the last stack's plates all come off
    return min((c[0] + len(node[1]), *c[1:]) for node, c in best[-1].items())


def spec_sets_for(seq, lift, tm, adjustable_warmups=True):
    """The hand-built plate input of one lift in one session, from the spec tables only."""
    out = []
    if lift in ("squat", "deadlift"):
        out.append((BAR, None))
    for pct in (40, 50, 60):
        exact = F(str(tm)) * pct / 100
        out.append((max(BAR, half_up(exact, STEP[lift])), exact if adjustable_warmups else None))
    work = spec_work_sets(seq, lift, tm)
    out += [(w["weight"], None) for w in work]
    kind = where(seq)[1]
    sup = {"leader": 5, "anchor": 3}.get(kind, 0)
    out += [(work[0]["weight"], None)] * sup
    return out


def test_oracle_sanity_examples():
    assert lifo((F(25), F(10)), (F(25), F(25))) == 2
    assert lifo((F(25), F(10)), (F(45), F(5))) == 4
    assert oracle_plan([(F(95), None), (F(135), None)], 5)[0] == 1 + 2 + 1    # load 25; take it off and put 45 on; strip the 45
    assert len(LOADABLE) == len(set(LOADABLE)) and LOADABLE[-1] == BAR + 2 * sum(p * k for p, k in PAIRS.items())


def _planner_cost(sets, step):
    inv = PlateInventory(45.0, ((45.0, 6), (35.0, 2), (25.0, 4), (15.0, 2), (10.0, 4), (5.0, 4), (2.5, 4), (1.25, 2)), frozenset({35.0}))
    plan = plan_plates([PlateSet(float(w), None if e is None else float(e)) for w, e in sets], inv, step=float(step), max_adjust=5.0)
    return plan


def _check_plan_is_valid(plan, sets):
    """Independent verification of a plan: stacks within inventory, weights match, per-set and total LIFO recount."""
    prev, total = (), 0
    for load in plan.loads:
        flat = tuple(F(str(p)) for p, c in load.per_side for _ in range(c))
        assert list(flat) == sorted(flat, reverse=True)
        for p in PLATES:
            assert flat.count(p) <= PAIRS[p]
        assert F(str(load.weight)) == BAR + 2 * sum(flat, F(0))
        assert load.changes == lifo(prev, flat)
        total += load.changes
        prev = flat
    assert total == plan.total_changes
    assert plan.strip_moves == len(prev) and plan.total_moves == total + len(prev)


@pytest.mark.parametrize("tm_seed", range(6))
def test_planner_matches_the_brute_force_oracle_on_every_shipped_session(tm_seed):
    """Every one of the 22 sessions x both lifts, at TMs drawn per seed (seed 0 = the starting TMs)."""
    rnd = random.Random(1000 + tm_seed)
    checked = 0
    for seq in range(22):
        for lift in SESSION_LIFTS["AB"[seq % 2]]:
            tm = START_TM[lift] if tm_seed == 0 else float(half_up(F(rnd.randint(90, 420)), STEP[lift]))
            sets = spec_sets_for(seq, lift, tm)
            opt = oracle_plan(sets, STEP[lift])
            plan = _planner_cost(sets, STEP[lift])
            _check_plan_is_valid(plan, sets)
            assert plan.total_moves == opt[0], (seq, lift, tm, plan.total_moves, opt)
            assert (plan.avoided_sets, round(plan.total_deviation, 6), plan.total_plates) == \
                   (opt[1], round(float(opt[2]), 6), opt[3]), (seq, lift, tm, plan.cost, opt)
            checked += 1
    assert checked == 44


def test_the_glue_in_the_service_agrees_with_the_oracle_inputs():
    """services.payload.plan_lift feeds the planner exactly the spec's sets (bar, warm-ups adjustable, work, FSL)."""
    from app.services.payload import plan_lift, plate_inventory
    prog = load_program()
    inv = plate_inventory(prog)
    rnd = random.Random(77)
    for seq in range(22):
        for lift in SESSION_LIFTS["AB"[seq % 2]]:
            tm = float(half_up(F(rnd.randint(100, 400)), STEP[lift]))
            rx = prescribe_session(prog, {k: (tm if k == lift else float(START_TM[k])) for k in START_TM}, position_for(prog, seq))
            lp = next(x for x in rx.lifts if x.lift == lift)
            assert plan_lift(prog, lp, inv).total_moves == oracle_plan(spec_sets_for(seq, lift, tm), STEP[lift])[0]


def test_planner_matches_the_oracle_on_random_sequences():
    rnd = random.Random(20261125)
    n_adjusted = 0
    for trial in range(120):
        step = rnd.choice([F(5), F(5, 2)])
        n = rnd.randint(2, 9)
        sets = []
        for i in range(n):
            w = BAR + step * rnd.randint(0, 120)
            if rnd.random() < 0.08:
                w = F(rnd.randint(450, 700))                       # may exceed what the plates can load
            if rnd.random() < 0.06:
                w = F(rnd.randint(10, 60))                         # below / near the bar
            if rnd.random() < 0.05:
                w = F(rnd.randint(450, 5000), 10)                  # arbitrary tenths, usually unloadable
            exact = (w + F(rnd.choice([-2, -1, 0, 0.5, 1, 2]))) if rnd.random() < 0.4 else None
            sets.append((w, None if exact is None else F(str(exact))))
        if rnd.random() < 0.3 and len(sets) > 2:
            sets = sets[:1] + [sets[1]] * 3 + sets[2:]                # repeated identical sets
        plan = _planner_cost(sets, step)
        _check_plan_is_valid(plan, sets)
        opt = oracle_plan(sets, step)
        assert plan.total_moves == opt[0], (trial, [(float(a), b and float(b)) for a, b in sets], plan.total_moves, opt)
        assert (plan.avoided_sets, round(plan.total_deviation, 6), plan.total_plates) == (opt[1], round(float(opt[2]), 6), opt[3]), trial
        n_adjusted += any("adjusted" in l.flags for l in plan.loads)
    assert n_adjusted > 0


# ---------------------------------------------------------------------------------- plate edge cases

@pytest.mark.parametrize("w, expect", [(44.0, 45.0), (10.0, 45.0), (557.5, 557.5), (560.0, 560.0), (587.5, 587.5), (590.0, 587.5), (900.0, 587.5)])
def test_out_of_range_weights_are_clamped_to_loadable_and_flagged(w, expect):
    plan = _planner_cost([(F(str(w)), None)], 5)
    load = plan.loads[0]
    assert load.weight == float(expect)
    assert ("unloadable" in load.flags) == (F(str(w)) != expect)
    assert load.requested == w


def test_no_set_is_ever_planned_below_the_bar_or_over_the_inventory():
    for seq in range(22):
        for lift in SESSION_LIFTS["AB"[seq % 2]]:
            for tm in (45.0, 50.0, 60.0, 1500.0):
                tm = float(half_up(F(str(tm)), STEP[lift]))
                sets = spec_sets_for(seq, lift, tm)
                plan = _planner_cost(sets, STEP[lift])
                _check_plan_is_valid(plan, sets)
                assert all(45.0 <= l.weight <= 587.5 for l in plan.loads)


# ------------------------------------------------------------------------------ defects found in review

def test_a_proposal_below_the_bar_must_not_be_created():
    import tempfile
    from pathlib import Path
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "low.toml"
        path.write_text(default_program_path().read_text().replace("press = 105.0", "press = 47.5"))
        with TestClient(create_app(program_path=path, db_path=Path(d) / "low.db", clock=lambda: FIXED_NOW)) as c:
            log_next(c)
            p = next_payload(c)
            slot = top_slot(p, "press")
            out = post(c, "/sessions", build_body(p, only={slot}, overrides={slot: (40.0, 2)})).json()
            for prop in out["new_proposals"]:
                assert prop["proposed_tm"] >= 45.0, prop


def test_a_below_bar_calibration_proposal_is_raised_to_the_bar_and_accepts(tmp_path):
    path = tmp_path / "low.toml"
    path.write_text(default_program_path().read_text().replace("press = 105.0", "press = 47.5"))
    with TestClient(create_app(program_path=path, db_path=tmp_path / "low.db", clock=lambda: FIXED_NOW)) as c:
        log_next(c)
        p = next_payload(c)
        slot = top_slot(p, "press")
        out = post(c, "/sessions", build_body(p, only={slot}, overrides={slot: (40.0, 2)})).json()
        press = [x for x in out["new_proposals"] if x["lift"] == "press"]
        assert press and press[0]["proposed_tm"] == 45.0       # -10% would be 42.5: clamped to the bar
        r = post(c, f"/tm-proposals/{press[0]['id']}/decision", {"client_uuid": new_uuid(), "decision": "accept"})
        assert r.status_code == 200 and r.json()["tm_applied"] == 45.0


def test_a_tm_at_the_bar_gets_no_calibration_fail_proposal(tmp_path):
    path = tmp_path / "bar.toml"
    path.write_text(default_program_path().read_text().replace("press = 105.0", "press = 45.0"))
    with TestClient(create_app(program_path=path, db_path=tmp_path / "bar.db", clock=lambda: FIXED_NOW)) as c:
        log_next(c)
        p = next_payload(c)
        slot = top_slot(p, "press")
        out = post(c, "/sessions", build_body(p, only={slot}, overrides={slot: (40.0, 1)})).json()
        assert [x for x in out["new_proposals"] if x["lift"] == "press"] == []


def test_derived_tm_proposals_never_go_below_the_bar_for_any_reason():
    from app.program.progression import adjust_tm
    prog = load_program(default_program_path())
    pos = position_for(prog, 20)                  # a TM-test session A: squat and bench
    tms = {"squat": 45.0, "bench": 47.5, "deadlift": 50.0, "press": 47.5}
    out = propose_tm_test(prog, pos, tms, {l: TopSetResult(l, 45.0, 0) for l in ("squat", "bench")})
    assert [p.lift for p in out] == ["bench"]     # squat is already at the bar: nothing lower to propose
    assert out[0].proposed_tm == 45.0
    assert adjust_tm(prog, "bench", 47.5, -10) == 42.5      # adjust_tm itself stays unclamped
