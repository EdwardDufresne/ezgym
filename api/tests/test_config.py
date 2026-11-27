"""Program config loading and validation (docs/plan-sprint1.md sections 3 and 4.1)."""
import copy
import re
import tomllib
from pathlib import Path

import pytest

from app.program.config import ConfigError, ProgramConfig, default_program_path, load_program
from app.program.config_parse import parse_program

TOML = Path(__file__).resolve().parent.parent / "programs" / "newborn_531.toml"


def raw() -> dict:
    with open(TOML, "rb") as fh:
        return tomllib.load(fh)


@pytest.fixture(scope="module")
def program() -> ProgramConfig:
    return load_program()


def test_default_path_is_the_shipped_file(monkeypatch):
    monkeypatch.delenv("EZGYM_PROGRAM_FILE", raising=False)
    assert default_program_path() == TOML
    assert default_program_path().exists()


def test_env_override_for_path(monkeypatch, tmp_path):
    f = tmp_path / "p.toml"
    f.write_text(TOML.read_text())
    monkeypatch.setenv("EZGYM_PROGRAM_FILE", str(f))
    assert default_program_path() == f
    assert load_program().id == "newborn_531"


def test_loads_shipped_program(program):
    assert program.id == "newborn_531"
    assert program.units == "lb"
    assert program.session_order == ("A", "B")
    assert dict(program.starting_tms) == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    assert list(program.lifts) == ["squat", "bench", "deadlift", "press"]
    assert [l.step for l in program.lifts.values()] == [5.0, 2.5, 5.0, 2.5]
    assert [l.tm_increment for l in program.lifts.values()] == [10.0, 5.0, 10.0, 5.0]
    assert {k: l.empty_bar_warmup for k, l in program.lifts.items()} == {
        "squat": True, "bench": False, "deadlift": True, "press": False}


def test_derived_constants(program):
    assert program.waves_per_macro == 11
    assert program.sessions_per_macro == 22
    assert [program.waves_in_block(i) for i in range(5)] == [3, 3, 1, 3, 1]
    assert [program.scheme_of(i).key for i in range(5)] == ["leader", "leader", "deload", "anchor", "tm_test"]


def test_warmups_plates_calibration(program):
    assert program.warmups.pcts == (40, 50, 60)
    assert program.warmups.reps == (5, 5, 3)
    assert program.warmups.bar_reps == 5
    assert program.warmups.max_adjust == 5.0
    assert program.plates.bar == 45.0
    assert program.plates.avoid_by_default == (35.0,)
    assert [(e.plate, e.count) for e in program.plates.inventory] == [
        (45.0, 6), (35.0, 2), (25.0, 4), (15.0, 2), (10.0, 4), (5.0, 4), (2.5, 4), (1.25, 2)]
    c = program.calibration
    assert (c.sessions, c.tm_pct_of_e1rm, c.clamp_pct, c.min_reps, c.fail_adjust_pct) == (2, 85, 10, 5, -10)


def test_schemes(program):
    leader, anchor = program.schemes["leader"], program.schemes["anchor"]
    assert leader.kind == "leader" and leader.tm_bump and leader.supplemental.sets == 5
    assert [[s.pct for s in w] for w in leader.waves] == [[65, 75, 85], [70, 80, 90], [75, 85, 95]]
    assert all(s.reps == 5 and not s.amrap for w in leader.waves for s in w)
    assert anchor.supplemental.sets == 3 and anchor.supplemental.reps == 5
    assert [(s.pct, s.reps, s.amrap) for s in anchor.waves[2]] == [(75, 5, False), (85, 3, False), (95, 1, True)]
    deload, test = program.schemes["deload"], program.schemes["tm_test"]
    assert deload.supplemental is None and not deload.tm_bump
    assert [(s.pct, s.reps, s.reps_max) for s in deload.waves[0]] == [(70, 5, None), (80, 3, 5), (90, 1, None), (100, 1, None)]
    assert test.test.top_min_reps == 3 and test.test.fail_adjust_pct == -10
    assert [(s.pct, s.reps, s.reps_max) for s in test.waves[0]][-1] == (100, 3, 5)


def test_sessions_and_accessories(program):
    a, b = program.sessions["A"], program.sessions["B"]
    assert a.lifts == ("squat", "bench") and b.lifts == ("deadlift", "press")
    assert [(x.key, x.sets, x.reps, x.reps_max, x.per_side) for x in a.accessories] == [
        ("face_pull", 5, 12, 15, False), ("one_arm_row", 5, 10, 12, True), ("lateral_raise", 3, 15, 20, False)]
    assert [(x.key, x.sets, x.reps, x.reps_max) for x in b.accessories] == [
        ("curl", 5, 10, 12), ("chin_up", 5, 5, 10), ("triceps_pushdown", 3, 15, 20)]
    chin = b.accessories[1]
    assert chin.alternatives == ("One-arm pulley pulldown",)
    assert chin.pairs_with.lift == "press" and chin.pairs_with.kind == "supplemental"
    assert a.accessories[2].pairs_with is None


def test_equipment(program):
    pb = program.equipment["powerblock"]
    assert (pb.min_lb, pb.max_lb, pb.per_hand) == (5.0, 50.0, True)
    assert program.equipment["pulley"].min_lb is None and not program.equipment["pulley"].per_hand


def test_config_is_immutable(program):
    with pytest.raises(Exception):
        program.lifts["squat"].step = 1.0            # frozen dataclass
    with pytest.raises(TypeError):
        program.lifts["curl"] = None                 # read-only mapping
    with pytest.raises(TypeError):
        program.starting_tms["squat"] = 1.0


def test_missing_file_is_oserror(tmp_path):
    with pytest.raises(OSError):
        load_program(tmp_path / "nope.toml")


def test_invalid_toml_is_config_error(tmp_path):
    f = tmp_path / "bad.toml"
    f.write_text("this is = = not toml")
    with pytest.raises(ConfigError, match="invalid TOML"):
        load_program(f)


def _mutate(fn):
    r = copy.deepcopy(raw())
    fn(r)
    return r


@pytest.mark.parametrize("fn, match", [
    (lambda r: r.update(schema=2), "schema"),
    (lambda r: r.pop("schema"), "schema"),
    (lambda r: r["starting_tms"].update(curl=5.0), "starting_tms.curl"),
    (lambda r: r["starting_tms"].pop("press"), "starting_tms.press"),
    (lambda r: r["sessions"]["A"].update(lifts=["squat", "snatch"]), "sessions.A.lifts"),
    (lambda r: r["sessions"]["A"]["accessories"][0]["pairs_with"].update(lift="snatch"), "pairs_with.lift"),
    (lambda r: r["blocks"][0].update(scheme="nope"), "blocks[0].scheme"),
    (lambda r: r["warmups"].update(reps=[5, 5]), "warmups"),
    (lambda r: r["lifts"]["squat"].update(step=0), "lifts.squat.step"),
    (lambda r: r["lifts"]["squat"].update(step=-5.0), "lifts.squat.step"),
    (lambda r: r["lifts"]["squat"].update(step=2.4), "lifts.squat.step"),
    (lambda r: r["lifts"]["squat"].update(step="5"), "lifts.squat.step"),
    (lambda r: r["plates"]["inventory"][0].update(count=-2), "plates.inventory[0].count"),
    (lambda r: r["plates"]["inventory"][0].update(count=2.5), "plates.inventory[0].count"),
    (lambda r: r["calibration"].update(sessions=3), "calibration.sessions"),
    (lambda r: r["schemes"]["leader"].update(waves=[]), "schemes.leader.waves"),
    (lambda r: r["schemes"]["leader"]["waves"][1].update(sets=[]), "schemes.leader.waves[1].sets"),
    (lambda r: r["schemes"]["leader"]["supplemental"].update(type="bbb"), "supplemental.type"),
    (lambda r: r["schemes"]["leader"].update(kind="weird"), "schemes.leader.kind"),
    (lambda r: r["schemes"]["tm_test"].pop("test"), "schemes.tm_test.test"),
    (lambda r: r["sessions"]["A"]["accessories"][0].update(equipment="rack"), "equipment"),
    (lambda r: r["sessions"]["A"]["accessories"][0].update(reps_max=3), "reps_max"),
    (lambda r: r["program"].update(session_order=["A", "C"]), "program.session_order"),
    (lambda r: r["program"].update(session_order=[]), "program.session_order"),
    (lambda r: r.update(blocks=[]), "blocks"),
    (lambda r: r["blocks"][1].update(key="leader_1"), "duplicate block key"),
    (lambda r: r["schemes"]["leader"]["waves"][0]["sets"][0].update(reps_max=2), "reps_max"),
    (lambda r: r["lifts"]["squat"].pop("name"), "lifts.squat.name"),
])
def test_validation_errors_name_the_key(fn, match):
    with pytest.raises(ConfigError, match=re.escape(match)):
        parse_program(_mutate(fn))


def test_config_error_is_a_value_error():
    assert issubclass(ConfigError, ValueError)


def test_valid_variants_are_accepted():
    r = _mutate(lambda r: r["lifts"]["squat"].update(step=1.25))
    assert parse_program(r).lifts["squat"].step == 1.25
    r = _mutate(lambda r: r["calibration"].update(sessions=0))
    assert parse_program(r).calibration.sessions == 0
    # a scheme without a supplemental or a test is fine; so is a program with no equipment table
    r = _mutate(lambda r: [a.pop("equipment") for s in r["sessions"].values() for a in s["accessories"]])
    r.pop("equipment")
    r.pop("catalog"); r.pop("rack_rule")        # the catalog and the rack rule name equipment, so they go with the table
    assert parse_program(r).equipment == {}


def _bad(mod, match):
    r = copy.deepcopy(raw())
    mod(r)
    with pytest.raises(ConfigError, match=match):
        parse_program(r)


def test_percentages_have_a_sane_upper_bound():
    _bad(lambda r: r["schemes"]["leader"]["waves"][0]["sets"][0].__setitem__("pct", 500), r"pct")
    _bad(lambda r: r["warmups"].__setitem__("pcts", [40, 50, 500]), r"warmups\.pcts")
    _bad(lambda r: r["calibration"].__setitem__("clamp_pct", 500), r"clamp_pct")


def test_non_table_equipment_entry_is_a_config_error():
    _bad(lambda r: r["equipment"].__setitem__("junk", 5), r"equipment\.junk")
