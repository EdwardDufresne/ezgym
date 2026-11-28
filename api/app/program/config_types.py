"""Program config dataclasses (chunk 1): frozen mirrors of api/programs/newborn_531.toml.

Imported through app.program.config. Units are pounds; percentages are whole numbers (65 means 65%).
See docs/plan-sprint1.md section 4.1.
"""
from dataclasses import dataclass, field
from typing import Literal, Mapping


class ConfigError(ValueError):
    """The program file is malformed; the message names the offending key."""


@dataclass(frozen=True)
class LiftConfig:
    key: str
    name: str
    step: float                 # rounding step for work, supplemental and warm-up weights
    tm_increment: float         # cycle-end proposal
    empty_bar_warmup: bool


@dataclass(frozen=True)
class WorkSetSpec:
    pct: int
    reps: int
    reps_max: int | None = None
    amrap: bool = False


@dataclass(frozen=True)
class SupplementalSpec:
    """FSL: `sets` x `reps` at the weight of the wave's first work set."""
    type: str
    sets: int
    reps: int


@dataclass(frozen=True)
class TmTestRule:
    top_min_reps: int
    fail_adjust_pct: int


@dataclass(frozen=True)
class SchemeConfig:
    key: str
    label: str
    kind: Literal["leader", "anchor", "deload", "tm_test"]
    waves: tuple[tuple[WorkSetSpec, ...], ...]
    supplemental: SupplementalSpec | None
    tm_bump: bool
    test: TmTestRule | None


@dataclass(frozen=True)
class BlockConfig:
    key: str
    name: str
    scheme: str


@dataclass(frozen=True)
class WarmupConfig:
    pcts: tuple[int, ...]
    reps: tuple[int, ...]
    bar_reps: int
    max_adjust: float


@dataclass(frozen=True)
class PlateEntry:
    plate: float
    count: int                  # plates in total (pairs = count // 2)


@dataclass(frozen=True)
class PlatesConfig:
    bar: float
    inventory: tuple[PlateEntry, ...]
    avoid_by_default: tuple[float, ...]


@dataclass(frozen=True)
class CalibrationConfig:
    sessions: int
    tm_pct_of_e1rm: int
    clamp_pct: int
    min_reps: int
    fail_adjust_pct: int
    rir: int = 2                # reps in reserve the user stops at: the e1RM counts reps + rir


@dataclass(frozen=True)
class EquipmentConfig:
    key: str
    name: str
    note: str
    min_lb: float | None
    max_lb: float | None
    per_hand: bool


@dataclass(frozen=True)
class PairsWith:
    lift: str
    kind: str                   # a SetKind, e.g. "supplemental"


@dataclass(frozen=True)
class AccessoryConfig:
    key: str
    name: str
    sets: int
    reps: int
    reps_max: int | None
    per_side: bool
    equipment: str | None
    alternatives: tuple[str, ...]
    pairs_with: PairsWith | None


@dataclass(frozen=True)
class CatalogItem:
    """One approved accessory for the swap / add pickers (the whole list is shipped in the next-session payload)."""
    name: str
    slot: str                   # Pull, Upper back, Shoulders, Push, Arms, Core, Legs
    equipment: str              # key into [equipment.*]
    start_weight: float | None  # a starting point for the stepper, never a prescription (None = bodyweight / unset)
    reps: int
    reps_max: int | None
    per_side: bool


@dataclass(frozen=True)
class RackRule:
    """No `equipment` exercise while one of `lifts` is still to do (the pulley shares the rack with squat and press)."""
    equipment: str
    lifts: tuple[str, ...]


@dataclass(frozen=True)
class SessionTemplate:
    key: str
    name: str
    lifts: tuple[str, ...]
    accessories: tuple[AccessoryConfig, ...]


@dataclass(frozen=True)
class ProgramConfig:
    id: str
    name: str
    units: str
    session_order: tuple[str, ...]
    starting_tms: Mapping[str, float]
    lifts: Mapping[str, LiftConfig]             # insertion order = squat, bench, deadlift, press
    warmups: WarmupConfig
    plates: PlatesConfig
    calibration: CalibrationConfig
    schemes: Mapping[str, SchemeConfig]
    blocks: tuple[BlockConfig, ...]
    equipment: Mapping[str, EquipmentConfig]
    sessions: Mapping[str, SessionTemplate]
    catalog: tuple[CatalogItem, ...] = ()
    rack_rule: RackRule | None = None
    # Every program file the server knows (id -> config), shared by all of them; empty on a standalone config.
    siblings: Mapping[str, "ProgramConfig"] = field(default_factory=dict, repr=False, compare=False)
    source: str | None = field(default=None, repr=False, compare=False)       # file name, for the Settings list

    @property
    def all_programs(self) -> Mapping[str, "ProgramConfig"]:
        return self.siblings or {self.id: self}

    def resolve(self, program_id: str | None) -> "ProgramConfig":
        """The program with that id (the settings' `program`), or this one when it is unknown or None."""
        return self.all_programs.get(program_id, self) if program_id else self

    @property
    def swap_names(self) -> frozenset[str]:
        """Every name an accessory may be swapped to besides its own configured name and alternatives."""
        return frozenset(c.name for c in self.catalog)

    def scheme_of(self, block_index: int) -> SchemeConfig:
        """The scheme of the block at `block_index` (0-based)."""
        return self.schemes[self.blocks[block_index].scheme]

    def waves_in_block(self, block_index: int) -> int:
        """Number of waves (cycle weeks) in the block at `block_index`."""
        return len(self.scheme_of(block_index).waves)

    @property
    def waves_per_macro(self) -> int:
        """Waves in one pass through the block sequence (11 for the shipped program)."""
        return sum(self.waves_in_block(i) for i in range(len(self.blocks)))

    @property
    def sessions_per_macro(self) -> int:
        """Sessions in one pass through the block sequence (22 for the shipped program)."""
        return self.waves_per_macro * len(self.session_order)
