"""Independent review r2 of the "program-data" change set (spec-v2 Plates, Calibration, TM test, Logging).

Everything expected here is re-derived from docs/spec-v2.md with exact Fraction arithmetic and a hand-written copy of the
program tables. Nothing is read from the TOML or computed by the engine under test. New angles, not covered by r1:

  * calibration: all four lifts through the real two-session flow (deadlift and press too), a wide rep grid, and
    property checks (monotone, on the step grid, inside the window);
  * TM test on EVOLVED training maxes (the accepted TMs of a full walk through the program), per lift and per session;
  * null/0/omitted weight: the fallback is the server's loaded weight, never the client's `prescribed_weight`;
  * manual TM guards at the +/-25% boundary for all four lifts, and the `bad_tm` rule for 0 and negative values;
  * the offline-queue protocol: seq-omitted and seq-given bodies delivered in random order converge;
  * minimum sessions (extra sets stored, never counted; empty-ish sessions still advance the program);
  * unloadable weights end to end on two custom inventories;
  * labels over the whole walk (and the first session of the next macro cycle, which is no longer a calibration);
  * a brute-force LIFO plate oracle (own enumeration, own physical-simulation move count, FULL cost vector and the
    biggest-first tie-break) against the planner: every shipped session of the walk, plus random inventories.

Tests marked xfail(strict) document defects found in review (none left); they flip to failures when the defect is fixed, so
remove the marker then.
"""
import itertools
import json
import random
import re
import shutil
import sqlite3
from fractions import Fraction as F

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.plates import PlateInventory, PlateSet, plan_plates, transition_moves
from app.program.config import default_program_path, load_program
from app.program.position import position_for
from app.program.progression import TopSetResult, propose_calibration
from tests.api_helpers import (
    accept_all_pending, build_body, decide, get, lift_sets, log_next, new_uuid, next_payload, post, top_slot,
)
from tests.conftest import FIXED_NOW

# ===================================================================================== spec tables, written by hand

STEP = {"squat": F(5), "bench": F(5, 2), "deadlift": F(5), "press": F(5, 2)}
START_TM = {"squat": 240, "bench": 180, "deadlift": 315, "press": 105}
SESSION_LIFTS = {"A": ("squat", "bench"), "B": ("deadlift", "press")}
BAR = F(45)
BLOCKS = [("leader", 3), ("leader", 3), ("deload", 1), ("anchor", 3), ("tm_test", 1)]      # 11 waves = 22 sessions
WORK = {  # (kind, wave) -> [(pct, reps, reps_max, amrap)]
    ("leader", 0): [(65, 5, None, 0), (75, 5, None, 0), (85, 5, None, 0)],
    ("leader", 1): [(70, 5, None, 0), (80, 5, None, 0), (90, 5, None, 0)],
    ("leader", 2): [(75, 5, None, 0), (85, 5, None, 0), (95, 5, None, 0)],
    ("anchor", 0): [(65, 5, None, 0), (75, 5, None, 0), (85, 5, None, 1)],
    ("anchor", 1): [(70, 3, None, 0), (80, 3, None, 0), (90, 3, None, 1)],
    ("anchor", 2): [(75, 5, None, 0), (85, 3, None, 0), (95, 1, None, 1)],
    ("deload", 0): [(70, 5, None, 0), (80, 3, 5, 0), (90, 1, None, 0), (100, 1, None, 0)],
    ("tm_test", 0): [(70, 5, None, 0), (80, 5, None, 0), (90, 5, None, 0), (100, 3, 5, 0)],
}
SUPPLEMENTAL_SETS = {"leader": 5, "anchor": 3, "deload": 0, "tm_test": 0}
AMRAP_TEXT, AMRAP_LONG = "AMRAP @ 2 RIR", "As many reps as possible, stop with 2 reps in reserve"


def half_up(x, step) -> F:
    x, step = F(x), F(step)
    return ((x / step + F(1, 2)) // 1) * step


def floor_to(x, step) -> F:
    return (F(x) / F(step) // 1) * F(step)


def where(seq: int):
    """(session letter, block kind, wave within the block) of session `seq` from the spec's block sequence."""
    wave_global = (seq // 2) % 11
    for kind, n in BLOCKS:
        if wave_global < n:
            return "AB"[seq % 2], kind, wave_global
        wave_global -= n
    raise AssertionError


def spec_sets(seq: int, lift: str, tm) -> list[dict]:
    """Every set of one lift in session `seq`, in order, straight from the spec (nominal weights, rounded and floored)."""
    _, kind, wave = where(seq)
    tm = F(str(tm))
    out = []
    if lift in ("squat", "deadlift"):
        out.append({"kind": "bar", "pct": None, "weight": BAR, "exact": BAR})
    for pct in (40, 50, 60):
        out.append({"kind": "warmup", "pct": pct, "weight": max(BAR, half_up(tm * pct / 100, STEP[lift])), "exact": tm * pct / 100})
    for pct, reps, reps_max, amrap in WORK[(kind, wave)]:
        out.append({"kind": "amrap" if amrap else "work", "pct": pct, "reps": reps, "reps_max": reps_max,
                    "weight": max(BAR, half_up(tm * pct / 100, STEP[lift])), "exact": tm * pct / 100})
    first = max(BAR, half_up(tm * WORK[(kind, wave)][0][0] / 100, STEP[lift]))
    out += [{"kind": "supplemental", "pct": WORK[(kind, wave)][0][0], "weight": first, "exact": tm * WORK[(kind, wave)][0][0] / 100}
            for _ in range(SUPPLEMENTAL_SETS[kind])]
    return out


# ============================================================================================ shared fixtures

def snapshot(src, dst):
    a, b = sqlite3.connect(src), sqlite3.connect(dst)
    a.backup(b)
    a.close(), b.close()


def open_copy(snap, tmp_path, name, program_path=None):
    dst = tmp_path / f"{name}.db"
    shutil.copy(snap, dst)
    c = TestClient(create_app(db_path=dst, clock=lambda: FIXED_NOW, **({"program_path": program_path} if program_path else {})))
    c.__enter__()
    return c


@pytest.fixture
def copies(tmp_path):
    """Open an app on a private copy of a snapshot database; closed after the test."""
    made = []

    def make(snap, name=None, program_path=None):
        c = open_copy(snap, tmp_path, name or f"c{len(made)}", program_path)
        made.append(c)
        return c

    yield make
    for c in made:
        c.__exit__(None, None, None)


@pytest.fixture(scope="module")
def walk(tmp_path_factory):
    """Walk the whole program through the API (every session logged as prescribed, every proposal accepted so the TMs
    move). Returns the payload of each seq 0..22 and database snapshots taken just before seq 0, 1, 5, 20 and 21."""
    d = tmp_path_factory.mktemp("walk")
    payloads, snaps = {}, {}
    with TestClient(create_app(db_path=d / "w.db", clock=lambda: FIXED_NOW)) as c:
        for seq in range(23):
            payloads[seq] = next_payload(c)
            assert payloads[seq]["seq"] == seq
            if seq in (0, 1, 20, 21):
                snaps[seq] = d / f"at{seq}.db"
                snapshot(d / "w.db", snaps[seq])
            if seq == 22:
                break
            log_next(c)
            accept_all_pending(c)
    return payloads, snaps


@pytest.fixture(scope="module")
def unaccepted(tmp_path_factory):
    """Sessions 0..5 logged as prescribed and NOTHING accepted: the TMs in force are still the starting TMs and the four
    cycle-end proposals (TM + increment) are pending. Snapshot at seq 6."""
    d = tmp_path_factory.mktemp("unacc")
    with TestClient(create_app(db_path=d / "u.db", clock=lambda: FIXED_NOW)) as c:
        for _ in range(6):
            log_next(c)
        assert get(c, "/program").json()["completed_sessions"] == 6
        snapshot(d / "u.db", d / "at6.db")
    return d / "at6.db"


def proposals_by_lift(client, reason=None):
    got = get(client, "/tm-proposals").json()["proposals"]
    return {x["lift"]: x for x in got if reason is None or x["reason"] == reason}


def err(r):
    return r.json()["detail"]


# ============================================================================================ (1) calibration

def cal_oracle(tm, lift, weight, reps):
    """Spec-v2 Calibration: reps < 5 -> TM - 10% (rounded to nearest step). Else 85% of w * (1 + (reps + 2) / 30),
    rounded to the lift step, clamped to [round(0.9 TM), floor(1.1 TM)] (the fail rule's value and the cap that may never be
    exceeded). Returns the proposed TM, or None when it equals the current TM."""
    tm, w, step = F(str(tm)), F(str(weight)), STEP[lift]
    lo, hi = half_up(tm * F(9, 10), step), floor_to(tm * F(11, 10), step)
    if reps < 5:
        proposed = lo
    else:
        proposed = min(max(half_up(w * (1 + F(reps + 2, 30)) * F(85, 100), step), lo), hi)
    proposed = max(proposed, BAR)
    return None if proposed == tm else float(proposed)


def cal_weight(lift):
    """The 85% set of the first Leader wave: 85% of the starting TM, rounded to the step."""
    return float(half_up(F(START_TM[lift]) * F(85, 100), STEP[lift]))


def test_the_85_percent_sets_are_what_the_spec_says(walk):
    p = walk[0][0]
    assert {l: cal_weight(l) for l in START_TM} == {"squat": 205.0, "bench": 152.5, "deadlift": 270.0, "press": 90.0}
    for lift in ("squat", "bench"):
        s = next(x for x in lift_sets(p, lift) if x["slot"] == f"{lift}:work:3")
        assert (s["pct"], s["weight"], s["calibration"]) == (85, cal_weight(lift), True)
    p1 = walk[0][1]
    for lift in ("deadlift", "press"):
        s = next(x for x in lift_sets(p1, lift) if x["slot"] == f"{lift}:work:3")
        assert (s["pct"], s["weight"], s["calibration"]) == (85, cal_weight(lift), True)


HAND_VALUES = {   # (lift, reps) -> proposed TM, worked by hand from the spec (None = hold, no proposal)
    ("squat", 5): 215.0, ("squat", 9): None, ("squat", 10): 245.0, ("squat", 14): 260.0,
    ("bench", 5): 162.5, ("bench", 9): 177.5, ("bench", 10): 182.5, ("bench", 14): 197.5,
    ("deadlift", 5): 285.0, ("deadlift", 9): None, ("deadlift", 10): 320.0, ("deadlift", 14): 345.0,
    ("press", 5): 95.0, ("press", 9): None, ("press", 10): 107.5, ("press", 14): 115.0,
}


@pytest.mark.parametrize("lift, reps", sorted(HAND_VALUES))
def test_hand_worked_calibration_values_for_all_four_lifts(lift, reps):
    """e.g. deadlift 270 x 10: 270 * (1 + 12/30) = 378, x 0.85 = 321.3 -> 320. Both the hand value and the oracle agree."""
    assert cal_oracle(START_TM[lift], lift, cal_weight(lift), reps) == HAND_VALUES[(lift, reps)]


@pytest.mark.parametrize("session, lifts", [(0, ("squat", "bench")), (1, ("deadlift", "press"))])
@pytest.mark.parametrize("reps", [0, 3, 4, 5, 6, 8, 9, 10, 11, 12, 14, 20, 30])
def test_calibration_through_the_api_matches_the_oracle(walk, copies, session, lifts, reps):
    """The real flow for every lift: the proposal (or the absence of one) for a top set done at the prescribed weight."""
    snap = walk[1][session]
    c = copies(snap)
    p = next_payload(c)
    assert p["seq"] == session
    slots = {l: f"{l}:work:3" for l in lifts}
    body = build_body(p, only=set(slots.values()), overrides={s: (cal_weight(l), reps) for l, s in slots.items()})
    out = post(c, "/sessions", body)
    assert out.status_code == 201, out.text
    got = {x["lift"]: x for x in out.json()["new_proposals"]}
    for lift in lifts:
        want = cal_oracle(START_TM[lift], lift, cal_weight(lift), reps)
        assert (got[lift]["proposed_tm"] if lift in got else None) == want, (lift, reps)
        if lift in got:
            assert got[lift]["reason"] == "calibration" and got[lift]["current_tm"] == START_TM[lift]
            assert got[lift]["trigger_seq"] == session


@pytest.mark.parametrize("lift", list(START_TM))
def test_calibration_grid_against_the_oracle_and_properties(lift):
    """Pure function over a grid of TMs, weights and reps: equal to the oracle, never off the step grid, never outside
    the window, never below the bar, and monotone in reps."""
    prog = load_program()
    pos = position_for(prog, 0 if lift in SESSION_LIFTS["A"] else 1)
    tms = [F(str(x)) for x in (45, 47.5, 50, 87.5, 105, 135, 180, 240, 315, 400, 557.5)]
    for tm in tms:
        tm = half_up(tm, STEP[lift])
        for scale in (F(1, 2), F(8, 10), F(1), F(12, 10), F(2)):
            weight = max(F(1, 4), half_up(tm * F(85, 100) * scale, F(5, 2)))
            last = None
            for reps in range(0, 31):
                top = TopSetResult(lift, float(weight), reps, f"{lift}:work:3")
                got = propose_calibration(prog, pos, lift, float(tm), top)
                want = cal_oracle(tm, lift, weight, reps)
                assert (got.proposed_tm if got else None) == want, (lift, tm, weight, reps)
                value = float(tm) if got is None else got.proposed_tm
                assert F(str(value)) % STEP[lift] == 0 and value >= 45
                if tm >= 90:                              # the window is meaningful away from the bar
                    assert value <= float(floor_to(tm * F(11, 10), STEP[lift]))
                    assert value >= float(half_up(tm * F(9, 10), STEP[lift]))
                if reps >= 5:
                    assert last is None or value >= last, "more reps must never lower the proposal"
                    last = value


def test_five_reps_exactly_is_the_estimate_not_the_fail_rule_and_four_is_minus_ten():
    """Bench TM 180, 152.5: 4 reps -> -10% = 162.5; 5 reps -> estimate 159.9 clamps UP to the same 162.5 (still clamped=True)."""
    prog = load_program()
    pos = position_for(prog, 0)
    four = propose_calibration(prog, pos, "bench", 180.0, TopSetResult("bench", 152.5, 4, "bench:work:3"))
    five = propose_calibration(prog, pos, "bench", 180.0, TopSetResult("bench", 152.5, 5, "bench:work:3"))
    assert four.proposed_tm == five.proposed_tm == 162.5
    assert four.detail["clamped"] is False and five.detail["clamped"] is True and "rir" not in four.detail
    assert five.detail["rir"] == 2 and five.detail["e1rm"] == pytest.approx(152.5 * (1 + 7 / 30), abs=0.01)


def test_calibration_is_not_proposed_for_a_lift_in_the_wrong_session_or_after_session_two(walk, copies):
    """Deadlift and press are calibration lifts at seq 1 only; at seq 22 (macro cycle 2) nothing calibrates."""
    c = copies(walk[1][20])
    p = next_payload(c)
    out = post(c, "/sessions", build_body(p, overrides={f"{l}:work:4": (float(START_TM[l]) * 1.0, 20) for l in SESSION_LIFTS["A"]}))
    assert [x for x in out.json()["new_proposals"] if x["reason"] == "calibration"] == []


# ===================================================================================== (2) TM test on evolved TMs

def tm_test_inputs(p, grid):
    """{lift: (weight, reps)} -> (body, prescribed 100% weights) for the TM-test payload `p`."""
    overrides, only, full = {}, set(), {}
    for lift, (w, reps) in grid.items():
        slot = top_slot(p, lift)
        assert slot == f"{lift}:work:4"
        overrides[slot], only = (w, reps), only | {slot}
        full[lift] = next(s for s in lift_sets(p, lift) if s["slot"] == slot)["weight"]
    body = build_body(p, only=only, overrides=overrides)
    for s in body["sets"]:
        if s["weight"] is not None and s["weight"] < 0:       # not used; keeps the helper total
            s["weight"] = None
    return body, full


def tm_fail_value(tm, lift):
    return float(max(BAR, half_up(F(str(tm)) * F(9, 10), STEP[lift])))


def test_the_walk_reaches_the_tm_test_with_moved_tms_and_100_percent_sets_at_the_tm(walk):
    for seq in (20, 21):
        p = walk[0][seq]
        assert p["block"]["kind"] == "tm_test"
        for lift in p["lifts"]:
            top = next(s for s in lift["sets"] if s["pct"] == 100)
            assert top["weight"] == top["nominal_weight"] == lift["tm"] and top["slot"] == f"{lift['lift']}:work:4"
            assert top["label"] == {"kind": "range", "text": "3-5 reps", "long_text": "Aim for 3 to 5 reps"}
    # the TMs really did move away from the starting TMs, otherwise this module would only repeat r1
    assert walk[0][20]["tms"] != {"squat": 240.0, "bench": 180.0}


# (weight relative to the prescribed 100% weight: None = not typed, 0 = typed zero, else a delta in step units), reps
TM_CASES = [(d, r) for d in (None, 0.0, "zero", -2, -1, "-quarter", "same", 1, 3) for r in (0, 2, 3, 4, 5, 8)
            if not (d == "zero" and r > 3)]


def _weight(rel, full, step):
    return {None: None, "zero": 0.0, "same": full, "-quarter": full - 0.25, 0.0: full}.get(rel, None) if rel in (None, "zero", "same", "-quarter", 0.0) \
        else full + rel * float(step)


@pytest.mark.parametrize("seq", [20, 21])
@pytest.mark.parametrize("rel, reps", TM_CASES)
def test_tm_test_rule_on_evolved_tms(walk, copies, seq, rel, reps):
    """Fails iff reps < 3 or the logged weight is lighter than the prescribed 100% weight. A missing weight is as prescribed."""
    c = copies(walk[1][seq])
    p = next_payload(c)
    grid, full = {}, {}
    for lift in SESSION_LIFTS["AB"[seq % 2]]:
        prescribed = next(s for s in lift_sets(p, lift) if s["pct"] == 100)["weight"]
        full[lift] = prescribed
        grid[lift] = (_weight(rel, prescribed, STEP[lift]), reps)
    body, _ = tm_test_inputs(p, {l: (w if w is not None else 1.0, r) for l, (w, r) in grid.items()})
    for s in body["sets"]:                                   # a real "not typed": null on the wire
        if grid[s["slot"].split(":")[0]][0] is None:
            s["weight"] = None
        if grid[s["slot"].split(":")[0]][0] == "zero":
            s["weight"] = 0.0
    out = post(c, "/sessions", body)
    assert out.status_code == 201, out.text
    got = {x["lift"]: x for x in out.json()["new_proposals"] if x["reason"] == "tm_test_fail"}
    for lift, (w, r) in grid.items():
        effective = full[lift] if not w else w                  # not typed or 0 -> as prescribed
        fails = r < 3 or F(str(effective)) < F(str(full[lift]))
        tm = p["tms"][lift]
        if fails:
            assert lift in got, (lift, w, r)
            assert got[lift]["proposed_tm"] == tm_fail_value(tm, lift) and got[lift]["current_tm"] == tm
            assert got[lift]["detail"]["lighter_than_prescribed"] == (F(str(effective)) < F(str(full[lift])))
            assert got[lift]["detail"]["prescribed_weight"] == full[lift]
        else:
            assert lift not in got, (lift, w, r)


def test_one_pound_lighter_than_the_100_percent_weight_fails_even_with_five_reps(walk, copies):
    c = copies(walk[1][20])
    p = next_payload(c)
    squat = p["tms"]["squat"]
    body, _ = tm_test_inputs(p, {"squat": (squat - 1.0, 5)})
    out = post(c, "/sessions", body).json()
    assert [(x["lift"], x["proposed_tm"]) for x in out["new_proposals"]] == [("squat", tm_fail_value(squat, "squat"))]


def test_a_tm_test_fail_proposal_is_accepted_at_the_next_session_and_lowers_the_prescription(walk, copies):
    """End of the loop: fail -> pending -10% -> Accept -> the next macro cycle prescribes the lower TM."""
    c = copies(walk[1][20])
    p = next_payload(c)
    squat = p["tms"]["squat"]
    out = post(c, "/sessions", tm_test_inputs(p, {"squat": (squat, 1)})[0]).json()
    pid = out["new_proposals"][0]["id"]
    assert decide(c, pid).json()["tm_applied"] == tm_fail_value(squat, "squat")
    log_next(c)                                                       # seq 21 (B)
    nxt = next_payload(c)
    assert nxt["seq"] == 22 and nxt["tms"]["squat"] == tm_fail_value(squat, "squat")


# ======================================================================================== (3) missing weight

@pytest.mark.parametrize("session, lift", [(0, "squat"), (0, "bench"), (1, "deadlift"), (1, "press")])
@pytest.mark.parametrize("how", ["null", "zero", "omitted", "null_with_lying_prescribed_weight"])
@pytest.mark.parametrize("reps", [5, 10, 14])
def test_missing_top_set_weight_falls_back_to_the_servers_loaded_weight(walk, copies, session, lift, how, reps):
    """The client's own `prescribed_weight` (it can lie, or be missing) never feeds the derivation: the server's plate
    plan does. Same proposal as when the weight is typed in."""
    c = copies(walk[1][session])
    p = next_payload(c)
    slot = f"{lift}:work:3"
    body = build_body(p, only={slot}, overrides={slot: (cal_weight(lift), reps)})
    row = body["sets"][0]
    if how == "null":
        row["weight"] = None
    elif how == "zero":
        row["weight"] = 0
    elif how == "omitted":
        del row["weight"]
    else:
        row["weight"], row["prescribed_weight"] = None, 1500.0
    out = post(c, "/sessions", body)
    assert out.status_code == 201, out.text
    got = {x["lift"]: x for x in out.json()["new_proposals"]}
    want = cal_oracle(START_TM[lift], lift, cal_weight(lift), reps)
    assert (got[lift]["proposed_tm"] if lift in got else None) == want
    if lift in got:
        assert got[lift]["detail"]["weight"] == cal_weight(lift)
    stored = c.app.state.db_path
    conn = sqlite3.connect(stored)
    w = conn.execute("SELECT weight FROM set_logs WHERE slot = ?", (slot,)).fetchone()[0]
    conn.close()
    assert w in (None, 0, 0.0)                                          # the log keeps what was sent


def test_a_typed_weight_always_beats_the_fallback(walk, copies):
    c = copies(walk[1][0])
    p = next_payload(c)
    out = post(c, "/sessions", build_body(p, only={"squat:work:3"}, overrides={"squat:work:3": (225.0, 10)})).json()
    # 225 x 10: e1rm 225 * 1.4 = 315, x .85 = 267.75 -> 270, capped at +10% (264 -> 260)
    assert [x["proposed_tm"] for x in out["new_proposals"]] == [260.0]


# =================================================================================== (4) manual TM override

def deviates(tm, cur) -> bool:
    return abs(F(str(tm)) - F(str(cur))) * 4 > F(str(cur))


def candidates(lift):
    cur, step = F(START_TM[lift]), STEP[lift]
    pts = {45, 50, 90, 135, 1500, 1000}
    for edge in (cur * F(3, 4), cur * F(5, 4)):
        base = floor_to(edge, step)
        pts |= {base + k * step for k in range(-3, 5)}
    return sorted(F(str(p)) for p in pts if F(p) % step == 0 and 45 <= p <= 1500)


@pytest.mark.parametrize("lift", list(START_TM))
def test_confirm_boundary_for_every_candidate_near_the_25_percent_edges(unaccepted, copies, lift):
    """For each step-aligned candidate: >25% from the TM in force -> 422 tm_needs_confirm (details, nothing recorded);
    exactly 25% or inside -> accepted, and the same candidate with confirm=true is accepted too."""
    needs, ok = [], []
    for cand in candidates(lift):
        (needs if deviates(cand, START_TM[lift]) else ok).append(float(cand))
    assert needs and ok
    c = copies(unaccepted)
    pid = proposals_by_lift(c)[lift]["id"]
    for tm in needs:
        r = decide(c, pid, tm=tm)
        assert r.status_code == 422 and err(r)["code"] == "tm_needs_confirm", (lift, tm, r.text)
        assert err(r)["current_tm"] == START_TM[lift] and err(r)["requested_tm"] == tm and err(r)["max_deviation_pct"] == 25
        assert decide(c, pid, tm=tm, confirm=False).status_code == 422
    assert proposals_by_lift(c)[lift]["status"] == "pending"
    for n, tm in enumerate(ok):
        c2 = copies(unaccepted, f"{lift}_{n}")
        pid2 = proposals_by_lift(c2)[lift]["id"]
        r = decide(c2, pid2, tm=tm)
        assert r.status_code == 200 and r.json()["tm_applied"] == tm, (lift, tm, r.text)
    for n, tm in enumerate(needs[:3] + needs[-3:]):
        c3 = copies(unaccepted, f"{lift}_c{n}")
        r = decide(c3, proposals_by_lift(c3)[lift]["id"], tm=tm, confirm=True)
        assert r.status_code == 200 and r.json()["tm_applied"] == tm


@pytest.mark.parametrize("lift", list(START_TM))
@pytest.mark.parametrize("tm", [44.0, 40.0, 30.0, 10.0, 5.0, 2.5])
@pytest.mark.parametrize("confirm", [None, True])
def test_manual_tm_below_the_bar_is_422_bad_tm(unaccepted, copies, lift, tm, confirm):
    c = copies(unaccepted)
    pid = proposals_by_lift(c)[lift]["id"]
    r = decide(c, pid, tm=tm, confirm=confirm)
    assert r.status_code == 422 and err(r)["code"] == "bad_tm", r.text
    assert proposals_by_lift(c)[lift]["status"] == "pending"


@pytest.mark.parametrize("lift", ["squat", "deadlift"])
def test_the_bar_itself_is_a_valid_tm_only_with_confirm_and_off_step_values_stay_bad_tm(unaccepted, copies, lift):
    c = copies(unaccepted)
    pid = proposals_by_lift(c)[lift]["id"]
    assert err(decide(c, pid, tm=45.0))["code"] == "tm_needs_confirm"
    assert err(decide(c, pid, tm=47.5, confirm=True))["code"] == "bad_tm"          # 47.5 is not a multiple of 5
    ok = decide(c, pid, tm=45.0, confirm=True)
    assert ok.status_code == 200 and ok.json()["tm_applied"] == 45.0
    assert get(c, "/program").json()["tms"][lift]["source"] == "manual"


def test_deviation_ignores_what_other_pending_proposals_say_and_uses_the_tm_in_force(unaccepted, copies):
    """The pending proposal of a lift (cycle end: 250) does not move the window: 25% is measured from the TM in force (240)."""
    c = copies(unaccepted)
    props = proposals_by_lift(c)
    assert props["squat"]["proposed_tm"] == 250.0 and props["squat"]["current_tm"] == 240.0
    assert decide(c, props["squat"]["id"], tm=305.0).status_code == 422             # +27% of 240 (it is +22% of 250)
    assert decide(c, props["squat"]["id"], tm=300.0).status_code == 200


def test_a_hold_and_a_plain_accept_never_need_confirm(unaccepted, copies):
    c = copies(unaccepted)
    props = proposals_by_lift(c)
    assert decide(c, props["squat"]["id"]).json()["tm_applied"] == 250.0
    r = post(c, f"/tm-proposals/{props['bench']['id']}/decision", {"client_uuid": new_uuid(), "decision": "hold"})
    assert r.status_code == 200 and r.json()["tm_applied"] is None


# ============================================================================================ (5) session_not_due

def session_body(letter, uuid=None, seq=None, marker=0):
    """A minimal valid body for a session of `letter` in any Leader block: one main work set."""
    lift = "squat" if letter == "A" else "deadlift"
    return {"client_uuid": uuid or new_uuid(), "seq": seq, "session_key": letter,
            "performed_at": f"2026-11-26T18:{marker:02d}:00Z", "minimum": False, "note": None,
            "sets": [{"slot": f"{lift}:work:1", "weight": 155.0, "reps": 5}]}


def counts(db_file):
    conn = sqlite3.connect(db_file)
    out = {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("sessions", "set_logs", "events", "tm_proposals")}
    conn.close()
    return out


def test_a_seq_less_session_that_is_not_due_is_a_retryable_409_and_leaves_no_trace(client, db_path):
    before = counts(db_path)
    uid = new_uuid()
    r = post(client, "/sessions", session_body("B", uid))
    assert r.status_code == 409
    assert err(r) == {"code": "session_not_due", "message": err(r)["message"], "expected_seq": 0, "expected_session_key": "A"}
    assert counts(db_path) == before
    assert post(client, "/sessions", session_body("A")).status_code == 201
    again = post(client, "/sessions", session_body("B", uid))                          # same uuid, now due
    assert again.status_code == 201 and again.json()["session"]["seq"] == 1 and again.json()["duplicate"] is False


def test_the_same_early_key_is_a_permanent_422_when_seq_is_given_and_a_409_gap_when_seq_is_ahead(client):
    assert err(post(client, "/sessions", session_body("B", seq=0)))["code"] == "session_mismatch"
    r = post(client, "/sessions", session_body("B", seq=1))
    assert r.status_code == 409 and err(r)["code"] == "seq_gap" and err(r)["expected_seq"] == 0
    assert err(post(client, "/sessions", session_body("C")))["code"] == "unknown_session_key"
    assert err(post(client, "/sessions", session_body("C", seq=3)))["code"] == "unknown_session_key"


def test_a_replay_of_a_landed_session_is_a_duplicate_even_after_its_key_stopped_being_due(client):
    uid = new_uuid()
    assert post(client, "/sessions", session_body("A", uid)).status_code == 201
    r = post(client, "/sessions", session_body("A", uid))                               # A is no longer due
    assert r.status_code == 200 and r.json()["duplicate"] is True


@pytest.mark.parametrize("seed", range(8))
@pytest.mark.parametrize("with_seq", [False, True])
def test_an_offline_queue_converges_whatever_the_delivery_order(tmp_path, seed, with_seq):
    """Eight sessions queued offline, delivered in a random order, retrying every 409 until it lands. Whatever the order,
    all land exactly once, strictly alternating A, B, A, B...; a second delivery of any of them is a 200 duplicate."""
    rnd = random.Random(seed)
    letters = "ABABABAB"
    queue = [session_body(letters[i], seq=i if with_seq else None, marker=i) for i in range(8)]
    order = list(range(8))
    rnd.shuffle(order)
    with TestClient(create_app(db_path=tmp_path / "q.db", clock=lambda: FIXED_NOW)) as c:
        pending, passes, landed = order, 0, []
        while pending:
            passes += 1
            assert passes <= 9, "must converge within one pass per queued session"
            retry = []
            for i in pending:
                r = post(c, "/sessions", queue[i])
                if r.status_code == 201:
                    landed.append(i)
                else:
                    assert r.status_code == 409 and err(r)["code"] in ("seq_gap", "session_not_due"), r.text
                    retry.append(i)
            assert len(retry) < len(pending), "a pass must make progress"
            pending = retry
        done = get(c, "/program").json()
        assert done["completed_sessions"] == 8
        keys = [s["session_key"] for s in sorted(done["recent_sessions"], key=lambda s: s["seq"])]
        assert keys == list(letters)
        if with_seq:                                                                  # explicit seq keeps each body's own slot
            assert [s["seq"] for s in sorted(done["recent_sessions"], key=lambda s: s["seq"])] == list(range(8))
        for body in queue:
            r = post(c, "/sessions", body)
            assert r.status_code == 200 and r.json()["duplicate"] is True


def test_documented_hazard_a_stale_seq_less_body_lands_later_as_another_session(client):
    """plan 6.4: omitting seq lets a re-sent A (new uuid) be refused now (409) and accepted once B has landed, as seq 2."""
    assert post(client, "/sessions", session_body("A", marker=1)).status_code == 201
    stale = session_body("A", marker=1)
    assert post(client, "/sessions", stale).status_code == 409                          # B is due: retryable
    assert post(client, "/sessions", session_body("B", marker=2)).status_code == 201
    r = post(client, "/sessions", stale)
    assert r.status_code == 201 and r.json()["session"]["seq"] == 2


# ============================================================================================ (6) minimum sessions

def rows(db_file, sql, *args):
    conn = sqlite3.connect(db_file)
    out = conn.execute(sql, args).fetchall()
    conn.close()
    return out


def test_minimum_stores_every_set_counts_only_the_main_sets_and_advances_the_program(client, db_path):
    p = next_payload(client)
    main = [s["slot"] for l in p["lifts"] for s in l["sets"] if s["main"]]
    body = build_body(p, minimum=True, overrides={"squat:work:3": (205.0, 10), "bench:work:3": (152.5, 10)})
    out = post(client, "/sessions", body).json()
    assert out["session"]["sets_logged"] == len(body["sets"]) > len(main) == 6
    assert out["session"]["sets_counted"] == 6 and out["session"]["minimum"] is True
    assert rows(db_path, "SELECT COUNT(*) FROM set_logs")[0][0] == len(body["sets"])
    assert rows(db_path, "SELECT COUNT(*) FROM set_logs WHERE kind = 'accessory'")[0][0] == 13       # accessories kept too
    assert {x["lift"]: x["proposed_tm"] for x in out["new_proposals"]} == {"squat": 245.0, "bench": 182.5}
    assert get(client, "/program").json()["completed_sessions"] == 1


def test_extra_sets_never_change_what_a_minimum_session_derives(tmp_path):
    """Same main sets, very different extras: the proposals are identical. Extras only count in a normal session."""
    results = []
    for name, extras in (("none", False), ("silly", True)):
        with TestClient(create_app(db_path=tmp_path / f"{name}.db", clock=lambda: FIXED_NOW)) as c:
            p = next_payload(c)
            main = {s["slot"] for l in p["lifts"] for s in l["sets"] if s["main"]}
            body = build_body(p, minimum=True, only=main if not extras else None,
                              overrides={"squat:work:3": (205.0, 14), "bench:work:3": (152.5, 3)})
            if extras:
                for s in body["sets"]:
                    if s["slot"] not in main and s["slot"].startswith(("squat", "bench")):
                        s["reps"], s["weight"] = 200, 1500.0                  # absurd extras
            out = post(c, "/sessions", body).json()
            results.append([(x["lift"], x["proposed_tm"], x["reason"]) for x in out["new_proposals"]])
    assert results[0] == results[1] == [("squat", 260.0, "calibration"), ("bench", 162.5, "calibration")]


def test_a_minimum_session_with_no_main_sets_derives_nothing_but_still_counts_as_done(client):
    p = next_payload(client)
    body = build_body(p, minimum=True, only={"squat:warmup:3", "squat:supplemental:1", "bench:supplemental:1"},
                      overrides={"squat:supplemental:1": (155.0, 40), "squat:warmup:3": (150.0, 40)})
    out = post(client, "/sessions", body).json()
    assert out["session"]["sets_counted"] == 0 and out["new_proposals"] == []
    assert out["next"] == {"seq": 1, "session_key": "B"}
    assert get(client, "/program").json()["completed_sessions"] == 1


def test_a_minimum_session_with_only_non_top_main_sets_does_not_borrow_one_as_the_top_set(client):
    """work:1 and work:2 at huge reps must not stand in for the missing 85% set."""
    p = next_payload(client)
    body = build_body(p, minimum=True, only={"squat:work:1", "squat:work:2"},
                      overrides={"squat:work:1": (155.0, 30), "squat:work:2": (180.0, 30)})
    assert post(client, "/sessions", body).json()["new_proposals"] == []


def test_a_minimum_session_at_the_end_of_a_block_still_triggers_the_cycle_end_proposals(tmp_path):
    with TestClient(create_app(db_path=tmp_path / "m.db", clock=lambda: FIXED_NOW)) as c:
        for _ in range(5):
            log_next(c)
        p = next_payload(c)
        assert p["seq"] == 5
        out = post(c, "/sessions", build_body(p, minimum=True, only={"deadlift:work:3"})).json()
        reasons = sorted((x["lift"], x["reason"]) for x in out["new_proposals"])
        assert [r for r in reasons if r[1] == "cycle_end"] == sorted((l, "cycle_end") for l in START_TM)


def test_a_non_minimum_session_counts_everything_it_was_sent(client):
    p = next_payload(client)
    body = build_body(p, only={"squat:warmup:1", "squat:work:1", "squat:supplemental:1", "squat:supplemental:2"})
    assert post(client, "/sessions", body).json()["session"]["sets_counted"] == 4


# ==================================================================================== (7) unloadable weights e2e

def custom_program(tmp_path, name, inventory_toml, avoid="[]"):
    text = default_program_path().read_text()
    new, n = re.subn(r"inventory = \[.*?\n\]", inventory_toml, text, flags=re.S)
    assert n == 1
    new, n = re.subn(r"avoid_by_default = \[[^\]]*\]", f"avoid_by_default = {avoid}", new)
    assert n == 1
    path = tmp_path / f"{name}.toml"
    path.write_text(new)
    return path


def loadable_weights(pairs):
    """All total weights loadable from {plate: pairs per side}, from my own enumeration."""
    sums = {F(0)}
    for plate, n in pairs.items():
        sums = {s + k * F(str(plate)) for s in sums for k in range(n + 1)}
    return sorted(BAR + 2 * s for s in sums)


def nearest_weight(x, loadable):
    return min(loadable, key=lambda w: (abs(w - F(str(x))), w))             # ties go to the lower weight


CUSTOM_INVENTORIES = {
    "plain": ("inventory = [\n  { plate = 45.0, count = 6 },\n  { plate = 25.0, count = 4 },\n]", {45: 3, 25: 2}, "[]"),
    "odd": ("inventory = [\n  { plate = 45.0, count = 5 },\n  { plate = 35.0, count = 2 },\n  { plate = 10.0, count = 3 },\n"
            "  { plate = 5.0, count = 2 },\n]", {45: 2, 35: 1, 10: 1, 5: 1}, "[35.0]"),
}


@pytest.mark.parametrize("name", sorted(CUSTOM_INVENTORIES))
def test_unloadable_payload_end_to_end(tmp_path, name):
    text, pairs, avoid = CUSTOM_INVENTORIES[name]
    path = custom_program(tmp_path, name, text, avoid)
    loadable = loadable_weights(pairs)
    with TestClient(create_app(program_path=path, db_path=tmp_path / "c.db", clock=lambda: FIXED_NOW)) as c:
        unloadable_seen = 0
        for seq in (0, 1):
            p = next_payload(c)
            assert p["seq"] == seq
            for lift in p["lifts"]:
                spec = spec_sets(seq, lift["lift"], START_TM[lift["lift"]])
                assert len(spec) == len(lift["sets"])
                for s, want in zip(lift["sets"], spec):
                    nominal, weight = F(str(s["nominal_weight"])), F(str(s["weight"]))
                    assert nominal == want["weight"], (lift["lift"], s["slot"])        # nominal = spec rounding, always
                    flags = s["plates"]["flags"]
                    per_side = sum(F(str(x["plate"])) * x["count"] for x in s["plates"]["per_side"])
                    assert weight == BAR + 2 * per_side and weight in loadable          # the stack builds the weight
                    assert all(x["count"] <= pairs[int(x["plate"])] for x in s["plates"]["per_side"])
                    base = nominal if nominal in loadable else nearest_weight(nominal, loadable)
                    assert ("unloadable" in flags) == (nominal not in loadable), (s["slot"], flags)
                    if s["kind"] != "warmup":
                        assert weight == base                                         # fixed sets are never adjusted
                        assert "adjusted" not in flags
                    else:
                        assert ("adjusted" in flags) == (weight != base)
                        assert abs(weight - F(str(s["exact_weight"]))) <= 5 or weight == base
                    unloadable_seen += "unloadable" in flags
            log_next(c)
        assert unloadable_seen > 8


def test_unloadable_top_set_weight_and_flags_and_derivation_on_the_plain_inventory(tmp_path):
    """Plain 45/25 inventory, squat TM 240: the 85% set is 205, per side 80 = not buildable (25,45,50,70,75..), so the screen
    shows the nearest buildable weight and flags it; a missing weight derives from THAT weight."""
    text, pairs, avoid = CUSTOM_INVENTORIES["plain"]
    path = custom_program(tmp_path, "plain", text, avoid)
    loadable = loadable_weights(pairs)
    with TestClient(create_app(program_path=path, db_path=tmp_path / "p.db", clock=lambda: FIXED_NOW)) as c:
        p = next_payload(c)
        top = next(s for s in lift_sets(p, "squat") if s["slot"] == "squat:work:3")
        shown = nearest_weight(205, loadable)
        assert (top["nominal_weight"], F(str(top["weight"]))) == (205.0, shown) and shown != 205
        assert top["plates"]["flags"] == ["unloadable"] and top["calibration"] is True
        body = build_body(p, only={"squat:work:3"}, overrides={"squat:work:3": (top["weight"], 10)})
        body["sets"][0]["weight"] = None
        got = {x["lift"]: x for x in post(c, "/sessions", body).json()["new_proposals"]}.get("squat")
        want = cal_oracle(240, "squat", shown, 10)
        assert (got["proposed_tm"] if got else None) == want and (got is None or got["detail"]["weight"] == float(shown))


def test_tm_test_judges_against_the_prescribed_weight_carried_on_the_result():
    """When the weight shown (loaded) is heavier than the program's nominal 100% weight, a set at the shown weight passes
    and the lighter nominal weight fails: the rule is against what the screen showed."""
    prog = load_program()
    from app.program.progression import propose_tm_test
    pos = position_for(prog, 20)
    tms = {k: float(v) for k, v in START_TM.items()}
    heavy = TopSetResult("squat", 245.0, 3, "squat:work:4", prescribed_weight=245.0)
    light = TopSetResult("squat", 240.0, 3, "squat:work:4", prescribed_weight=245.0)
    assert propose_tm_test(prog, pos, tms, {"squat": heavy}) == []
    assert [p.proposed_tm for p in propose_tm_test(prog, pos, tms, {"squat": light})] == [215.0]


# ================================================================================================== (8) labels

def want_label(seq, lift_name, s):
    """From the spec: AMRAP @ 2 RIR on the calibration rep-out (85% set of sessions 0 and 1) and on Anchor '+' sets;
    '3-5 reps' on the TM-test 100% set (and the deload 80% x3-5); nothing else."""
    _, kind, _ = where(seq)
    if s["kind"] not in ("work", "amrap"):
        return None
    if seq < 2 and s["pct"] == 85:
        return {"kind": "amrap", "text": AMRAP_TEXT, "long_text": AMRAP_LONG}
    if kind == "anchor" and s["amrap"]:
        return {"kind": "amrap", "text": AMRAP_TEXT, "long_text": AMRAP_LONG}
    if (kind == "tm_test" and s["pct"] == 100) or (kind == "deload" and s["pct"] == 80):
        return {"kind": "range", "text": "3-5 reps", "long_text": "Aim for 3 to 5 reps"}
    return None


def test_labels_flags_and_nominal_weights_for_every_set_of_the_walk(walk):
    payloads = walk[0]
    seen = {"amrap": 0, "range": 0}
    for seq, p in payloads.items():
        for lift in p["lifts"]:
            spec = spec_sets(seq, lift["lift"], lift["tm"])
            assert [s["kind"] for s in lift["sets"]] == [x["kind"] for x in spec], (seq, lift["lift"])
            for s, want in zip(lift["sets"], spec):
                assert F(str(s["nominal_weight"])) == want["weight"], (seq, s["slot"])
                assert s["pct"] == want["pct"]
                label = want_label(seq, lift["lift"], {"kind": s["kind"], "pct": s["pct"], "amrap": s["kind"] == "amrap"})
                assert s["label"] == label, (seq, s["slot"], s["label"])
                assert s["amrap"] == (s["kind"] == "amrap") and s["main"] == (s["kind"] in ("work", "amrap"))
                assert s["calibration"] == (seq < 2 and s["slot"] == f"{lift['lift']}:work:3")
                if label:
                    seen[label["kind"]] += 1
    # 2 calibration sessions x 2 lifts, 6 anchor sessions x 2 lifts; 2 TM-test x 2 lifts + 2 deload x 2 lifts
    assert seen == {"amrap": 4 + 12, "range": 4 + 4}


def test_the_first_session_of_the_second_macro_cycle_is_no_longer_a_calibration(walk):
    p = walk[0][22]
    assert (p["block"]["key"], p["block"]["macro_cycle"], p["session_key"]) == ("leader_1", 1, "A")
    for lift in p["lifts"]:
        assert all(s["label"] is None and not s["calibration"] for s in lift["sets"])


# ============================================================================================ plate oracle

class Bruteforce:
    """Own exhaustive plate oracle. Inventory: {plate lb: total plates}; loading uses pairs. Stacks are heaviest-first
    tuples; costs are counted by physically simulating the bar (pop plates from the outside until what is left is a prefix of
    the target, then push the rest), never by a common-prefix formula."""

    def __init__(self, bar, totals, avoid=()):
        self.bar = F(str(bar))
        self.plates = sorted(((F(str(p)), n // 2) for p, n in totals.items() if n // 2), reverse=True)
        self.avoid = {F(str(a)) for a in avoid}
        self.by_sum: dict[F, list[tuple]] = {}
        for counts in itertools.product(*(range(n + 1) for _, n in self.plates)):
            stack = tuple(p for (p, _), k in zip(self.plates, counts) for _ in range(k))
            vec = tuple(-k for k in counts)                                  # ascending sort = biggest-first order
            self.by_sum.setdefault(sum(stack, F(0)), []).append((vec, stack))
        for lst in self.by_sum.values():
            lst.sort()
        self.loadable = sorted(self.bar + 2 * s for s in self.by_sum)

    def stacks(self, weight):
        side = (weight - self.bar) / 2
        return self.by_sum.get(side, []) if side >= 0 else []

    def nearest(self, x):
        return min(self.loadable, key=lambda w: (abs(w - x), w))

    @staticmethod
    def moves(old, new):
        cur, n = list(old), 0
        while cur != list(new[:len(cur)]):
            cur.pop()
            n += 1
        return n + len(new) - len(cur)

    def layers(self, sets, step, max_adjust):
        step, max_adjust = F(str(step)), F(str(max_adjust))
        out, bases = [], []
        for weight, exact in sets:
            weight = F(str(weight))
            base = weight if self.stacks(weight) else self.nearest(weight)
            weights = [base]
            if exact is not None:
                exact = F(str(exact))
                k = int((exact - max_adjust) // step) - 1
                while k * step <= exact + max_adjust + step:
                    w = k * step
                    if abs(w - exact) <= max_adjust and w >= self.bar and w != base and self.stacks(w):
                        weights.append(w)
                    k += 1
            out.append([(w, vec, stack) for w in weights for vec, stack in self.stacks(w)])
            bases.append(base)
        return out, bases

    def solve(self, sets, step, max_adjust=5):
        """Returns (min cost, best path) with cost = (moves, sets using an avoided plate, deviation, plates), and the best
        path = the biggest-first-greatest of the optimal ones, as [(weight, stack)]."""
        layers, bases = self.layers(sets, step, max_adjust)
        reqs = [F(str(w)) for w, _ in sets]
        best = []
        for i, nodes in enumerate(layers):
            row = {}
            for node in nodes:
                w, vec, stack = node
                own = (int(any(p in self.avoid for p in stack)), abs(w - reqs[i]), len(stack))
                if i == 0:
                    row[node] = ((len(stack), *own), (vec,))
                    continue
                pick = None
                for prev, (pcost, ppath) in best[i - 1].items():
                    if not (w > prev[0] or (w == bases[i] and prev[0] == bases[i - 1])):
                        continue
                    cost = (pcost[0] + self.moves(prev[2], stack), pcost[1] + own[0], pcost[2] + own[1], pcost[3] + own[2])
                    cand = (cost, ppath + (vec,))
                    if pick is None or cand < pick:
                        pick = cand
                if pick is not None:
                    row[node] = pick
            best.append(row)
        # terminal: the lift ends with the bar stripped, so the last stack's plates all come off (moves += len(stack))
        def final(n):
            (c0, *rest), path_ = best[-1][n]
            return ((c0 + len(n[2]), *rest), path_)
        end = min(best[-1], key=final)
        cost = final(end)[0]
        # backtrack: recompute the path by walking nodes whose accumulated (cost, path) matches
        path = [end]
        for i in range(len(layers) - 1, 0, -1):
            target = best[i][path[-1]]
            for prev, (pcost, ppath) in best[i - 1].items():
                w, vec, stack = path[-1]
                if not (w > prev[0] or (w == bases[i] and prev[0] == bases[i - 1])):
                    continue
                own = (int(any(p in self.avoid for p in stack)), abs(w - reqs[i]), len(stack))
                c = (pcost[0] + self.moves(prev[2], stack), pcost[1] + own[0], pcost[2] + own[1], pcost[3] + own[2])
                if (c, ppath + (vec,)) == target:
                    path.append(prev)
                    break
            else:
                raise AssertionError("backtrack failed")
        path.reverse()
        return cost, [(w, stack) for w, _, stack in path]


REAL_TOTALS = {45: 6, 35: 2, 25: 4, 15: 2, 10: 4, 5: 4, 2.5: 4, 1.25: 2}   # Edward's inventory incl. 2 x 15 lb (2026-11-26)
REAL = Bruteforce(45, REAL_TOTALS, avoid=[35])


def planner_for(bar, totals, avoid):
    return PlateInventory(float(bar), tuple((float(p), n) for p, n in totals.items()), frozenset(float(a) for a in avoid))


def recount(plan, bf, sets, step, max_adjust):
    """Verify a plan from first principles and return its (moves, avoided, deviation, plates)."""
    layers, bases = bf.layers(sets, step, max_adjust)
    prev_stack, prev_w, prev_base = (), None, None
    moves = avoided = plates = 0
    dev = F(0)
    for i, (load, (w_req, exact)) in enumerate(zip(plan.loads, sets)):
        stack = tuple(F(str(p)) for p, c in load.per_side for _ in range(c))
        assert list(stack) == sorted(stack, reverse=True)
        w = F(str(load.weight))
        assert w == bf.bar + 2 * sum(stack, F(0)), "the stack must build the weight"
        for p, n in bf.plates:
            assert stack.count(p) <= n, "never more plates than the inventory has pairs"
        assert any(w == cw and stack == st for cw, _, st in layers[i]), f"set {i}: not one of the allowed (weight, stack) options"
        if i:
            assert w > prev_w or (w == bases[i] and prev_w == prev_base), f"set {i}: weight not admissible after {prev_w}"
        assert load.changes == bf.moves(prev_stack, stack)
        moves += load.changes
        avoided += int(any(p in bf.avoid for p in stack))
        dev += abs(w - F(str(w_req)))
        plates += len(stack)
        prev_stack, prev_w, prev_base = stack, w, bases[i]
    assert plan.total_changes == moves
    assert plan.strip_moves == len(prev_stack) and plan.total_moves == moves + len(prev_stack)
    return (moves + len(prev_stack), avoided, dev, plates)             # whole-lift moves: loads + strip


def real_session_sets(seq, lift, tm):
    return [(float(s["weight"]), float(s["exact"]) if s["kind"] == "warmup" else None) for s in spec_sets(seq, lift, tm)]


def test_the_oracle_itself_on_the_spec_examples():
    assert Bruteforce.moves((F(25), F(10)), (F(25), F(25))) == 2
    assert Bruteforce.moves((F(25), F(10)), (F(45), F(5))) == 4
    assert Bruteforce.moves((F(45), F(10)), (F(45), F(25), F(10))) == 3
    assert Bruteforce.moves((), (F(45), F(10))) == 2 and Bruteforce.moves((F(45), F(10)), ()) == 2
    assert transition_moves(((25.0, 1), (10.0, 1)), ((25.0, 2),)) == 2 and transition_moves(((25.0, 1), (10.0, 1)), ((45.0, 1), (5.0, 1))) == 4
    cost, path = REAL.solve([(95, None), (145, None)], 5)
    assert cost[0] == 4 and [s for _, s in path][0] == (F(25),)                    # 25, 25+25, strip 2; not 25 then 45+5
    assert REAL.loadable[0] == 45 and REAL.loadable[-1] == 587.5 and all(w % F(5, 2) == 0 for w in REAL.loadable)


def test_every_shipped_session_of_the_walk_is_optimal_and_the_payload_is_its_plan(walk):
    """For each session x lift of the walk (moved TMs, so many different weights): the payload's loads, rebuilt from first
    principles, cost exactly the brute-force optimum on ALL FOUR cost terms, and where the optimal weights are unambiguous the
    stacks are the biggest-first optimum too."""
    stack_checks = 0
    for seq, p in walk[0].items():
        for lift in p["lifts"]:
            sets_in = real_session_sets(seq, lift["lift"], lift["tm"])
            cost, path = REAL.solve(sets_in, STEP[lift["lift"]])
            plan = plan_plates([PlateSet(w, e) for w, e in sets_in], planner_for(45, REAL_TOTALS, [35]),
                               step=float(STEP[lift["lift"]]), max_adjust=5.0)
            assert recount(plan, REAL, sets_in, STEP[lift["lift"]], 5) == cost, (seq, lift["lift"])
            # and the HTTP payload is that plan, set by set
            for s, load in zip(lift["sets"], plan.loads):
                assert s["weight"] == load.weight and s["plates"]["changes"] == load.changes
                assert s["plates"]["flags"] == list(load.flags)
            assert lift["plate_changes"] == plan.total_moves == cost[0]
            if [F(str(l.weight)) for l in plan.loads] == [w for w, _ in path]:
                stacks = [tuple(F(str(pl)) for pl, c in l.per_side for _ in range(c)) for l in plan.loads]
                assert stacks == [st for _, st in path], (seq, lift["lift"], "biggest-first tie-break")
                stack_checks += 1
    assert stack_checks >= 30                                                   # most of the 46 plans are tie-unambiguous


@pytest.mark.parametrize("seed", range(4))
def test_planner_at_random_tms_for_every_session(seed):
    rnd = random.Random(7000 + seed)
    for seq in range(22):
        for lift in SESSION_LIFTS["AB"[seq % 2]]:
            step = STEP[lift]
            tm = max(BAR, half_up(F(rnd.choice([60, 95, 140, 205, 260, 330, 410, 520])) * F(rnd.uniform(0.8, 1.2)).limit_denominator(100), step))
            sets_in = real_session_sets(seq, lift, tm)
            cost, _ = REAL.solve(sets_in, step)
            plan = plan_plates([PlateSet(w, e) for w, e in sets_in], planner_for(45, REAL_TOTALS, [35]), step=float(step), max_adjust=5.0)
            assert recount(plan, REAL, sets_in, step, 5) == cost, (seq, lift, tm)


def random_inventory(rnd):
    kinds = rnd.sample([45, 35, 25, 15, 10, 5, 2.5, 1.25], rnd.randint(2, 5))
    totals = {p: rnd.randint(0, 7) for p in kinds}
    if not any(n >= 2 for n in totals.values()):
        totals[kinds[0]] = 4
    avoid = [p for p in kinds if rnd.random() < 0.3]
    return rnd.choice([45, 45, 35, 20]), totals, avoid


@pytest.mark.parametrize("seed", range(40))
def test_planner_against_the_oracle_on_random_inventories_and_sequences(seed):
    """Random bar, plates (odd counts, avoided plates, gaps), random sequences with fixed and adjustable sets, some of
    them unloadable or below the bar: the planner's plan is admissible and its cost is the oracle's minimum."""
    rnd = random.Random(seed)
    bar, totals, avoid = random_inventory(rnd)
    bf = Bruteforce(bar, totals, avoid)
    step = rnd.choice([2.5, 5.0])
    max_adj = rnd.choice([0.0, 2.5, 5.0, 7.5])
    top = float(bf.loadable[-1])
    sets_in = []
    for _ in range(rnd.randint(1, 7)):
        w = round(rnd.uniform(bar - 10, top + 15) / step) * step
        w = max(w, 5.0)
        exact = round(w + rnd.uniform(-2, 2), 2) if rnd.random() < 0.45 else None
        sets_in.append((float(w), exact))
        if rnd.random() < 0.3:
            sets_in.append((float(w), None))                                     # repeated weights are fine
    cost, path = bf.solve(sets_in, step, max_adj)
    inv = planner_for(bar, totals, avoid)
    plan = plan_plates([PlateSet(w, e) for w, e in sets_in], inv, step=step, max_adjust=max_adj)
    assert recount(plan, bf, sets_in, step, max_adj) == cost, (seed, sets_in)
    assert plan.total_moves == cost[0]
    # a fixed set whose weight is not buildable is flagged, and shows the nearest buildable weight (ties lower)
    for load, (w, e) in zip(plan.loads, sets_in):
        if e is None:
            nominal = F(str(w))
            exp = nominal if bf.stacks(nominal) else bf.nearest(nominal)
            assert F(str(load.weight)) == exp and (("unloadable" in load.flags) == (exp != nominal))


def test_the_planner_never_costs_more_than_loading_every_set_from_scratch_or_biggest_first():
    """Sanity bound on the oracle's own claim: optimum <= biggest-first-stack cost for every shipped plan at the starting TMs."""
    for seq in range(22):
        for lift in SESSION_LIFTS["AB"[seq % 2]]:
            sets_in = real_session_sets(seq, lift, START_TM[lift])
            cost, _ = REAL.solve(sets_in, STEP[lift])
            prev, total = (), 0
            for w, _e in sets_in:
                stack = REAL.stacks(F(str(w)))[0][1]                                 # canonical biggest-first stack
                total += Bruteforce.moves(prev, stack)
                prev = stack
            total += len(prev)                                                       # strip the last stack
            assert cost[0] <= total


# ======================================================================================== defects found in review

@pytest.mark.parametrize("tm", [0, 0.0, -5, -240.0])
def test_zero_and_negative_manual_tms_are_bad_tm_too(unaccepted, copies, tm):
    c = copies(unaccepted)
    pid = proposals_by_lift(c)["squat"]["id"]
    r = decide(c, pid, tm=tm)
    assert r.status_code == 422 and isinstance(r.json()["detail"], dict) and r.json()["detail"]["code"] == "bad_tm"


@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity"])
def test_non_finite_json_numbers_are_rejected_not_a_500(tmp_path, literal):
    """A JSON NaN/Infinity literal in an event payload is one rejected event (invalid_event), never a 500."""
    with TestClient(create_app(db_path=tmp_path / "n.db", clock=lambda: FIXED_NOW), raise_server_exceptions=False) as c:
        sid = new_uuid()
        evs = [{"id": new_uuid(), "type": "session_started", "at": "2026-11-26T18:00:00Z", "session_id": sid,
                "payload": {"seq": 0, "session_key": "A"}},
               {"id": new_uuid(), "type": "set_logged", "at": "2026-11-26T18:00:01Z", "session_id": sid,
                "payload": {"slot": "squat:work:3", "reps": 5, "weight": "@@"}}]
        raw = json.dumps({"events": evs}).replace('"@@"', literal)
        r = c.post("/api/v2/events", content=raw, headers={"content-type": "application/json"})
        assert r.status_code == 200
        assert [x["status"] for x in r.json()["results"]] == ["accepted", "rejected"]
        assert r.json()["results"][1]["code"] == "invalid_event"
