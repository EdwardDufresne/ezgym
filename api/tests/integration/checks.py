"""Payload checks for the integration tests, written against tests.integration.oracle (not the app's engines)."""
from . import oracle as o

ACCESSORIES = {"A": [("face_pull", 5, 12, 15), ("one_arm_row", 5, 10, 12), ("lateral_raise", 3, 15, 20)],
               "B": [("curl", 5, 10, 12), ("chin_up", 5, 5, 10), ("triceps_pushdown", 3, 15, 20)]}


def check_loading(sets: list[dict], nominal_must_load: bool = True) -> None:
    """Every set of ONE lift (in order) is loadable from the inventory, and the stacks/deltas chain consistently."""
    prev_stack: dict[float, int] = {}
    prev_weight = float(o.BAR)                       # the empty bar is on the floor before the first set
    for s in sets:
        plates = s["plates"]
        stack = {p["plate"]: p["count"] for p in plates["per_side"]}
        assert len(stack) == len(plates["per_side"]), "plate listed twice in one stack"
        assert [p["plate"] for p in plates["per_side"]] == sorted(stack, reverse=True)       # biggest first
        side = sum(o.dec(p) * c for p, c in stack.items())
        assert s["weight"] == float(o.BAR + 2 * side), s["slot"]
        assert s["weight"] in o.LOADABLE, s["slot"]
        for p, c in stack.items():
            assert 1 <= c <= o.PAIRS[o.dec(p)], (s["slot"], p, c)       # never more pairs than the inventory has
        if nominal_must_load:
            assert s["nominal_weight"] in o.LOADABLE, s["slot"]
        assert "unloadable" not in plates["flags"]
        assert ("adjusted" in plates["flags"]) == (s["weight"] != s["nominal_weight"]), s["slot"]
        assert (35.0 in stack) == ("avoided_plate" in plates["flags"]), s["slot"]
        # delta: signed per-side change versus the previous set
        delta = {d["plate"]: d["count"] for d in plates["delta"]}
        assert 0 not in delta.values()
        want = {p: stack.get(p, 0) - prev_stack.get(p, 0) for p in set(stack) | set(prev_stack)}
        assert delta == {p: c for p, c in want.items() if c}, s["slot"]
        flat = lambda st: [pl for pl, c in sorted(st.items(), reverse=True) for _ in range(c)]  # noqa: E731
        assert plates["changes"] == o.lifo_moves(flat(prev_stack), flat(stack)), s["slot"]
        removed = {d["plate"]: d["count"] for d in plates["removed"]}
        added = {d["plate"]: d["count"] for d in plates["added"]}
        assert plates["changes"] == sum(removed.values()) + sum(added.values()), s["slot"]
        old_flat, rem_flat = flat(prev_stack), flat(removed)
        assert old_flat[len(old_flat) - len(rem_flat):] == rem_flat, s["slot"]
        assert old_flat[:len(old_flat) - len(rem_flat)] + flat(added) == flat(stack), s["slot"]
        assert s["weight"] - prev_weight == float(2 * sum(o.dec(p) * c for p, c in delta.items())), s["slot"]
        prev_stack, prev_weight = stack, s["weight"]
    assert sum(s["plates"]["changes"] for s in sets) >= 0


def check_payload(p: dict, seq: int, tms: dict[str, float]) -> None:
    """The whole GET /sessions/next payload against the oracle for `seq` and the TMs `tms` the test expects in force."""
    pos = o.position(seq)
    assert p["seq"] == seq and p["session_key"] == pos["session"]
    b = p["block"]
    assert (b["key"], b["scheme"], b["kind"], b["wave"], b["wave_number"], b["waves_in_block"], b["macro_cycle"]) == (
        pos["block"], pos["scheme"], pos["scheme"], pos["wave"], pos["wave"] + 1, pos["waves"], pos["macro"])
    lifts = o.SESSIONS[pos["session"]]
    assert [l["lift"] for l in p["lifts"]] == list(lifts)
    assert p["tms"] == {lift: tms[lift] for lift in lifts}
    assert p["plates"]["bar"] == 45.0
    assert {(e["plate"], e["count"]) for e in p["plates"]["inventory"]} == {(float(k), v) for k, v in o.PLATE_COUNTS.items()}
    for lift in p["lifts"]:
        name = lift["lift"]
        want = o.expected_sets(name, tms[name], pos)
        got = lift["sets"]
        assert [s["slot"] for s in got] == [w["slot"] for w in want]
        for w, g in zip(want, got):
            for key in ("kind", "pct", "reps", "reps_max", "amrap", "calibration", "main"):
                assert g[key] == w[key], (g["slot"], key)
            assert g["nominal_weight"] == w["weight"], g["slot"]
            assert g["exact_weight"] == w["exact"], g["slot"]
            if w["kind"] == "warmup":                # warm-ups may move up to 5 lb off the exact value to save changes
                assert g["weight"] == w["weight"] or abs(g["weight"] - w["exact"]) <= o.MAX_ADJUST, g["slot"]
            else:
                assert g["weight"] == w["weight"], g["slot"]
            assert g["label"] == o.label_for(w), (g["slot"], "label")
        check_loading(got)
        assert lift["plate_changes"] == o.min_plate_moves(want, name), (name, seq)      # the independent optimum
        last = got[-1]["plates"]["per_side"]
        assert lift["plate_strip_moves"] == sum(d["count"] for d in last), (name, seq)      # the final strip
        assert lift["plate_changes"] == sum(s["plates"]["changes"] for s in got) + lift["plate_strip_moves"]
        added = sum(d["count"] for s in got for d in s["plates"]["added"])
        assert lift["plate_changes"] == 2 * added, (name, seq)                              # == 2 x plates added
        assert lift["tm"] == tms[name]
        # supplemental sets sit at the first work-set weight
        sup = [s["weight"] for s in got if s["kind"] == "supplemental"]
        first_work = [s["weight"] for s in got if s["main"]][0]
        assert sup == [first_work] * len(sup)
    acc = ACCESSORIES[pos["session"]]
    assert [(a["key"], a["sets"], a["reps"], a["reps_max"]) for a in p["accessories"]] == acc
    for a in p["accessories"]:
        assert a["slots"] == [f"{a['key']}:{i}" for i in range(1, a["sets"] + 1)]
