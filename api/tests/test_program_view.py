"""Program tab reads: GET /program/sessions/{seq}, /program/blocks/{key}, /program/lifts/{lift}."""
from tests.api_helpers import PREFIX, build_body, next_payload, post_session, new_uuid


def _get(c, p):
    return c.get(PREFIX + p)


def test_future_session_uses_current_tms_and_plates(client):
    r = _get(client, "/program/sessions/3")
    assert r.status_code == 200
    s = r.json()
    assert s["state"] == "upcoming" and s["tm_basis"] == "current" and s["tm_label"] == "Current TMs, before any bump"
    assert s["session_key"] == "B" and s["block_key"] == "leader_1" and s["wave_number"] == 2
    dl = next(l for l in s["lifts"] if l["lift"] == "deadlift")
    assert dl["tm"] == 315.0 and [w["weight"] for w in dl["work"]] == [220.0, 250.0, 285.0]   # 70/80/90 % of 315
    assert dl["fsl"]["sets"] == 5 and dl["fsl"]["weight"] == 220.0
    assert all(w["plates"] for w in dl["work"])


def test_session_matches_next_payload(client):
    nxt = next_payload(client)
    s = _get(client, f"/program/sessions/{nxt['seq']}").json()
    assert s["state"] == "next"
    for lift in s["lifts"]:
        want = [x["weight"] for x in next(l for l in nxt["lifts"] if l["lift"] == lift["lift"])["sets"] if x["main"]]
        assert [w["weight"] for w in lift["work"]] == want


def test_bad_seq_and_block(client):
    assert _get(client, "/program/sessions/-1").status_code == 422
    assert _get(client, "/program/sessions/999999").status_code == 422
    assert _get(client, "/program/blocks/nope").status_code == 404
    assert _get(client, "/program/lifts/curl").status_code == 422


def test_block_lists_sessions_in_order(client):
    b = _get(client, "/program/blocks/anchor").json()
    assert [(s["seq"], s["session_key"]) for s in b["sessions"]] == [(14, "A"), (15, "B"), (16, "A"), (17, "B"), (18, "A"), (19, "B")]
    assert b["block"]["first_seq"] == 14 and b["block"]["label"] == "5/3/1" and b["current_tm_label"]
    assert all(s["state"] == "upcoming" for s in b["sessions"])
    amrap = b["sessions"][0]["lifts"][0]["work"][-1]
    assert amrap["amrap"] is True


def test_done_session_shows_result_and_tms_used(client):
    nxt = next_payload(client)
    r = post_session(client, build_body(nxt, uuid=new_uuid()))
    assert r.status_code == 201
    b = _get(client, "/program/blocks/leader_1").json()
    s0, s1 = b["sessions"][0], b["sessions"][1]
    assert s0["state"] == "done" and s0["tm_basis"] == "used" and s0["tm_label"] == "TM used"
    res = s0["lifts"][0]["result"]
    assert res["best"]["reps"] == 5 and res["best"]["e1rm"] > 0 and res["fsl_done"] == 5
    assert s1["state"] == "next"


def test_lift_history_and_points(client):
    nxt = next_payload(client)
    post_session(client, build_body(nxt, uuid=new_uuid()))
    d = _get(client, "/program/lifts/squat").json()
    assert d["history"][0]["why"] == "Starting max" and d["history"][0]["tm"] == 240.0
    assert len(d["points"]) == 1 and d["points"][0]["tm"] == 240.0 and d["points"][0]["e1rm"] == round(205 * (1 + 5 / 30), 1)


def test_tm_history_why_uses_the_notation_rules():
    """× not x, · as the separator, no colon prose; the date and the delta sit on the meta line, not in the title."""
    import json as _json
    from types import SimpleNamespace
    from app.services.program_view import _why
    prog = SimpleNamespace(blocks=[SimpleNamespace(key="leader_1", name="Leader 1")])
    row = lambda tm: {"source": "accepted", "tm": tm}
    cal = {"reason": "calibration", "proposed_tm": 230.0, "detail_json": _json.dumps({"weight": 205.0, "reps": 8})}
    assert _why(prog, row(230.0), cal) == "Week-1 check · 205 × 8"
    assert _why(prog, row(225.0), cal) == "Week-1 check · 205 × 8 · suggested 230"
    ce = {"reason": "cycle_end", "proposed_tm": 250.0, "detail_json": _json.dumps({"block_key": "leader_1", "increment": 10.0})}
    assert _why(prog, row(250.0), ce) == "Leader 1 done"
    tf = {"reason": "tm_test_fail", "proposed_tm": 200.0, "detail_json": _json.dumps({"weight": 205.0, "reps": 3})}
    assert _why(prog, row(200.0), tf) == "TM test missed · 205 × 3"
