"""Program position: a pure function of completed sessions (docs/plan-sprint1.md 4.3 and 7.1)."""
import random

import pytest

from app.program.config import load_program
from app.program.position import position_after, position_for

P = load_program()


def pos(seq):
    return position_for(P, seq)


# seq, session, macro_cycle, block, wave, is_wave_end, is_block_end, calibration_lifts
TABLE = [
    (0, "A", 0, "leader_1", 0, False, False, ("squat", "bench")),
    (1, "B", 0, "leader_1", 0, True, False, ("deadlift", "press")),
    (2, "A", 0, "leader_1", 1, False, False, ()),
    (5, "B", 0, "leader_1", 2, True, True, ()),
    (6, "A", 0, "leader_2", 0, False, False, ()),
    (11, "B", 0, "leader_2", 2, True, True, ()),
    (12, "A", 0, "deload", 0, False, False, ()),
    (13, "B", 0, "deload", 0, True, True, ()),
    (14, "A", 0, "anchor", 0, False, False, ()),
    (19, "B", 0, "anchor", 2, True, True, ()),
    (20, "A", 0, "tm_test", 0, False, False, ()),
    (21, "B", 0, "tm_test", 0, True, True, ()),
    (22, "A", 1, "leader_1", 0, False, False, ()),
]


@pytest.mark.parametrize("seq, session, cycle, block, wave, wave_end, block_end, cal", TABLE)
def test_position_table(seq, session, cycle, block, wave, wave_end, block_end, cal):
    p = pos(seq)
    assert p.seq == seq
    assert p.session_key == session
    assert p.macro_cycle == cycle
    assert p.block_key == block
    assert p.wave == wave
    assert p.is_wave_end is wave_end
    assert p.is_block_end is block_end
    assert p.calibration_lifts == cal


def test_scheme_fields():
    assert (pos(0).scheme_key, pos(0).scheme_kind, pos(0).waves_in_block) == ("leader", "leader", 3)
    assert (pos(12).scheme_key, pos(12).scheme_kind, pos(12).waves_in_block) == ("deload", "deload", 1)
    assert (pos(14).scheme_key, pos(14).scheme_kind, pos(14).waves_in_block) == ("anchor", "anchor", 3)
    assert (pos(20).scheme_key, pos(20).scheme_kind, pos(20).waves_in_block) == ("tm_test", "tm_test", 1)
    assert [pos(s).block_index for s in (0, 6, 12, 14, 20)] == [0, 1, 2, 3, 4]


def test_macro_wave_runs_0_to_10():
    waves = [pos(s).macro_wave for s in range(22)]
    assert waves == [w for w in range(11) for _ in range(2)]
    assert pos(22).macro_wave == 0


def test_derived_constants():
    assert P.waves_per_macro == 11
    assert P.sessions_per_macro == 22


def test_negative_and_bad_seq_rejected():
    for bad in (-1, 1.5, "0", None, True):
        with pytest.raises(ValueError):
            position_for(P, bad)


def test_positions_are_frozen_and_comparable():
    assert pos(3) == pos(3)
    assert pos(3) != pos(4)
    with pytest.raises(Exception):
        pos(3).seq = 4


def test_position_after_is_position_for_count():
    assert position_after(P, [0, 1, 2]) == pos(3)
    assert position_after(P, []) == pos(0)
    assert position_after(P, {2, 0, 1}) == pos(3)           # any order
    assert position_after(P, iter(range(22))) == pos(22)


@pytest.mark.parametrize("bad", [[0, 2], [1], [0, 0, 1], [0, 1, 3], [-1, 0]])
def test_position_after_rejects_gaps_and_duplicates(bad):
    with pytest.raises(ValueError):
        position_after(P, bad)


def test_strict_alternation_forever():
    for seq in range(0, 500):
        assert pos(seq).session_key == "AB"[seq % 2]


def test_every_wave_has_exactly_one_a_and_one_b():
    by_wave: dict[tuple[int, int], list[str]] = {}
    for seq in range(22 * 4):
        p = pos(seq)
        by_wave.setdefault((p.macro_cycle, p.macro_wave), []).append(p.session_key)
    assert all(v == ["A", "B"] for v in by_wave.values())
    assert len(by_wave) == 11 * 4


def test_block_structure_over_two_macro_cycles():
    seq_blocks = [pos(s).block_key for s in range(44)]
    one_cycle = ["leader_1"] * 6 + ["leader_2"] * 6 + ["deload"] * 2 + ["anchor"] * 6 + ["tm_test"] * 2
    assert seq_blocks == one_cycle * 2


def test_block_ends_are_the_last_b_of_each_block():
    ends = [s for s in range(44) if pos(s).is_block_end]
    assert ends == [5, 11, 13, 19, 21, 27, 33, 35, 41, 43]
    assert all(pos(s).session_key == "B" for s in ends)


def test_wave_index_never_exceeds_block_length_and_resets():
    for seq in range(100):
        p = pos(seq)
        assert 0 <= p.wave < p.waves_in_block
        if seq > 0 and pos(seq - 1).block_index != p.block_index:
            assert p.wave == 0 and p.session_key == "A"


def test_calibration_only_in_the_first_two_sessions():
    assert [s for s in range(100) if pos(s).calibration_lifts] == [0, 1]


def test_position_is_monotonic_over_random_seqs():
    rng = random.Random(7)
    for _ in range(200):
        a = rng.randint(0, 5000)
        pa, pb = pos(a), pos(a + 1)
        assert (pb.macro_cycle, pb.macro_wave) >= (pa.macro_cycle, pa.macro_wave)


def test_period_is_one_macro_cycle():
    for seq in range(60):
        a, b = pos(seq), pos(seq + 22)
        assert (a.session_key, a.block_key, a.wave) == (b.session_key, b.block_key, b.wave)
        assert b.macro_cycle == a.macro_cycle + 1
