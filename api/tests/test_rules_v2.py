"""Spec v2 rule changes through the API (docs/spec-v2.md Calibration, TM test, Logging; plan 4.5, 5.3, 6.4).

RIR-adjusted calibration boundaries, the TM-test weight rule, the null-weight fallback, manual-TM guards, the retryable
409 for a not-yet-due session, minimum sessions, unloadable work weights end to end, and the AMRAP/range labels.
"""
import re

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.program.config import default_program_path, load_program
from app.program.position import position_for
from app.program.prescription import prescribe_session
from tests.api_helpers import (
    build_body, decide, get, lift_sets, log_next, new_uuid, next_payload, post, top_slot,
)

SQUAT_TOP = "squat:work:3"
BENCH_TOP = "bench:work:3"


def advance(client, n):
    """Log n sessions exactly as prescribed (proposals are left pending)."""
    for _ in range(n):
        log_next(client)


def proposals_by_lift(out):
    return {p["lift"]: p for p in out["new_proposals"]}


def squat_calibration(client, reps, weight=205.0):
    body = build_body(next_payload(client), overrides={SQUAT_TOP: (weight, reps)})
    return proposals_by_lift(post(client, "/sessions", body).json()).get("squat")


# ------------------------------------------------------------------------------ (1) RIR-adjusted calibration

@pytest.mark.parametrize("reps, expected", [(5, 215.0), (9, None), (10, 245.0), (14, 260.0)])
def test_squat_calibration_boundaries_tm_240(client, reps, expected):
    """85% set = 205. 9 reps holds the TM (238.1 -> 240); 14 would be 267, capped at +10% = 264 -> 260."""
    p = squat_calibration(client, reps)
    assert (p["proposed_tm"] if p else None) == expected
    if p:
        assert p["detail"]["rir"] == 2 and p["reason"] == "calibration"


@pytest.mark.parametrize("reps, expected", [(9, 177.5), (10, 182.5)])
def test_bench_calibration_boundaries_tm_180(client, reps, expected):
    body = build_body(next_payload(client), overrides={BENCH_TOP: (152.5, reps)})
    p = proposals_by_lift(post(client, "/sessions", body).json())["bench"]
    assert p["proposed_tm"] == expected


def test_calibration_boundary_proposals_replay_unchanged(client):
    body = build_body(next_payload(client), overrides={SQUAT_TOP: (205.0, 10)})
    first = post(client, "/sessions", body).json()
    again = post(client, "/sessions", body)
    assert again.status_code == 200 and again.json() == {**first, "duplicate": True}


# --------------------------------------------------------------------------------- (2) TM-test weight rule

def at_tm_test(client):
    advance(client, 20)
    p = next_payload(client)
    assert p["seq"] == 20 and p["block"]["kind"] == "tm_test"
    return p


def log_tm_test(client, p, weight, reps, lift="squat"):
    top = top_slot(p, lift)
    body = build_body(p, only={top}, overrides={top: (weight, reps)})
    out = post(client, "/sessions", body)
    assert out.status_code == 201, out.text
    return out.json()


def test_tm_test_lighter_top_set_fails_even_with_enough_reps(client):
    p = at_tm_test(client)
    prescribed = lift_sets(p, "squat")[-1]["weight"]
    assert prescribed == 240.0
    out = log_tm_test(client, p, prescribed - 5, 5)
    sq = proposals_by_lift(out)["squat"]
    assert (sq["reason"], sq["current_tm"], sq["proposed_tm"]) == ("tm_test_fail", 240.0, 215.0)
    assert sq["detail"]["lighter_than_prescribed"] is True and sq["detail"]["prescribed_weight"] == 240.0


@pytest.mark.parametrize("weight, reps, fails", [
    (240.0, 3, False), (240.0, 5, False), (245.0, 3, False), (240.0, 2, True), (235.0, 3, True), (2.5, 8, True)])
def test_tm_test_pass_needs_prescribed_weight_and_three_reps(client, weight, reps, fails):
    p = at_tm_test(client)
    props = proposals_by_lift(log_tm_test(client, p, weight, reps))
    assert ("squat" in props) is fails
    if fails:
        assert props["squat"]["reason"] == "tm_test_fail"


def test_tm_test_bench_uses_its_own_prescribed_weight(client):
    p = at_tm_test(client)
    prescribed = lift_sets(p, "bench")[-1]["weight"]
    assert prescribed == 180.0
    assert "bench" not in proposals_by_lift(log_tm_test(client, p, 180.0, 3, "bench"))


def test_tm_test_null_weight_counts_as_the_prescribed_weight(client):
    p = at_tm_test(client)
    top = top_slot(p, "squat")
    body = build_body(p, only={top}, overrides={top: (240.0, 3)})
    body["sets"][0]["weight"] = None
    assert "squat" not in proposals_by_lift(post(client, "/sessions", body).json())


# ------------------------------------------------------------------- (3) a missing top-set weight falls back

@pytest.mark.parametrize("missing", [None, 0, 0.0])
def test_missing_top_set_weight_falls_back_to_prescribed(client, db, missing):
    p = next_payload(client)
    body = build_body(p, only={SQUAT_TOP}, overrides={SQUAT_TOP: (205.0, 10)})
    body["sets"][0]["weight"] = missing
    out = post(client, "/sessions", body).json()
    sq = proposals_by_lift(out)["squat"]
    assert (sq["proposed_tm"], sq["detail"]["weight"]) == (245.0, 205.0)
    assert db.execute("SELECT weight FROM set_logs WHERE slot = ?", (SQUAT_TOP,)).fetchone()[0] == missing


def test_missing_weight_equals_logging_the_prescribed_weight(client, tmp_path, clock_box):
    """Two fresh apps, same reps: a null weight and the explicit prescribed weight derive identical proposals."""
    def run(null_weight):
        with TestClient(create_app(db_path=tmp_path / f"{null_weight}.db", clock=lambda: clock_box[0])) as c:
            body = build_body(next_payload(c), only={SQUAT_TOP, BENCH_TOP},
                              overrides={SQUAT_TOP: (205.0, 12), BENCH_TOP: (152.5, 3)})
            if null_weight:
                for s in body["sets"]:
                    s["weight"] = None
            return [(x["lift"], x["proposed_tm"], x["reason"]) for x in post(c, "/sessions", body).json()["new_proposals"]]
    assert run(True) == run(False) == [("squat", 255.0, "calibration"), ("bench", 162.5, "calibration")]


# ------------------------------------------------------------------------------------- (4) manual TM guard

@pytest.fixture
def pending_ids(client):
    advance(client, 2)
    return {p["lift"]: p["id"] for p in get(client, "/tm-proposals").json()["proposals"]}


def history(client, lift):
    return get(client, "/tm-history", params={"lift": lift}).json()["history"]


@pytest.mark.parametrize("tm", [0.5, 5.0, 40.0, 42.5])
def test_manual_tm_below_the_bar_is_bad_tm(client, pending_ids, tm):
    for confirm in (None, True):                      # confirm never overrides the bar floor
        r = decide(client, pending_ids["bench"], tm=tm, confirm=confirm)
        assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_tm", r.text
    assert len(history(client, "bench")) == 1


def test_manual_tm_exactly_the_bar_needs_confirm_only_for_distance(client, pending_ids):
    r = decide(client, pending_ids["bench"], tm=45.0)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "tm_needs_confirm"
    r = decide(client, pending_ids["bench"], tm=45.0, confirm=True)
    assert r.status_code == 200 and r.json()["tm_applied"] == 45.0


@pytest.mark.parametrize("tm, needs_confirm", [
    (300.0, False),      # exactly +25% of 240
    (305.0, True), (400.0, True),
    (180.0, False),      # exactly -25%
    (175.0, True), (60.0, True)])
def test_manual_tm_more_than_25_percent_away_needs_confirm(client, pending_ids, tm, needs_confirm):
    r = decide(client, pending_ids["squat"], tm=tm)
    if needs_confirm:
        assert r.status_code == 422, r.text
        d = r.json()["detail"]
        assert d["code"] == "tm_needs_confirm" and d["current_tm"] == 240.0 and d["requested_tm"] == tm
        assert d["max_deviation_pct"] == 25
        assert len(history(client, "squat")) == 1 and get(client, "/tm-proposals").json()["proposals"][0]["status"] == "pending"
        r = decide(client, pending_ids["squat"], tm=tm, confirm=True)
    assert r.status_code == 200 and r.json()["tm_applied"] == tm
    assert history(client, "squat")[-1]["source"] == "manual"


def test_confirm_false_is_the_default_and_is_not_a_confirmation(client, pending_ids):
    assert decide(client, pending_ids["squat"], tm=400.0, confirm=False).status_code == 422


def test_rejected_override_does_not_burn_the_uuid(client, pending_ids):
    u = new_uuid()
    assert decide(client, pending_ids["squat"], tm=400.0, uuid=u).status_code == 422
    r = decide(client, pending_ids["squat"], tm=400.0, uuid=u, confirm=True)
    assert r.status_code == 200 and r.json()["duplicate"] is False


def test_proposed_values_and_small_overrides_never_need_confirm(client, pending_ids):
    assert decide(client, pending_ids["squat"]).status_code == 200                    # the proposal itself
    r = decide(client, pending_ids["bench"], tm=167.5)                                # -7% manual
    assert r.status_code == 200 and history(client, "bench")[-1]["source"] == "manual"


def test_deviation_is_measured_from_the_tm_in_force_after_earlier_decisions(client, pending_ids):
    assert decide(client, pending_ids["squat"], tm=300.0).status_code == 200          # accepted, effective next session
    advance(client, 4)                          # seq 2-5: the 300 applies from seq 2; seq 5 ends Leader 1 (cycle_end)
    # the TM in force is 300 now: 400 is +33% (needs confirm), 370 is +23% (does not)
    pend = {p["lift"]: p for p in get(client, "/tm-proposals").json()["proposals"]}
    assert pend["squat"]["current_tm"] == 300.0
    assert decide(client, pend["squat"]["id"], tm=400.0).status_code == 422
    assert decide(client, pend["squat"]["id"], tm=370.0).status_code == 200


def test_hold_with_confirm_is_fine_and_changes_nothing(client, pending_ids):
    r = decide(client, pending_ids["squat"], "hold", confirm=True)
    assert r.status_code == 200 and r.json()["tm_applied"] is None


# ------------------------------------------------------------------------- (5) retryable 409 for early sessions

def test_omitted_seq_with_a_session_that_is_not_due_is_409_session_not_due(client, db):
    p = next_payload(client)
    early = dict(build_body(p), client_uuid=new_uuid(), session_key="B", seq=None, sets=[])
    r = post(client, "/sessions", early)
    assert r.status_code == 409
    d = r.json()["detail"]
    assert (d["code"], d["expected_seq"], d["expected_session_key"]) == ("session_not_due", 0, "A")
    assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0                    # nothing stored: the uuid is not burnt
    assert post(client, "/sessions", build_body(p)).status_code == 201
    r = post(client, "/sessions", early)                                                    # same body, same uuid
    assert r.status_code == 201 and r.json()["session"]["seq"] == 1


def test_omitted_seq_with_the_due_session_is_logged(client):
    body = dict(build_body(next_payload(client)), seq=None)
    assert post(client, "/sessions", body).status_code == 201


def test_explicit_seq_with_the_wrong_session_key_is_still_a_permanent_422(client):
    body = dict(build_body(next_payload(client)), session_key="B")           # seq 0 given, so the client is wrong
    r = post(client, "/sessions", body)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "session_mismatch"


def test_future_seq_stays_a_retryable_409_seq_gap(client):
    body = dict(build_body(next_payload(client)), seq=3, session_key="B")
    r = post(client, "/sessions", body)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "seq_gap" and r.json()["detail"]["expected_seq"] == 0


def test_queue_flushed_out_of_order_without_seq_converges(client):
    """An offline queue [A, B] omitting seq, delivered B first: B is refused (retryable), A lands, then B."""
    a = dict(build_body(next_payload(client)), seq=None)
    b = dict(a, client_uuid=new_uuid(), session_key="B", sets=[])
    assert post(client, "/sessions", b).status_code == 409
    assert post(client, "/sessions", a).status_code == 201
    assert post(client, "/sessions", b).status_code == 201
    assert get(client, "/program").json()["completed_sessions"] == 2


# ------------------------------------------------------------------------------------ (6) minimum sessions

def main_slots(p):
    return {s["slot"] for l in p["lifts"] for s in l["sets"] if s["main"]}


def test_minimum_session_stores_every_set_but_counts_only_main_sets(client, db):
    p = next_payload(client)
    body = build_body(p, minimum=True, overrides={SQUAT_TOP: (205.0, 10), BENCH_TOP: (152.5, 9)})
    out = post(client, "/sessions", body).json()
    assert out["session"]["minimum"] is True
    assert out["session"]["sets_logged"] == len(body["sets"]) == db.execute("SELECT COUNT(*) FROM set_logs").fetchone()[0]
    assert out["session"]["sets_counted"] == len(main_slots(p)) == 6
    assert {(x["lift"], x["proposed_tm"]) for x in out["new_proposals"]} == {("squat", 245.0), ("bench", 177.5)}
    kinds = {r[0] for r in db.execute("SELECT DISTINCT kind FROM set_logs")}
    assert {"warmup", "supplemental", "accessory", "work", "bar"} <= kinds           # extras kept in the log
    assert get(client, "/program").json()["completed_sessions"] == 1                 # still counts as a session


def test_minimum_session_proposals_equal_the_main_only_session(client, tmp_path, clock_box):
    def proposals(only_main):
        with TestClient(create_app(db_path=tmp_path / f"{only_main}.db", clock=lambda: clock_box[0])) as c:
            p = next_payload(c)
            body = build_body(p, minimum=True, only=main_slots(p) if only_main else None,
                              overrides={SQUAT_TOP: (205.0, 10), BENCH_TOP: (152.5, 9)})
            return [(x["lift"], x["proposed_tm"], x["reason"]) for x in post(c, "/sessions", body).json()["new_proposals"]]
    assert proposals(True) == proposals(False)


def test_full_session_counts_every_set(client):
    out = log_next(client)
    assert out["session"]["sets_counted"] == out["session"]["sets_logged"] == 36


def test_minimum_session_extra_sets_never_stand_in_for_a_missing_top_set(client):
    """The top set is missing; heavy extra sets (supplemental, warm-ups) must not derive anything."""
    p = next_payload(client)
    only = main_slots(p) - {SQUAT_TOP, BENCH_TOP} | {"squat:supplemental:1", "bench:supplemental:1", "squat:warmup:3"}
    body = build_body(p, minimum=True, only=only, overrides={"squat:supplemental:1": (205.0, 30)})
    out = post(client, "/sessions", body).json()
    assert out["new_proposals"] == [] and out["session"]["sets_counted"] == 4


def test_minimum_flag_with_accessory_only_log_counts_nothing(client):
    body = build_body(next_payload(client), minimum=True, only={"face_pull:1", "face_pull:2"})
    out = post(client, "/sessions", body).json()
    assert (out["session"]["sets_logged"], out["session"]["sets_counted"]) == (2, 0) and out["new_proposals"] == []


# ------------------------------------------------------------------ (7) an unloadable work weight, end to end

@pytest.fixture
def thin_inventory_client(tmp_path, clock_box):
    """A program whose plates (45s and 25s only) cannot load any of the squat work weights."""
    text = default_program_path().read_text()
    new, n = re.subn(r"inventory = \[.*?\n\]", "inventory = [\n  { plate = 45.0, count = 6 },\n  { plate = 25.0, count = 4 },\n]",
                     text, flags=re.S)
    assert n == 1
    prog = tmp_path / "thin.toml"
    prog.write_text(new)
    with TestClient(create_app(program_path=prog, db_path=tmp_path / "thin.db", clock=lambda: clock_box[0])) as c:
        yield c


def loadable_weights():
    return sorted({45.0 + 2 * (45 * a + 25 * b) for a in range(4) for b in range(3)})


def test_unloadable_work_weights_in_the_payload(thin_inventory_client):
    p = next_payload(thin_inventory_client)
    assert p["plates"]["inventory"] == [{"plate": 45.0, "count": 6}, {"plate": 25.0, "count": 4}]
    work = [s for s in lift_sets(p, "squat") if s["kind"] == "work"]
    assert [s["nominal_weight"] for s in work] == [155.0, 180.0, 205.0]
    for s in work:
        assert "unloadable" in s["plates"]["flags"], s["slot"]
        assert s["weight"] != s["nominal_weight"] and s["weight"] in loadable_weights()
        assert s["weight"] == min(loadable_weights(), key=lambda w: (abs(w - s["nominal_weight"]), w))   # nearest, ties lower
        side = sum(x["plate"] * x["count"] for x in s["plates"]["per_side"])
        assert s["weight"] == 45.0 + 2 * side
    # a weight that the plates can load is not flagged, and nominal == weight there
    bar = lift_sets(p, "squat")[0]
    assert bar["kind"] == "bar" and bar["weight"] == bar["nominal_weight"] == 45.0 and "unloadable" not in bar["plates"]["flags"]


def test_unloadable_session_can_be_logged_and_derives_from_the_loaded_weight(thin_inventory_client):
    c = thin_inventory_client
    p = next_payload(c)
    top = next(s for s in lift_sets(p, "squat") if s["slot"] == SQUAT_TOP)
    assert top["nominal_weight"] == 205.0 and top["weight"] != 205.0
    body = build_body(p, only={SQUAT_TOP}, overrides={SQUAT_TOP: (top["weight"], 10)})
    body["sets"][0]["weight"] = None                      # not typed: the weight shown on screen is what was lifted
    sq = proposals_by_lift(post(c, "/sessions", body).json())["squat"]
    assert sq["detail"]["weight"] == top["weight"]       # the loaded weight, not the nominal 205
    assert sq["detail"]["weight"] != 205.0


# ----------------------------------------------------------------------------------- (8) AMRAP / range labels

AMRAP_TEXT = "AMRAP @ 2 RIR"
AMRAP_LONG = "As many reps as possible, stop with 2 reps in reserve"


def labels(p, lift):
    return {s["slot"]: s["label"] for s in lift_sets(p, lift) if s["label"]}


def test_calibration_sets_carry_the_amrap_label_in_the_first_two_sessions(client):
    p = next_payload(client)
    for lift in ("squat", "bench"):
        assert labels(p, lift) == {f"{lift}:work:3": {"kind": "amrap", "text": AMRAP_TEXT, "long_text": AMRAP_LONG}}
    log_next(client)
    p = next_payload(client)
    for lift in ("deadlift", "press"):
        assert list(labels(p, lift)) == [f"{lift}:work:3"] and labels(p, lift)[f"{lift}:work:3"]["text"] == AMRAP_TEXT


def test_no_labels_on_ordinary_leader_sessions(client):
    advance(client, 2)
    p = next_payload(client)
    assert p["seq"] == 2 and all(s["label"] is None for l in p["lifts"] for s in l["sets"])


def test_anchor_plus_sets_carry_the_amrap_label(client):
    advance(client, 14)
    p = next_payload(client)
    assert p["block"]["kind"] == "anchor"
    for lift in ("squat", "bench"):
        assert labels(p, lift) == {f"{lift}:amrap:1": {"kind": "amrap", "text": AMRAP_TEXT, "long_text": AMRAP_LONG}}
        top = next(s for s in lift_sets(p, lift) if s["slot"] == f"{lift}:amrap:1")
        assert top["amrap"] is True and top["label"]["text"] == AMRAP_TEXT


def test_tm_test_hundred_percent_set_is_labelled_three_to_five_reps(client):
    p = at_tm_test(client)
    for lift in ("squat", "bench"):
        lab = labels(p, lift)
        assert list(lab) == [f"{lift}:work:4"] and lab[f"{lift}:work:4"]["text"] == "3-5 reps"
        assert lab[f"{lift}:work:4"]["kind"] == "range"
        top = lift_sets(p, lift)[-1]
        assert top["pct"] == 100 and (top["reps"], top["reps_max"]) == (3, 5)


def test_labels_are_in_the_prescription_not_just_the_payload(program):
    rx = prescribe_session(program, program.starting_tms, position_for(program, 0))
    sq = {s.slot: s for s in rx.lifts[0].sets}
    assert sq[SQUAT_TOP].label.text == AMRAP_TEXT and sq[SQUAT_TOP].label.long_text == AMRAP_LONG
    assert sq["squat:work:2"].label is None and sq["squat:warmup:1"].label is None
    anchor = prescribe_session(program, program.starting_tms, position_for(program, 14))
    assert {s.slot for s in anchor.lifts[0].sets if s.label} == {"squat:amrap:1"}


def test_label_text_follows_the_configured_rir(program):
    import dataclasses
    prog = dataclasses.replace(program, calibration=dataclasses.replace(program.calibration, rir=3))
    rx = prescribe_session(prog, prog.starting_tms, position_for(prog, 0))
    top = next(s for s in rx.lifts[0].sets if s.slot == SQUAT_TOP)
    assert top.label.text == "AMRAP @ 3 RIR" and top.label.long_text.endswith("stop with 3 reps in reserve")


# ------------------------------------------------------------------------------------------- config: rir

def test_config_rir_defaults_to_two_and_is_validated():
    import copy
    import tomllib
    from app.program.config import ConfigError
    from app.program.config_parse import parse_program
    with open(default_program_path(), "rb") as fh:
        raw = tomllib.load(fh)
    assert load_program().calibration.rir == 2
    no_rir = copy.deepcopy(raw)
    del no_rir["calibration"]["rir"]
    assert parse_program(no_rir).calibration.rir == 2
    for bad in (-1, 11, "2", 1.5):
        broken = copy.deepcopy(raw)
        broken["calibration"]["rir"] = bad
        with pytest.raises(ConfigError):
            parse_program(broken)


def test_configured_rir_changes_the_estimate(program):
    import dataclasses
    from app.program.progression import TopSetResult, propose_calibration
    prog = dataclasses.replace(program, calibration=dataclasses.replace(program.calibration, rir=0))
    pos = position_for(prog, 0)
    p = propose_calibration(prog, pos, "squat", 240.0, TopSetResult("squat", 205, 8))
    assert p.proposed_tm == 220.0 and p.detail["rir"] == 0              # the pre-RIR numbers
