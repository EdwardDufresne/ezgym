"""Program config parsing and validation (chunk 1): raw TOML dict -> ProgramConfig.

Every problem raises ConfigError naming the offending key path. See docs/plan-sprint1.md section 3.
"""
import math
from fractions import Fraction
from types import MappingProxyType
from typing import Any, Mapping

from .config_types import (
    AccessoryConfig, BlockConfig, CalibrationConfig, CatalogItem, RackRule, ConfigError, EquipmentConfig, LiftConfig,
    PairsWith, PlateEntry, PlatesConfig, ProgramConfig, SchemeConfig, SessionTemplate,
    SupplementalSpec, TmTestRule, WarmupConfig, WorkSetSpec,
)
from .rounding import to_fraction

SCHEMA_VERSION = 1
SCHEME_KINDS = ("leader", "anchor", "deload", "tm_test")
SET_KINDS = ("bar", "warmup", "work", "amrap", "supplemental")
STEP_UNIT = Fraction(5, 4)          # every step must be a positive multiple of 1.25 lb
MAX_PCT = 120                       # sanity bound for any percentage of a TM (work sets, warm-ups)


def _err(path: str, msg: str) -> ConfigError:
    return ConfigError(f"{path}: {msg}")


def _get(d: Mapping[str, Any], key: str, path: str) -> Any:
    if not isinstance(d, Mapping) or key not in d:
        raise _err(f"{path}.{key}" if path else key, "missing")
    return d[key]


def _table(d: Mapping[str, Any], key: str, path: str) -> Mapping[str, Any]:
    v = _get(d, key, path)
    if not isinstance(v, Mapping):
        raise _err(f"{path}.{key}", "must be a table")
    return v


def _int(v: Any, path: str, *, minimum: int | None = None, maximum: int | None = None) -> int:
    if isinstance(v, bool) or not isinstance(v, int):
        raise _err(path, f"must be an integer, got {v!r}")
    if minimum is not None and v < minimum:
        raise _err(path, f"must be >= {minimum}, got {v}")
    if maximum is not None and v > maximum:
        raise _err(path, f"must be <= {maximum}, got {v}")
    return v


def _num(v: Any, path: str, *, positive: bool = False, minimum: float | None = None) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise _err(path, f"must be a number, got {v!r}")
    if not math.isfinite(v):
        raise _err(path, f"must be finite, got {v}")
    if positive and v <= 0:
        raise _err(path, f"must be positive, got {v}")
    if minimum is not None and v < minimum:
        raise _err(path, f"must be >= {minimum}, got {v}")
    return float(v)


def _str(v: Any, path: str) -> str:
    if not isinstance(v, str) or not v:
        raise _err(path, f"must be a non-empty string, got {v!r}")
    return v


def _bool(d: Mapping[str, Any], key: str, path: str, default: bool = False) -> bool:
    v = d.get(key, default)
    if not isinstance(v, bool):
        raise _err(f"{path}.{key}", f"must be true or false, got {v!r}")
    return v


def _list(v: Any, path: str, *, non_empty: bool = False) -> list:
    if not isinstance(v, list) or (non_empty and not v):
        raise _err(path, "must be a non-empty list" if non_empty else "must be a list")
    return v


def _step(v: Any, path: str) -> float:
    s = _num(v, path, positive=True)
    if to_fraction(s) % STEP_UNIT != 0:
        raise _err(path, f"must be a multiple of 1.25, got {v}")
    return s


def _on_grid(v: Any, step: float, path: str) -> float:
    """A positive number that is a multiple of the lift's step (so a TM built from it can be loaded and accepted)."""
    x = _num(v, path, positive=True)
    if to_fraction(x) % to_fraction(step) != 0:
        raise _err(path, f"must be a multiple of the lift step {step}, got {v}")
    return x


def _lift(key: str, t: Mapping[str, Any]) -> LiftConfig:
    p = f"lifts.{key}"
    step = _step(_get(t, "step", p), f"{p}.step")
    return LiftConfig(
        key=key, name=_str(_get(t, "name", p), f"{p}.name"), step=step,
        tm_increment=_on_grid(_get(t, "tm_increment", p), step, f"{p}.tm_increment"),
        empty_bar_warmup=_bool(t, "empty_bar_warmup", p),
    )


def _warmups(t: Mapping[str, Any]) -> WarmupConfig:
    pcts = [_int(x, f"warmups.pcts[{i}]", minimum=1, maximum=MAX_PCT) for i, x in enumerate(_list(_get(t, "pcts", "warmups"), "warmups.pcts"))]
    reps = [_int(x, f"warmups.reps[{i}]", minimum=1) for i, x in enumerate(_list(_get(t, "reps", "warmups"), "warmups.reps"))]
    if len(pcts) != len(reps):
        raise _err("warmups", f"pcts has {len(pcts)} entries but reps has {len(reps)}")
    return WarmupConfig(
        pcts=tuple(pcts), reps=tuple(reps), bar_reps=_int(_get(t, "bar_reps", "warmups"), "warmups.bar_reps", minimum=1),
        max_adjust=_num(_get(t, "max_adjust", "warmups"), "warmups.max_adjust", minimum=0),
    )


def _plates(t: Mapping[str, Any]) -> PlatesConfig:
    entries = []
    for i, e in enumerate(_list(_get(t, "inventory", "plates"), "plates.inventory", non_empty=True)):
        p = f"plates.inventory[{i}]"
        entries.append(PlateEntry(plate=_num(_get(e, "plate", p), f"{p}.plate", positive=True),
                                  count=_int(_get(e, "count", p), f"{p}.count", minimum=0)))
    if len({e.plate for e in entries}) != len(entries):
        raise _err("plates.inventory", "duplicate plate weight")
    avoid = tuple(_num(x, f"plates.avoid_by_default[{i}]", positive=True)
                  for i, x in enumerate(_list(t.get("avoid_by_default", []), "plates.avoid_by_default")))
    return PlatesConfig(bar=_num(_get(t, "bar", "plates"), "plates.bar", positive=True), inventory=tuple(entries),
                        avoid_by_default=avoid)


def _calibration(t: Mapping[str, Any]) -> CalibrationConfig:
    def f(key: str, minimum: int | None = None, maximum: int | None = None) -> int:
        return _int(_get(t, key, "calibration"), f"calibration.{key}", minimum=minimum, maximum=maximum)
    rir = f("rir", 0, 10) if "rir" in t else 2
    return CalibrationConfig(sessions=f("sessions", 0), tm_pct_of_e1rm=f("tm_pct_of_e1rm", 1, MAX_PCT), clamp_pct=f("clamp_pct", 0, 100),
                             min_reps=f("min_reps", 0), fail_adjust_pct=f("fail_adjust_pct"), rir=rir)


def _work_set(s: Mapping[str, Any], path: str) -> WorkSetSpec:
    reps = _int(_get(s, "reps", path), f"{path}.reps", minimum=1)
    reps_max = _int(s["reps_max"], f"{path}.reps_max", minimum=reps) if "reps_max" in s else None
    return WorkSetSpec(pct=_int(_get(s, "pct", path), f"{path}.pct", minimum=1, maximum=MAX_PCT), reps=reps, reps_max=reps_max,
                       amrap=_bool(s, "amrap", path))


def _scheme(key: str, t: Mapping[str, Any]) -> SchemeConfig:
    p = f"schemes.{key}"
    kind = _get(t, "kind", p)
    if kind not in SCHEME_KINDS:
        raise _err(f"{p}.kind", f"must be one of {SCHEME_KINDS}, got {kind!r}")
    waves = []
    for wi, w in enumerate(_list(_get(t, "waves", p), f"{p}.waves", non_empty=True)):
        sets = _list(_get(w, "sets", f"{p}.waves[{wi}]"), f"{p}.waves[{wi}].sets", non_empty=True)
        waves.append(tuple(_work_set(s, f"{p}.waves[{wi}].sets[{si}]") for si, s in enumerate(sets)))
    supp = None
    if "supplemental" in t:
        st = t["supplemental"]
        if _get(st, "type", f"{p}.supplemental") != "fsl":
            raise _err(f"{p}.supplemental.type", f"only 'fsl' is supported, got {st['type']!r}")
        supp = SupplementalSpec(type="fsl", sets=_int(_get(st, "sets", f"{p}.supplemental"), f"{p}.supplemental.sets", minimum=1),
                                reps=_int(_get(st, "reps", f"{p}.supplemental"), f"{p}.supplemental.reps", minimum=1))
    test = None
    if "test" in t:
        rt = t["test"]
        test = TmTestRule(top_min_reps=_int(_get(rt, "top_min_reps", f"{p}.test"), f"{p}.test.top_min_reps", minimum=0),
                          fail_adjust_pct=_int(_get(rt, "fail_adjust_pct", f"{p}.test"), f"{p}.test.fail_adjust_pct"))
    if kind == "tm_test" and test is None:
        raise _err(f"{p}.test", "required for kind 'tm_test'")
    return SchemeConfig(key=key, label=_str(_get(t, "label", p), f"{p}.label"), kind=kind, waves=tuple(waves),
                        supplemental=supp, tm_bump=_bool(t, "tm_bump", p), test=test)


def _equipment(key: str, t: Mapping[str, Any]) -> EquipmentConfig:
    p = f"equipment.{key}"
    if not isinstance(t, Mapping):
        raise _err(p, "must be a table")
    lo, hi = t.get("min_lb"), t.get("max_lb")
    return EquipmentConfig(
        key=key, name=_str(_get(t, "name", p), f"{p}.name"), note=str(t.get("note", "")),
        min_lb=None if lo is None else _num(lo, f"{p}.min_lb", minimum=0),
        max_lb=None if hi is None else _num(hi, f"{p}.max_lb", minimum=0), per_hand=_bool(t, "per_hand", p),
    )


def _accessory(t: Mapping[str, Any], path: str, session_lifts: tuple[str, ...], lifts: Mapping[str, Any],
               equipment: Mapping[str, Any]) -> AccessoryConfig:
    reps = _int(_get(t, "reps", path), f"{path}.reps", minimum=1)
    key = _str(_get(t, "key", path), f"{path}.key")
    if ":" in key:
        raise _err(f"{path}.key", f"must not contain ':' (it would collide with lift slots), got {key!r}")
    equip = t.get("equipment")
    if equip is not None:
        equip = _str(equip, f"{path}.equipment")
        if equip not in equipment:
            raise _err(f"{path}.equipment", f"unknown equipment {equip!r}")
    pw = None
    if "pairs_with" in t:
        pwt = t["pairs_with"]
        lift = _str(_get(pwt, "lift", f"{path}.pairs_with"), f"{path}.pairs_with.lift")
        kind = _str(_get(pwt, "kind", f"{path}.pairs_with"), f"{path}.pairs_with.kind")
        if lift not in lifts:
            raise _err(f"{path}.pairs_with.lift", f"unknown lift {lift!r}")
        if lift not in session_lifts:
            raise _err(f"{path}.pairs_with.lift", f"{lift!r} is not one of this session's lifts {session_lifts}")
        if kind not in SET_KINDS:
            raise _err(f"{path}.pairs_with.kind", f"must be one of {SET_KINDS}, got {kind!r}")
        pw = PairsWith(lift=lift, kind=kind)
    return AccessoryConfig(
        key=key, name=_str(_get(t, "name", path), f"{path}.name"),
        sets=_int(_get(t, "sets", path), f"{path}.sets", minimum=1), reps=reps,
        reps_max=_int(t["reps_max"], f"{path}.reps_max", minimum=reps) if "reps_max" in t else None,
        per_side=_bool(t, "per_side", path), equipment=equip,
        alternatives=tuple(_str(a, f"{path}.alternatives") for a in _list(t.get("alternatives", []), f"{path}.alternatives")),
        pairs_with=pw,
    )


def _catalog(raw: Mapping[str, Any], lifts: Mapping[str, Any], equipment: Mapping[str, Any]) -> tuple[CatalogItem, ...]:
    out, seen = [], set()
    for i, t in enumerate(_list(raw.get("catalog", []), "catalog")):
        p = f"catalog[{i}]"
        name = _str(_get(t, "name", p), f"{p}.name")
        if name in seen:
            raise _err(f"{p}.name", f"duplicate catalog name {name!r}")
        seen.add(name)
        eq = _str(_get(t, "equipment", p), f"{p}.equipment")
        if eq not in equipment:
            raise _err(f"{p}.equipment", f"unknown equipment {eq!r}")
        reps = _int(_get(t, "reps", p), f"{p}.reps", minimum=1)
        sw = t.get("start_weight")
        out.append(CatalogItem(name=name, slot=_str(_get(t, "slot", p), f"{p}.slot"), equipment=eq,
                               start_weight=None if sw is None else _num(sw, f"{p}.start_weight", minimum=0),
                               reps=reps, reps_max=_int(t["reps_max"], f"{p}.reps_max", minimum=reps) if "reps_max" in t else None,
                               per_side=_bool(t, "per_side", p)))
    return tuple(out)


def _rack_rule(raw: Mapping[str, Any], lifts: Mapping[str, Any], equipment: Mapping[str, Any]) -> RackRule | None:
    if "rack_rule" not in raw:
        return None
    t = _table(raw, "rack_rule", "")
    eq = _str(_get(t, "equipment", "rack_rule"), "rack_rule.equipment")
    if eq not in equipment:
        raise _err("rack_rule.equipment", f"unknown equipment {eq!r}")
    ls = tuple(_str(x, "rack_rule.lifts") for x in _list(_get(t, "lifts", "rack_rule"), "rack_rule.lifts", non_empty=True))
    for lk in ls:
        if lk not in lifts:
            raise _err("rack_rule.lifts", f"unknown lift {lk!r}")
    return RackRule(equipment=eq, lifts=ls)


def _session(key: str, t: Mapping[str, Any], lifts: Mapping[str, Any], equipment: Mapping[str, Any]) -> SessionTemplate:
    p = f"sessions.{key}"
    lift_keys = tuple(_str(x, f"{p}.lifts") for x in _list(_get(t, "lifts", p), f"{p}.lifts", non_empty=True))
    for lk in lift_keys:
        if lk not in lifts:
            raise _err(f"{p}.lifts", f"unknown lift {lk!r}")
    if len(set(lift_keys)) != len(lift_keys):
        raise _err(f"{p}.lifts", "duplicate lift")
    accs = tuple(_accessory(a, f"{p}.accessories[{i}]", lift_keys, lifts, equipment)
                 for i, a in enumerate(_list(t.get("accessories", []), f"{p}.accessories")))
    keys = [a.key for a in accs]
    if len(set(keys)) != len(keys):
        raise _err(f"{p}.accessories", "duplicate accessory key")
    return SessionTemplate(key=key, name=_str(_get(t, "name", p), f"{p}.name"), lifts=lift_keys, accessories=accs)


def parse_program(raw: Mapping[str, Any]) -> ProgramConfig:
    """Validate a parsed TOML dict and build the frozen ProgramConfig. Raises ConfigError."""
    schema = _get(raw, "schema", "")
    if _int(schema, "schema") != SCHEMA_VERSION:
        raise _err("schema", f"unsupported version {schema!r}, expected {SCHEMA_VERSION}")
    prog = _table(raw, "program", "")
    lifts = {k: _lift(k, t) for k, t in _table(raw, "lifts", "").items()}
    if not lifts:
        raise _err("lifts", "at least one lift is required")
    tms = {k: _num(v, f"starting_tms.{k}", positive=True) for k, v in _table(raw, "starting_tms", "").items()}
    for k, tm in tms.items():
        if k not in lifts:
            raise _err(f"starting_tms.{k}", "unknown lift")
        _on_grid(tm, lifts[k].step, f"starting_tms.{k}")
    for k in lifts:
        if k not in tms:
            raise _err(f"starting_tms.{k}", "missing starting TM")
    equipment = {k: _equipment(k, t) for k, t in (_table(raw, "equipment", "") if "equipment" in raw else {}).items()}
    sessions = {k: _session(k, t, lifts, equipment) for k, t in _table(raw, "sessions", "").items()}
    order = tuple(_str(x, "program.session_order") for x in _list(_get(prog, "session_order", "program"), "program.session_order", non_empty=True))
    for k in order:
        if k not in sessions:
            raise _err("program.session_order", f"unknown session {k!r}")
    if len(set(order)) != len(order):
        raise _err("program.session_order", "duplicate session (a wave is one pass through distinct sessions)")
    schemes = {k: _scheme(k, t) for k, t in _table(raw, "schemes", "").items()}
    blocks = tuple(BlockConfig(key=_str(_get(b, "key", f"blocks[{i}]"), f"blocks[{i}].key"),
                               name=_str(_get(b, "name", f"blocks[{i}]"), f"blocks[{i}].name"),
                               scheme=_str(_get(b, "scheme", f"blocks[{i}]"), f"blocks[{i}].scheme"))
                   for i, b in enumerate(_list(_get(raw, "blocks", ""), "blocks", non_empty=True)))
    for i, b in enumerate(blocks):
        if b.scheme not in schemes:
            raise _err(f"blocks[{i}].scheme", f"unknown scheme {b.scheme!r}")
    if len({b.key for b in blocks}) != len(blocks):
        raise _err("blocks", "duplicate block key")
    cal = _calibration(_table(raw, "calibration", ""))
    if cal.sessions > len(order):
        raise _err("calibration.sessions", f"{cal.sessions} exceeds the {len(order)} sessions in one wave")
    return ProgramConfig(
        id=_str(_get(prog, "id", "program"), "program.id"), name=_str(_get(prog, "name", "program"), "program.name"),
        units=_str(_get(prog, "units", "program"), "program.units"), session_order=order,
        starting_tms=MappingProxyType(tms), lifts=MappingProxyType(lifts), warmups=_warmups(_table(raw, "warmups", "")),
        plates=_plates(_table(raw, "plates", "")), calibration=cal, schemes=MappingProxyType(schemes), blocks=blocks,
        equipment=MappingProxyType(equipment), sessions=MappingProxyType(sessions),
        catalog=_catalog(raw, lifts, equipment), rack_rule=_rack_rule(raw, lifts, equipment),
    )
