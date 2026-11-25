"""Program position (chunk 1): ProgramPosition, position_for(seq), position_after(completed).

Position is a pure function of the completed-session count. See docs/plan-sprint1.md section 4.3.

`seq` is the 0-based index of a session in the program. Sessions strictly alternate through
`program.session_order`; a wave (cycle week) is one pass through that list, so a wave is complete once
both an A and a B are done. Waves are grouped into the repeating block sequence.
"""
from dataclasses import dataclass
from typing import Iterable

from .config_types import ProgramConfig


@dataclass(frozen=True)
class ProgramPosition:
    seq: int
    session_key: str                      # "A" / "B"
    macro_cycle: int                      # 0-based pass through the block sequence
    block_index: int                      # 0..len(blocks)-1
    block_key: str                        # "leader_1" ...
    scheme_key: str                       # "leader" ...
    scheme_kind: str                      # leader | anchor | deload | tm_test
    wave: int                             # 0-based within the block
    waves_in_block: int
    macro_wave: int                       # 0-based within the macro cycle (0..10)
    is_wave_end: bool                     # last session in session_order (B)
    is_block_end: bool                    # is_wave_end and wave == waves_in_block - 1
    calibration_lifts: tuple[str, ...]    # the session's lifts if seq < calibration.sessions else ()


def position_for(program: ProgramConfig, seq: int) -> ProgramPosition:
    """Position of the session with 0-based index `seq` (the count of sessions completed before it).

    Raises ValueError for a negative or non-integer seq.
    """
    if isinstance(seq, bool) or not isinstance(seq, int) or seq < 0:
        raise ValueError(f"seq must be a non-negative integer, got {seq!r}")
    per_wave = len(program.session_order)
    session_key = program.session_order[seq % per_wave]
    wave_global = seq // per_wave
    macro_cycle, macro_wave = divmod(wave_global, program.waves_per_macro)
    block_index, wave = _locate_block(program, macro_wave)
    waves_in_block = program.waves_in_block(block_index)
    is_wave_end = seq % per_wave == per_wave - 1
    scheme = program.scheme_of(block_index)
    return ProgramPosition(
        seq=seq, session_key=session_key, macro_cycle=macro_cycle, block_index=block_index,
        block_key=program.blocks[block_index].key, scheme_key=scheme.key, scheme_kind=scheme.kind,
        wave=wave, waves_in_block=waves_in_block, macro_wave=macro_wave, is_wave_end=is_wave_end,
        is_block_end=is_wave_end and wave == waves_in_block - 1,
        calibration_lifts=program.sessions[session_key].lifts if seq < program.calibration.sessions else (),
    )


def _locate_block(program: ProgramConfig, macro_wave: int) -> tuple[int, int]:
    """(block_index, wave within block) for a 0-based wave index inside one macro cycle."""
    remaining = macro_wave
    for index in range(len(program.blocks)):
        length = program.waves_in_block(index)
        if remaining < length:
            return index, remaining
        remaining -= length
    raise AssertionError("macro_wave out of range")  # unreachable: macro_wave < waves_per_macro


def position_after(program: ProgramConfig, completed_seqs: Iterable[int]) -> ProgramPosition:
    """Position of the NEXT session given the seqs of all completed sessions.

    `completed_seqs` must be exactly {0..n-1} in any order, each once (so a gap or a duplicate is a
    ValueError); the result is position_for(n). The caller (session logging) owns idempotency: it must dedupe replayed
    sessions by client UUID/seq before calling; a duplicate here means corrupt input and is deliberately loud. Strict alternation: a missed day just shifts everything.
    """
    seqs = list(completed_seqs)
    bad = [x for x in seqs if isinstance(x, bool) or not isinstance(x, int)]
    if bad:
        raise ValueError(f"completed seqs must be integers, got {bad[0]!r}")
    seqs.sort()
    if seqs != list(range(len(seqs))):
        raise ValueError(f"completed sessions must be exactly 0..n-1, got {seqs[:10]}{'...' if len(seqs) > 10 else ''}")
    return position_for(program, len(seqs))
