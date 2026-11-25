"""TM progression (chunk 1): Epley e1RM, calibration, cycle-end and TM-test proposals.

derive_proposals() is the single entry point used by the session-logging service. See docs/plan-sprint1.md section 4.5.

Units are pounds. Every proposed TM is rounded half up to the lift's step. Proposals are only proposals:
the user accepts or holds each one, so nothing here changes a TM.
"""
import math
from dataclasses import dataclass, field
from fractions import Fraction
from typing import Literal, Mapping

from .config_types import ProgramConfig
from .position import ProgramPosition
from .prescription import SessionPrescription, top_slot
from .rounding import Number, ceil_to_step, floor_to_step, pct_of, round_to_step, to_fraction

ProposalReason = Literal["calibration", "cycle_end", "tm_test_fail"]


@dataclass(frozen=True)
class TopSetResult:
    """The top set of a lift in a session: its LAST main (work/amrap) set, which is the flagged calibration
    set in a calibration session and the 100% set in a TM test. `slot` names it (e.g. "squat:work:3").

    Build these with top_set_results(), never from "the highest logged set". The proposal functions reject a
    result whose non-empty `slot` is not the lift's top slot at the position (no proposal). An empty `slot`
    (the default) means the caller vouches for it, and is meant for tests and hand-built results only."""
    lift: str
    weight: float
    reps: int
    slot: str = ""
    # The weight the set was prescribed at (loaded); None = not checked. Not part of equality: it is context
    # for the TM-test "lighter than prescribed" rule, not a property of what was lifted.
    prescribed_weight: float | None = field(default=None, compare=False)


@dataclass(frozen=True)
class TmProposal:
    lift: str
    current_tm: float
    proposed_tm: float
    reason: ProposalReason
    trigger_seq: int                 # seq of the session whose logging produced it
    detail: Mapping[str, float | int | str | bool]


def _e1rm(weight: Number, reps: int) -> Fraction:
    return to_fraction(weight) * (1 + Fraction(reps, 30))


def epley_e1rm(weight: float, reps: int, rir: int = 0) -> float:
    """Epley estimated 1RM in lb: `weight * (1 + (reps + rir) / 30)`, unrounded. `rir` is the reps in reserve
    the set was stopped with (0 = taken to failure; calibration uses the program's `calibration.rir`)."""
    return float(_e1rm(weight, reps + rir))


def adjust_tm(program: ProgramConfig, lift: str, tm: float, pct: int) -> float:
    """`tm * (100 + pct) / 100` rounded half up to the lift's step (lb); pct=-10 is the "-10%" rule."""
    return round_to_step(pct_of(tm, 100 + pct), program.lifts[lift].step)


def _at_least_bar(program: ProgramConfig, lift: str, tm: float) -> float:
    """Raise a derived TM to the bar (45 lb), on the lift's step grid, so no proposal is one Accept would refuse."""
    step = to_fraction(program.lifts[lift].step)
    floor = to_fraction(ceil_to_step(program.plates.bar, step))
    return float(max(to_fraction(tm), floor))


def _check_top(top: TopSetResult) -> None:
    """ValueError unless the weight is a finite positive number and reps a non-negative int."""
    w, r = top.weight, top.reps
    if isinstance(w, bool) or not isinstance(w, (int, float)) or not math.isfinite(w) or w <= 0:
        raise ValueError(f"top set weight must be a finite positive number, got {w!r}")
    if isinstance(r, bool) or not isinstance(r, int) or r < 0:
        raise ValueError(f"top set reps must be a non-negative integer, got {r!r}")
    pw = top.prescribed_weight
    if pw is not None and (isinstance(pw, bool) or not isinstance(pw, (int, float)) or not math.isfinite(pw) or pw <= 0):
        raise ValueError(f"top set prescribed_weight must be a finite positive number or None, got {pw!r}")


def _is_top(program: ProgramConfig, position: ProgramPosition, top: TopSetResult) -> bool:
    return not top.slot or top.slot == top_slot(program, position, top.lift)


def _need_tm(tms: Mapping[str, float], lift: str) -> float:
    if lift not in tms:
        raise ValueError(f"no training max for {lift!r}")
    return float(tms[lift])


def propose_calibration(program: ProgramConfig, position: ProgramPosition, lift: str, tm: float,
                        top: TopSetResult) -> TmProposal | None:
    """Calibration proposal (sessions 1 and 2 only) from the lift's top set, or None.

    Fewer than `min_reps` ACTUAL reps: TM -10% (rounded). Otherwise 85% of the RIR-adjusted Epley e1RM
    (`weight * (1 + (reps + rir) / 30)`, rir = `calibration.rir` = 2: the user stops with 2 reps in reserve),
    rounded to the lift's step and clamped to +/-`clamp_pct`% of the current TM. The window is [-10% rounded to
    nearest, +10% rounded DOWN]: the low end is the same value the fail rule proposes (squat 240 -> 215), the high
    end never exceeds the cap (squat 240 -> 260; 14 reps at 205 would give 267 and is capped there). None
    when `lift` is not a calibration lift at this position, `top.slot` is set but is not the lift's top slot
    (a calibration from an earlier set would be bogus), or the proposal equals the current TM. A garbage
    top set (weight not positive and finite, reps not a non-negative int) raises ValueError.
    """
    if lift not in position.calibration_lifts:
        return None
    tm = float(tm)
    if top.lift != lift:
        raise ValueError(f"top set is for {top.lift!r}, not {lift!r}")
    _check_top(top)
    if not _is_top(program, position, top):
        return None
    cal, step = program.calibration, program.lifts[lift].step
    detail: dict[str, float | int | str | bool] = {"weight": float(top.weight), "reps": top.reps}
    if top.reps < cal.min_reps:
        proposed = adjust_tm(program, lift, tm, cal.fail_adjust_pct)
        detail.update(min_reps=cal.min_reps, clamped=False)
    else:
        e1rm = _e1rm(top.weight, top.reps + cal.rir)
        raw = e1rm * cal.tm_pct_of_e1rm / 100
        lo = round_to_step(pct_of(tm, 100 - cal.clamp_pct), step)   # = the fail rule's -10% value (squat 240 -> 215)
        hi = floor_to_step(pct_of(tm, 100 + cal.clamp_pct), step)   # never above +10% (squat 240 -> 260)
        if lo > hi:                      # window too narrow to contain a grid point: stay at the nearest one
            lo = hi = round_to_step(tm, step)
        rounded = round_to_step(raw, step)
        proposed = min(max(rounded, lo), hi)
        detail.update(rir=cal.rir, e1rm=round(float(e1rm), 2), raw_tm=round(float(raw), 2), lo=lo, hi=hi, clamped=proposed != rounded)
    proposed = _at_least_bar(program, lift, proposed)
    if proposed == tm:
        return None
    return TmProposal(lift=lift, current_tm=tm, proposed_tm=proposed, reason="calibration",
                      trigger_seq=position.seq, detail=detail)


def propose_cycle_end(program: ProgramConfig, position: ProgramPosition,
                      tms: Mapping[str, float]) -> list[TmProposal]:
    """After the last session of a block whose scheme bumps TMs: every lift's TM plus its increment (lb).

    +5 bench/press and +10 squat/deadlift in the shipped program. Empty elsewhere (including deload).

    `tms` must be the FULL table (every program lift), not just the session's two lifts
    (`SessionPrescription.tms`): a block end bumps all four. A missing lift raises ValueError.
    """
    if not (position.is_block_end and program.schemes[position.scheme_key].tm_bump):
        return []
    missing = [lift for lift in program.lifts if lift not in tms]
    if missing:
        raise ValueError(f"cycle_end needs the full training-max table; missing {missing}")
    out = []
    for lift, cfg in program.lifts.items():
        tm = _need_tm(tms, lift)
        out.append(TmProposal(lift=lift, current_tm=tm, proposed_tm=_at_least_bar(program, lift, tm + cfg.tm_increment),
                              reason="cycle_end",
                              trigger_seq=position.seq,
                              detail={"block_key": position.block_key, "increment": cfg.tm_increment}))
    return out


def propose_tm_test(program: ProgramConfig, position: ProgramPosition, tms: Mapping[str, float],
                    results: Mapping[str, TopSetResult]) -> list[TmProposal]:
    """In a TM-test block: -10% (rounded) for each lift whose top set failed: fewer than `top_min_reps` reps, or
    a logged weight lighter than the prescribed 100% weight (when the result carries `prescribed_weight`; a
    lighter set never passes, whatever the reps).

    Only the lifts of the session at `position` are considered (a result for another session's lift is
    ignored). A lift without a result, with enough reps, or whose result names a slot other than the 100%
    set produces nothing. A garbage top set raises ValueError. Lifts are visited in program order.
    """
    scheme = program.schemes[position.scheme_key]
    if position.scheme_kind != "tm_test" or scheme.test is None:
        return []
    in_session = program.sessions[position.session_key].lifts
    out = []
    for lift in program.lifts:
        top = results.get(lift)
        if lift not in in_session or top is None:
            continue
        _check_top(top)
        if not _is_top(program, position, top):
            continue
        lighter = top.prescribed_weight is not None and to_fraction(top.weight) < to_fraction(top.prescribed_weight)
        if top.reps >= scheme.test.top_min_reps and not lighter:
            continue
        tm = _need_tm(tms, lift)
        proposed = _at_least_bar(program, lift, adjust_tm(program, lift, tm, scheme.test.fail_adjust_pct))
        if proposed == tm:               # already at the bar: a fail cannot lower it, so there is nothing to propose
            continue
        out.append(TmProposal(
            lift=lift, current_tm=tm, proposed_tm=proposed,
            reason="tm_test_fail", trigger_seq=position.seq,
            detail={"weight": float(top.weight), "reps": top.reps, "min_reps": scheme.test.top_min_reps,
                    "prescribed_weight": float(top.prescribed_weight) if top.prescribed_weight is not None else None,
                    "lighter_than_prescribed": lighter}))
    return out


def derive_proposals(program: ProgramConfig, position: ProgramPosition, tms: Mapping[str, float],
                     results: Mapping[str, TopSetResult]) -> list[TmProposal]:
    """All proposals produced by completing the session at `position`.

    `tms` are the TMs in force, and must be the FULL table (every program lift): a block end proposes a
    bump for all of them, so passing only `SessionPrescription.tms` (the session's two lifts) raises
    ValueError there. `results` is the top set per lift logged in the session (see top_set_results; a
    minimum session logs the same main sets, so it is handled identically). Order: calibration,
    cycle_end, tm_test_fail, lifts in program order within each.
    """
    out: list[TmProposal] = []
    for lift in program.lifts:
        if lift in position.calibration_lifts and lift in results:
            p = propose_calibration(program, position, lift, _need_tm(tms, lift), results[lift])
            if p is not None:
                out.append(p)
    out += propose_cycle_end(program, position, tms)
    out += propose_tm_test(program, position, tms, results)
    return out


def top_set_results(prescription: SessionPrescription,
                    logged: Mapping[str, tuple[float | None, int]],
                    loaded: Mapping[str, float] | None = None) -> dict[str, TopSetResult]:
    """Per lift, the top set: the LAST main (work/amrap) set of the prescription, if it is in `logged`
    ({slot: (weight, reps)}).

    That slot is the flagged calibration set and the 100% TM-test set. If it was not logged (stopped
    early, partial minimum session) the lift is omitted and so produces no proposal: an earlier set is
    never substituted. The logged weight is used, except that a null or 0 weight falls back to the prescribed
    weight (the top set was done as shown, the weight just wasn't typed). The prescribed weight is the
    loaded weight from `loaded` ({slot: lb}, the plate plan's weight) when given, else the program's rounded
    weight; it is carried on the result so a TM test can fail a set that was lighter than prescribed.
    """
    out: dict[str, TopSetResult] = {}
    for lp in prescription.lifts:
        main = [s for s in lp.sets if s.main]
        if main and main[-1].slot in logged:
            top = main[-1]
            weight, reps = logged[top.slot]
            prescribed = float((loaded or {}).get(top.slot, top.weight))
            out[lp.lift] = TopSetResult(lift=lp.lift, weight=float(weight) if weight else prescribed, reps=int(reps),
                                        slot=top.slot, prescribed_weight=prescribed)
    return out
