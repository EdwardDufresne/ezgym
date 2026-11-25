"""Session prescription (chunk 1): prescribe_session() builds ordered PrescribedSet lists per lift plus accessories.

Weights only; plate stacks are added by app.services.payload using app.plates. See docs/plan-sprint1.md section 4.4.

Units are pounds. Work, supplemental and warm-up weights are `round_to_step(tm * pct / 100, lift step)`
(round half up, never below the empty bar). Warm-up weights here are the nominal ones; the plate engine may
shift them by up to `warmups.max_adjust` to save plate changes.
"""
import math
from dataclasses import dataclass, replace
from typing import Literal, Mapping

from .config_types import AccessoryConfig, PairsWith, ProgramConfig
from .position import ProgramPosition
from .rounding import pct_of, round_to_step

SetKind = Literal["bar", "warmup", "work", "amrap", "supplemental"]   # "accessory" exists only in logs


@dataclass(frozen=True)
class SetLabel:
    """Compact on-screen wording for a set whose rep target is not a plain number (cover screens are small)."""
    kind: Literal["amrap", "range"]
    text: str          # e.g. "AMRAP @ 2 RIR"
    long_text: str     # shown on tap, e.g. "As many reps as possible, stop with 2 reps in reserve"


def amrap_label(rir: int) -> SetLabel:
    """AMRAP = as many reps as possible, RIR = reps in reserve (standard lifting notation)."""
    return SetLabel("amrap", f"AMRAP @ {rir} RIR", f"As many reps as possible, stop with {rir} reps in reserve")


def range_label(reps: int, reps_max: int) -> SetLabel:
    return SetLabel("range", f"{reps}-{reps_max} reps", f"Aim for {reps} to {reps_max} reps")


@dataclass(frozen=True)
class PrescribedSet:
    slot: str            # f"{lift}:{kind}:{n}", stable identity used by logs, e.g. "squat:work:3"
    lift: str
    kind: SetKind
    n: int               # 1-based within (lift, kind)
    pct: int | None      # None for the empty-bar set
    reps: int            # target (minimum for ranges and "+" sets)
    reps_max: int | None
    weight: float        # rounded per the lift's step, never below the bar. Warm-ups: the nominal weight.
    exact: float         # unrounded tm * pct / 100 (bar set: the bar weight)
    step: float
    amrap: bool          # "+" set: take it to ~2 reps short of failure, log the reps
    calibration: bool    # last main set of a calibration lift in a calibration session: may exceed `reps`, stop at 2 RIR
    label: SetLabel | None = None   # "AMRAP @ 2 RIR" on "+" and calibration sets, "3-5 reps" on rep ranges

    @property
    def main(self) -> bool:
        """True for work and "+" sets: the sets a "minimum session" still counts."""
        return self.kind in ("work", "amrap")


@dataclass(frozen=True)
class LiftPrescription:
    lift: str
    name: str
    tm: float
    step: float
    sets: tuple[PrescribedSet, ...]    # ordered: bar, warmups, work/amrap, supplemental


@dataclass(frozen=True)
class AccessoryPrescription:
    """An accessory block. No weight, by design. Slots are f"{key}:{i}" for i in 1..sets."""
    key: str
    name: str
    sets: int
    reps: int
    reps_max: int | None
    per_side: bool
    equipment: str | None
    equipment_note: str
    alternatives: tuple[str, ...]
    pairs_with: PairsWith | None

    @property
    def slots(self) -> list[str]:
        return [f"{self.key}:{i}" for i in range(1, self.sets + 1)]


@dataclass(frozen=True)
class SessionPrescription:
    seq: int
    session_key: str
    position: ProgramPosition
    tms: Mapping[str, float]                       # TM used per lift in this session
    lifts: tuple[LiftPrescription, ...]            # in session-template order (A: squat, bench; B: deadlift, press)
    accessories: tuple[AccessoryPrescription, ...]

    def all_slots(self) -> list[str]:
        """Every lift-set slot in order (bar, warm-ups, work, supplemental per lift), then accessory slots."""
        return [s.slot for lp in self.lifts for s in lp.sets] + [s for a in self.accessories for s in a.slots]

    def main_slots(self) -> list[str]:
        """Slots of the work and "+" sets only, in order: what a minimum session still has to log."""
        return [s.slot for lp in self.lifts for s in lp.sets if s.main]

    def expected_slots(self, minimum: bool = False) -> list[str]:
        """Slots a session is expected to log: all of them, or only the main sets for a minimum session."""
        return self.main_slots() if minimum else self.all_slots()


def prescribe_session(program: ProgramConfig, tms: Mapping[str, float],
                      position: ProgramPosition) -> SessionPrescription:
    """Prescribe every set of the session at `position` from the training maxes `tms` (lb).

    `tms` must contain every lift of the session, each a finite positive number (else ValueError), and
    `position` must belong to `program` (else ValueError). Pure: nothing is read or stored.
    """
    _check_position(program, position)
    template = program.sessions[position.session_key]
    missing = [lift for lift in template.lifts if lift not in tms]
    if missing:
        raise ValueError(f"tms is missing {missing} needed for session {position.session_key}")
    for lift in template.lifts:
        tm = tms[lift]
        if isinstance(tm, bool) or not isinstance(tm, (int, float)) or not math.isfinite(tm) or tm <= 0:
            raise ValueError(f"training max for {lift!r} must be a finite positive number, got {tm!r}")
    lifts = tuple(_prescribe_lift(program, lift, float(tms[lift]), position) for lift in template.lifts)
    accessories = tuple(_accessory(program, a) for a in template.accessories)
    return SessionPrescription(seq=position.seq, session_key=position.session_key, position=position,
                               tms={lift: float(tms[lift]) for lift in template.lifts}, lifts=lifts,
                               accessories=accessories)


def _check_position(program: ProgramConfig, position: ProgramPosition) -> None:
    if position.session_key not in program.sessions:
        raise ValueError(f"position names unknown session {position.session_key!r}")
    if not 0 <= position.block_index < len(program.blocks):
        raise ValueError(f"position block_index {position.block_index} is not in this program")
    if not 0 <= position.wave < program.waves_in_block(position.block_index):
        raise ValueError(f"position wave {position.wave} is outside block {position.block_index}'s scheme")


def top_slot(program: ProgramConfig, position: ProgramPosition, lift: str) -> str:
    """Slot of the lift's top set at `position`: its LAST main (work/amrap) set, e.g. "squat:work:3".

    This is the flagged calibration set and the 100% set of a TM test, and always equals the slot of the
    last main set in `prescribe_session(...)`. Raises ValueError for a foreign position.
    """
    _check_position(program, position)
    specs = program.scheme_of(position.block_index).waves[position.wave]
    kind = "amrap" if specs[-1].amrap else "work"
    return f"{lift}:{kind}:{sum(1 for s in specs if s.amrap == specs[-1].amrap)}"


def _make(lift: str, kind: SetKind, n: int, pct: int | None, reps: int, reps_max: int | None, tm: float,
          step: float, bar: float, amrap: bool = False) -> PrescribedSet:
    exact = pct_of(tm, pct)
    return PrescribedSet(slot=f"{lift}:{kind}:{n}", lift=lift, kind=kind, n=n, pct=pct, reps=reps, reps_max=reps_max,
                         weight=round_to_step(exact, step, floor=bar), exact=float(exact), step=step, amrap=amrap,
                         calibration=False)


def _prescribe_lift(program: ProgramConfig, lift: str, tm: float, position: ProgramPosition) -> LiftPrescription:
    cfg = program.lifts[lift]
    bar, step, wu = program.plates.bar, cfg.step, program.warmups
    scheme = program.scheme_of(position.block_index)
    sets: list[PrescribedSet] = []
    if cfg.empty_bar_warmup:
        sets.append(PrescribedSet(slot=f"{lift}:bar:1", lift=lift, kind="bar", n=1, pct=None, reps=wu.bar_reps,
                                  reps_max=None, weight=bar, exact=bar, step=step, amrap=False, calibration=False))
    for i, (pct, reps) in enumerate(zip(wu.pcts, wu.reps), start=1):
        sets.append(_make(lift, "warmup", i, pct, reps, None, tm, step, bar))
    work_specs = scheme.waves[position.wave]
    counts = {"work": 0, "amrap": 0}
    for spec in work_specs:
        kind: SetKind = "amrap" if spec.amrap else "work"
        counts[kind] += 1
        sets.append(_make(lift, kind, counts[kind], spec.pct, spec.reps, spec.reps_max, tm, step, bar, spec.amrap))
    if scheme.supplemental:
        first, sup = work_specs[0], scheme.supplemental
        for i in range(1, sup.sets + 1):
            sets.append(_make(lift, "supplemental", i, first.pct, sup.reps, None, tm, step, bar))
    if lift in position.calibration_lifts:
        last = max(i for i, s in enumerate(sets) if s.main)
        sets[last] = replace(sets[last], calibration=True)
    sets = [_labelled(s, program.calibration.rir) for s in sets]
    return LiftPrescription(lift=lift, name=cfg.name, tm=tm, step=step, sets=tuple(sets))


def _labelled(s: PrescribedSet, rir: int) -> PrescribedSet:
    """Attach the compact label: AMRAP on "+" sets and the calibration rep-out, a range on ranged main sets."""
    if s.amrap or s.calibration:
        return replace(s, label=amrap_label(rir))
    if s.main and s.reps_max is not None:
        return replace(s, label=range_label(s.reps, s.reps_max))
    return s


def _accessory(program: ProgramConfig, a: AccessoryConfig) -> AccessoryPrescription:
    equip = program.equipment.get(a.equipment) if a.equipment else None
    return AccessoryPrescription(key=a.key, name=a.name, sets=a.sets, reps=a.reps, reps_max=a.reps_max,
                                 per_side=a.per_side, equipment=a.equipment,
                                 equipment_note=equip.note if equip else "", alternatives=a.alternatives,
                                 pairs_with=a.pairs_with)
