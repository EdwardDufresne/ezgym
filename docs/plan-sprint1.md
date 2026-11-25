# ezgym v2: sprint 1 plan (chunks 1-3)

Status: ready for build. Source of truth for behaviour is `docs/spec-v2.md`; this file turns it into module layout, exact interfaces and hand-computed test values. If the two disagree, the spec wins and this file gets fixed. Decisions already taken in the spec are not reopened here. Where the spec was ambiguous I picked an interpretation and listed it in section 8 so Edward can overrule it.

Scope: backend only. Chunk 1 program engine, chunk 2 plate engine, chunk 3 data and sync. UI, service worker, Docker, deploy, Home Assistant, charts and PRs are out.

## 0. How to use this plan

Build order and independence:

| Chunk | Delivers | Depends on | Can run in parallel with |
|---|---|---|---|
| 1 | `app/program/*`: config loading, rounding, position, prescription, TM proposals | the TOML file | 2 |
| 2 | `app/plates.py`: plate stacks, deltas, flags | `PlatesConfig` shape only (section 4.1) | 1 |
| 3 | `app/db.py`, `schema.sql`, `services/*`, `routes/*`, `main.py` | 1 and 2 | none |

Rules for every chunk:
- Tests first, from the expected values in section 7. A test that disagrees with section 7 means one of them has a bug: stop and resolve it, do not edit both silently.
- Python 3.12 syntax only (local venv is 3.13, Docker will be 3.12). No `type X = ...` statements, no PEP 695 generics.
- stdlib `sqlite3` with a per-request connection, FastAPI, pytest. No ORM, no new dependencies without asking.
- Run tests with `cd api && .venv/bin/pytest`.
- Keep modules small. Pure functions in chunks 1 and 2: no I/O, no clock, no globals (config is passed in).
- Commit only your own paths (`git add <paths>`); other agents commit concurrently.

## 1. Conventions

- Units are pounds. Weights are Python `float` at every interface and in JSON, but all internal arithmetic is exact (`fractions.Fraction`, floats converted via `Fraction(str(x))`). Every weight this app produces is a multiple of 1.25, so floats represent them exactly.
- Rounding is always **round half up** (ties go to the larger weight), never Python's `round()`. Example: 157.5 at step 5 is 160, and 292.5 at step 5 is 295 (banker's rounding would give 290).
- "Never below the empty bar": every rounded work, supplemental and warm-up weight is `max(bar, rounded)`.
- Lift keys are the TOML table names: `squat`, `bench`, `deadlift`, `press`. Session keys: `A`, `B`.
- `seq` is the 0-based index of a session in the program (the number of completed sessions at the moment it is done). Everything positional derives from `seq`.
- Wave, block index: 0-based in code and the database; the JSON payload additionally carries 1-based `wave_number` for display.
- Timestamps: ISO-8601 UTC with `Z` suffix, seconds precision (`2026-11-26T18:02:11Z`). The server clock is injectable (`app.state.clock`, a zero-arg callable returning an aware `datetime`) so tests are deterministic.
- Percentages are `int` (65 means 65%). TM percentages are applied as `tm * pct / 100` exactly.

## 2. Module layout

```
api/
  requirements.txt            fastapi, uvicorn
  requirements-dev.txt        pytest, httpx
  pytest.ini                  testpaths=tests, pythonpath=.
  .venv/                      (gitignored)
  programs/
    newborn_531.toml          the program as data (section 3)
  app/
    main.py                   create_app(): lifespan loads program once, init_db, includes routers at /api/v2
    settings.py               EZGYM_DB_PATH, EZGYM_PROGRAM_FILE
    db.py                     connect(), init_db(), get_conn() dependency
    schema.sql                DDL, PRAGMA user_version = 1
    schemas.py                pydantic request/response models
    plates.py                 CHUNK 2: plate engine
    program/
      config.py               CHUNK 1: dataclasses + load_program() + validation
      rounding.py             CHUNK 1: Fraction helpers, round half up
      position.py             CHUNK 1: ProgramPosition, position_for, position_after
      prescription.py         CHUNK 1: prescribe_session
      progression.py          CHUNK 1: Epley, calibration, cycle-end, TM-test proposals
    services/
      state.py                CHUNK 3: completed_count, current_tms, program_state
      payload.py              CHUNK 3: next-session payload (engine 1 + engine 2 glue)
      sessions.py             CHUNK 3: idempotent session logging + proposal derivation
      proposals.py            CHUNK 3: list proposals, Accept/Hold
    routes/
      health.py program.py sessions.py proposals.py   CHUNK 3: thin routers
  tests/
    conftest.py               (chunk 3) tmp DB, TestClient, fixed clock
    test_skeleton.py          exists: imports, TOML parses, schema.sql valid
    test_rounding.py test_config.py test_position.py test_prescription.py test_progression.py   chunk 1
    test_plates.py                                                                               chunk 2
    test_db.py test_api_health_program.py test_api_sessions.py test_api_proposals.py test_flow_macro.py   chunk 3
```

Why `programs/` is under `api/`: the existing compose builds `./api`, so the file ships in the image. Override with `EZGYM_PROGRAM_FILE`. Default DB path `./data/ezgym.db` relative to the process working directory, override with `EZGYM_DB_PATH` (compose will mount a volume; deploy is out of scope).

Dependency direction: `routes -> services -> (program, plates, db)`. `program` and `plates` import nothing from `services`, `routes` or `db`. `plates` does not import `program`; the glue (`services/payload.py`) converts `PlatesConfig` into a `PlateInventory`.

## 3. Program config: `api/programs/newborn_531.toml`

The file is written out in full and is the authority for the numbers; do not copy it into code. Format (all weights lb, pcts whole numbers):

| TOML | Meaning | Dataclass |
|---|---|---|
| `schema = 1` | config format version; loader rejects others | |
| `[program]` id, name, units, `session_order = ["A","B"]` | identity; sessions cycle through `session_order` forever | `ProgramConfig` |
| `[starting_tms]` | seeds `tm_history` on a new DB only | `ProgramConfig.starting_tms` |
| `[lifts.<key>]` name, step, tm_increment, empty_bar_warmup | rounding step (5 or 2.5), cycle-end bump, empty-bar x5 set | `LiftConfig` |
| `[warmups]` pcts, reps, bar_reps, max_adjust | 40/50/60 x 5/5/3; bar x5; plate-saving adjust window (lb) | `WarmupConfig` |
| `[plates]` bar, avoid_by_default, `inventory = [{plate,count}]` | bar weight; plates only used when they save a move; plate counts are totals | `PlatesConfig` |
| `[calibration]` | sessions=2, tm_pct_of_e1rm=85, clamp_pct=10, min_reps=5, fail_adjust_pct=-10, rir=2 (optional, default 2: the e1RM counts reps + rir) | `CalibrationConfig` |
| `[schemes.<key>]` label, kind, tm_bump, supplemental, test | `kind` in leader/anchor/deload/tm_test | `SchemeConfig` |
| `[[schemes.<key>.waves]] sets = [{pct, reps, reps_max?, amrap?}]` | one table per wave | `SchemeConfig.waves` |
| `[[blocks]]` key, name, scheme | the repeating block sequence; block length = number of waves in its scheme | `BlockConfig` |
| `[equipment.<key>]` | PowerBlock 5-50 lb per hand etc. | `EquipmentConfig` |
| `[sessions.<A|B>]` name, lifts, `[[...accessories]]` | lift order and accessories | `SessionTemplate`, `AccessoryConfig` |

Derived constants for the shipped program: 11 waves per macro cycle (3+3+1+3+1) and 22 sessions per macro cycle.

Loader validation (raise `ConfigError(ValueError)` with a message naming the offending key): schema version is 1; every lift in `sessions.*.lifts`, `starting_tms` and `pairs_with` exists in `lifts`; every `blocks[].scheme` exists; `warmups.pcts` and `warmups.reps` have equal length; every `step` is one of the supported values (positive multiple of 1.25); plate counts are non-negative ints; `calibration.sessions` is at most the number of sessions in one wave; each scheme has at least one wave and each wave at least one set; `supplemental.type` is `"fsl"` (only supported type); an accessory's `equipment` key exists in `[equipment]`; `session_order` entries all exist in `sessions`.

## 4. Chunk 1: program engine

### 4.1 `app/program/config.py`

```python
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Mapping
import os

class ConfigError(ValueError): ...

@dataclass(frozen=True)
class LiftConfig:
    key: str; name: str; step: float; tm_increment: float; empty_bar_warmup: bool

@dataclass(frozen=True)
class WorkSetSpec:
    pct: int; reps: int; reps_max: int | None = None; amrap: bool = False

@dataclass(frozen=True)
class SupplementalSpec:          # FSL: `sets` x `reps` at the weight of the wave's first work set
    type: str; sets: int; reps: int

@dataclass(frozen=True)
class TmTestRule:
    top_min_reps: int; fail_adjust_pct: int

@dataclass(frozen=True)
class SchemeConfig:
    key: str; label: str
    kind: Literal["leader", "anchor", "deload", "tm_test"]
    waves: tuple[tuple[WorkSetSpec, ...], ...]
    supplemental: SupplementalSpec | None
    tm_bump: bool
    test: TmTestRule | None

@dataclass(frozen=True)
class BlockConfig:
    key: str; name: str; scheme: str

@dataclass(frozen=True)
class WarmupConfig:
    pcts: tuple[int, ...]; reps: tuple[int, ...]; bar_reps: int; max_adjust: float

@dataclass(frozen=True)
class PlateEntry:
    plate: float; count: int                      # count = plates in total (pairs = count // 2)

@dataclass(frozen=True)
class PlatesConfig:
    bar: float
    inventory: tuple[PlateEntry, ...]
    avoid_by_default: tuple[float, ...]

@dataclass(frozen=True)
class CalibrationConfig:
    sessions: int; tm_pct_of_e1rm: int; clamp_pct: int; min_reps: int; fail_adjust_pct: int; rir: int = 2

@dataclass(frozen=True)
class EquipmentConfig:
    key: str; name: str; note: str; min_lb: float | None; max_lb: float | None; per_hand: bool

@dataclass(frozen=True)
class PairsWith:
    lift: str; kind: str                           # kind is a SetKind, e.g. "supplemental"

@dataclass(frozen=True)
class AccessoryConfig:
    key: str; name: str; sets: int; reps: int; reps_max: int | None
    per_side: bool; equipment: str | None; alternatives: tuple[str, ...]; pairs_with: PairsWith | None

@dataclass(frozen=True)
class SessionTemplate:
    key: str; name: str; lifts: tuple[str, ...]; accessories: tuple[AccessoryConfig, ...]

@dataclass(frozen=True)
class ProgramConfig:
    id: str; name: str; units: str
    session_order: tuple[str, ...]
    starting_tms: Mapping[str, float]
    lifts: Mapping[str, LiftConfig]                # insertion order = squat, bench, deadlift, press
    warmups: WarmupConfig
    plates: PlatesConfig
    calibration: CalibrationConfig
    schemes: Mapping[str, SchemeConfig]
    blocks: tuple[BlockConfig, ...]
    equipment: Mapping[str, EquipmentConfig]
    sessions: Mapping[str, SessionTemplate]

    def scheme_of(self, block_index: int) -> SchemeConfig: ...
    def waves_in_block(self, block_index: int) -> int: ...
    @property
    def waves_per_macro(self) -> int: ...          # 11
    @property
    def sessions_per_macro(self) -> int: ...       # 22 = waves_per_macro * len(session_order)

def default_program_path() -> Path:                # $EZGYM_PROGRAM_FILE or api/programs/newborn_531.toml
def load_program(path: str | os.PathLike | None = None) -> ProgramConfig:
```

### 4.2 `app/program/rounding.py`

```python
from fractions import Fraction
Number = int | float | str | Fraction

def to_fraction(x: Number) -> Fraction:            # floats via Fraction(str(x)): 2.5 -> 5/2, 0.1 -> 1/10
def pct_of(tm: Number, pct: Number) -> Fraction:   # tm * pct / 100, exact
def round_to_step(value: Number, step: Number, *, floor: Number = 0) -> float:
    """Nearest multiple of step, ties up (floor(value/step + 1/2) * step), then max(floor, result)."""
```

### 4.3 `app/program/position.py`

Position is a pure function of the number of completed sessions. Strict alternation: `seq` even is `session_order[0]`. `wave_global = seq // len(session_order)`, `macro_cycle = wave_global // waves_per_macro`, `macro_wave = wave_global % waves_per_macro`, then the block is found by walking `blocks` and subtracting each block's wave count.

```python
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
    calibration_lifts: tuple[str, ...]    # session's lifts if seq < calibration.sessions else ()

def position_for(program: ProgramConfig, seq: int) -> ProgramPosition        # seq >= 0 else ValueError
def position_after(program: ProgramConfig, completed_seqs: Iterable[int]) -> ProgramPosition
    # position of the NEXT session; completed_seqs must be exactly {0..n-1} (any order) else ValueError
```

### 4.4 `app/program/prescription.py`

```python
SetKind = Literal["bar", "warmup", "work", "amrap", "supplemental"]   # "accessory" exists only in logs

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
    label: SetLabel | None = None   # compact on-screen wording, see below
    @property
    def main(self) -> bool: ...        # kind in ("work", "amrap"): the sets a "minimum session" still counts

@dataclass(frozen=True)
class LiftPrescription:
    lift: str; name: str; tm: float; step: float
    sets: tuple[PrescribedSet, ...]    # ordered: bar, warmups, work/amrap, supplemental

@dataclass(frozen=True)
class AccessoryPrescription:
    key: str; name: str; sets: int; reps: int; reps_max: int | None; per_side: bool
    equipment: str | None; equipment_note: str; alternatives: tuple[str, ...]; pairs_with: PairsWith | None
    # no weight, by design. Slots are f"{key}:{i}" for i in 1..sets.

@dataclass(frozen=True)
class SessionPrescription:
    seq: int; session_key: str; position: ProgramPosition
    tms: Mapping[str, float]                       # TM used per lift in this session
    lifts: tuple[LiftPrescription, ...]            # in session-template order (A: squat, bench; B: deadlift, press)
    accessories: tuple[AccessoryPrescription, ...]
    def all_slots(self) -> list[str]: ...          # every lift set slot (bar, warm-up, work, supplemental per lift), then accessory slots
    def main_slots(self) -> list[str]: ...         # work and "+" set slots only
    def expected_slots(self, minimum: bool = False) -> list[str]: ...   # main_slots() if minimum else all_slots()

def prescribe_session(program: ProgramConfig, tms: Mapping[str, float],
                      position: ProgramPosition) -> SessionPrescription:
    """tms must contain every lift of the session (else ValueError)."""
```

Algorithm per lift:
1. If `lift.empty_bar_warmup`: set `bar:1`, `weight = exact = plates.bar`, `reps = warmups.bar_reps`, `pct = None`.
2. For each `(pct, reps)` in `warmups`: `warmup:i`, `weight = round_to_step(pct_of(tm, pct), step, floor=bar)`, `exact = float(pct_of(...))`.
3. For each work set spec of `scheme.waves[position.wave]`: kind is `amrap` if `spec.amrap` else `work`; `n` counts within kind (anchor wave 1: `work:1`, `work:2`, `amrap:1`); weight by the same rule.
4. If `scheme.supplemental`: `supplemental:1..sets` with `pct` and `weight` of the wave's first work set, `reps = supplemental.reps`.
5. `calibration = True` on the last main set if `lift in position.calibration_lifts`.
6. `label` (screen space is tight, so these are standard abbreviations; `SetLabel(kind, text, long_text)`): a set with `amrap` or `calibration` gets `kind "amrap"`, `text "AMRAP @ 2 RIR"`, `long_text "As many reps as possible, stop with 2 reps in reserve"` (AMRAP = as many reps as possible, RIR = reps in reserve; the number is `calibration.rir`); any other main set with `reps_max` (the TM-test 100% set, the deload 80% set) gets `kind "range"`, `text "3-5 reps"`, `long_text "Aim for 3 to 5 reps"`; every other set has `label None`. The calibration set keeps `reps 5` as its target; the label tells the user to rep out.

The warm-up sets are the same for every scheme (including deload and TM test). Accessory slots are not part of `lifts`.

### 4.5 `app/program/progression.py`

```python
ProposalReason = Literal["calibration", "cycle_end", "tm_test_fail"]

@dataclass(frozen=True)
class TopSetResult:                  # the LAST main (work/amrap) set of the prescription, if it was logged
    lift: str; weight: float; reps: int; slot: str = ""
    prescribed_weight: float | None = None   # loaded weight the set was prescribed at; excluded from ==; None = unchecked
    # Build with top_set_results(prescription, logged). propose_calibration / propose_tm_test return no proposal
    # when a non-empty slot differs from top_slot(program, position, lift), and raise ValueError for weight <= 0
    # or non-finite, or reps that are not a non-negative int. An empty slot means "caller vouches" (tests only).

@dataclass(frozen=True)
class TmProposal:
    lift: str
    current_tm: float
    proposed_tm: float
    reason: ProposalReason
    trigger_seq: int                 # seq of the session whose logging produced it
    detail: Mapping[str, float | int | str | bool]

def epley_e1rm(weight: float, reps: int, rir: int = 0) -> float   # weight * (1 + (reps + rir) / 30)
def adjust_tm(program: ProgramConfig, lift: str, tm: float, pct: int) -> float
    # round_to_step(tm * (100 + pct) / 100, step); pct=-10 is the "-10%" rule. Unclamped: the three proposal rules
    # below raise their own result to the bar (a derived proposal is never one that Accept would refuse with bad_tm).

def propose_calibration(program, position, lift: str, tm: float, top: TopSetResult) -> TmProposal | None
def propose_cycle_end(program, position, tms: Mapping[str, float]) -> list[TmProposal]
def propose_tm_test(program, position, tms: Mapping[str, float],
                    results: Mapping[str, TopSetResult]) -> list[TmProposal]
def derive_proposals(program, position, tms: Mapping[str, float],
                     results: Mapping[str, TopSetResult]) -> list[TmProposal]
    # position = position of the session just completed; tms = TMs in force for that session.
    # Concatenates calibration, cycle_end, tm_test_fail (in that order; lifts in program.lifts order).
```

Rules:
- **Calibration** (`reason="calibration"`): only if `lift in position.calibration_lifts`. If the ACTUAL `top.reps < min_reps` the proposal is `adjust_tm(..., fail_adjust_pct)`. Otherwise the user stopped with 2 reps in reserve, so `e1rm = weight * (1 + (reps + rir) / 30)` (RIR-adjusted Epley, `rir = 2`), `raw = e1rm * tm_pct_of_e1rm / 100`, `proposed = round_to_step(raw, step)`, then clamp to `[round_to_step(tm * (100 - clamp_pct)/100, step), floor_to_step(tm * (100 + clamp_pct)/100, step)]`: the low end is the same value the fail rule proposes (squat 240 -> 215), the high end rounds DOWN so a proposal never exceeds +10% (squat 240 -> 260, not 265). Then raise it to the bar (45 lb, on the lift's step grid; a -10% on a 47.5 TM would be 42.5, which Accept would refuse) and return `None` if `proposed == tm`. `detail = {weight, reps, rir, e1rm (2 dp), raw_tm (2 dp), lo, hi, clamped}`.
- **Cycle end** (`reason="cycle_end"`): if `position.is_block_end` and the scheme has `tm_bump`: one proposal per lift in `program.lifts` with `proposed = tms[lift] + lift.tm_increment` (also never below the bar). `detail = {block_key, increment}`.
- **TM test** (`reason="tm_test_fail"`): if `position.scheme_kind == "tm_test"`: for each lift in the session with a result that FAILED: `reps < scheme.test.top_min_reps`, OR (when the result carries `prescribed_weight`) the logged weight is lighter than the prescribed 100% weight. A lighter set never passes, whatever the reps; a heavier one is fine. A failed lift gets `adjust_tm(..., fail_adjust_pct)` raised to the bar, and nothing at all when that equals the TM (a lift already at the bar cannot go lower); passing lifts produce nothing. `detail = {weight, reps, min_reps, prescribed_weight, lighter_than_prescribed}`.
- **`top_set_results(prescription, logged, loaded=None)`**: `logged` is `{slot: (weight | None, reps)}`. The lift's top set is its last main set. A null or 0 weight falls back to the prescribed weight (the top set was done as shown). The prescribed weight is `loaded[slot]` (the plate plan's loaded weight, so an unloadable weight is judged against what the screen showed) or else the program's rounded weight, and is stored on the result as `prescribed_weight`.
- Deload block end, and any non-final session, produce nothing.

## 5. Chunk 2: plate engine (`app/plates.py`)

Pure functions. Everything is computed in `Fraction` and returned as floats.

```python
@dataclass(frozen=True)
class PlateInventory:
    bar: float
    counts: tuple[tuple[float, int], ...]         # (plate, total plates), any order; normalised internally
    avoid: frozenset[float] = frozenset()         # plates used only when they save changes (the 35s)
    @classmethod
    def from_pairs(cls, bar: float, counts: Mapping[float, int], avoid: Iterable[float] = ()) -> "PlateInventory"
    def pairs(self, plate: float) -> int          # counts // 2

Stack = tuple[tuple[float, int], ...]             # ((plate, count), ...) per side, biggest plate first

@dataclass(frozen=True)
class PlateSet:
    weight: float                                 # nominal prescribed weight
    exact: float | None = None                    # not None => adjustable warm-up (unrounded target)

@dataclass(frozen=True)
class PlateLoad:
    requested: float                              # PlateSet.weight
    weight: float                                 # what actually goes on the bar
    per_side: Stack
    delta: Stack                                  # NET per-side difference vs the previous set; counts signed (+ add, - remove); first set is vs the empty bar
    changes: int                                  # plate MOVES (removed + added under LIFO stacking), see 5.1; not |delta|
    flags: tuple[str, ...]                        # "adjusted", "unloadable", "avoided_plate"
    removed: Stack = ()                           # plates taken off the outside first (listed biggest first)
    added: Stack = ()                             # plates then put on; changes == plates in removed + plates in added

@dataclass(frozen=True)
class PlatePlan:
    loads: tuple[PlateLoad, ...]                  # same length and order as the input sets
    total_changes: int                            # loading moves: first load + transitions (sum of PlateLoad.changes); excludes the strip
    avoided_sets: int                             # sets whose stack uses an avoided plate (the 35s)
    total_deviation: float                        # sum |weight - requested| over all sets
    total_plates: int                             # sum of per-side plate counts over all sets
    strip_moves: int = 0                          # plates taken off to strip the bar after the last set (= plate count of the last stack)
    # property total_moves = total_changes + strip_moves (== 2 x plates added); cost = (total_moves, avoided_sets, total_deviation, total_plates)

def plan_plates(sets: Sequence[PlateSet], inventory: PlateInventory, *,
                step: float, max_adjust: float = 5.0) -> PlatePlan
def stack_for(weight: float, inventory: PlateInventory, *, allow_avoided: bool) -> Stack | None
def is_loadable(weight: float, inventory: PlateInventory) -> bool
def nearest_loadable(weight: float, inventory: PlateInventory) -> float     # ties go to the lower weight
def format_stack(stack: Stack) -> str                                        # "45 + 25 + 10"; empty -> "bar"
def transition_moves(old: Stack, new: Stack) -> int                         # LIFO moves between two per-side stacks (5.1)
```

### 5.1 Definitions

- Per-side target `p = (weight - bar) / 2`. Loading uses pairs: plate `d` can appear at most `count_d // 2` times per side. `weight` is loadable if some multiset of plates sums to `p` (the bar alone, `p = 0`, is loadable). With the real inventory every multiple of 2.5 from 45 to 557.5 is loadable.
- **Canonical stack** for `p`: among all feasible multisets, the one whose count vector is lexicographically largest when read from the biggest plate down (so 45s first, then 35s, then 25s, ...). `stack_for(..., allow_avoided=False)` excludes avoided plates from the multiset; `allow_avoided=True` allows all. Returns `None` if infeasible. The planner no longer limits itself to canonical stacks; they are only the public helper and the final tie-break order.
- **Candidate stacks** for a weight: EVERY multiset of the inventory's plate pairs whose sum is `p` (at most `floor(count / 2)` of each plate per side), for example 205 has `[45,25,10]`, `[45,35]`, `[45,25,5,5]`, `[45,25,5,2.5,2.5]` and so on where the pairs allow. A stack is the list of its plates sorted heaviest-first (innermost first).
- **Plate move** (spec-v2 "Plates", Edward 2026-11-25): plates stack last-in-first-out, heaviest innermost, so changing a plate means taking off everything outside it. The cost of a transition per side is `moves(old, new) = (len(old) - common) + (len(new) - common)`, where `common` is the length of the longest common prefix of the two heaviest-first stacks. `25+10 -> 25+25` costs 2; `25+10 -> 45+5` costs 4; `45+10 -> 45+25+10` costs 3 (the 10 comes off and goes back on). The first set is measured from the empty bar, so it costs `len(new)`. **The final strip IS counted:** each lift starts empty and ends stripped (Edward clears the bar between lifts to move the hooks), so total moves per lift = first load + transitions + `len(last stack)` = 2 x plates added. `PlatePlan.total_changes` is the loading part, `PlatePlan.strip_moves` the strip, `PlatePlan.total_moves` the sum (the DP objective). Only the plan total includes the strip; no `PlateLoad` field changes.
- `PlateLoad.changes` is that move count. `removed` and `added` list the plates actually taken off and put on (so `changes == plates in removed + plates in added`); `delta` stays the NET per-plate difference (a plate that comes off and goes back on shows as zero there), and `delta` of set i is still `per_side` of set i minus `per_side` of set i-1.

### 5.2 Algorithm

Input is the ordered weights for ONE lift for one session (bar set, warm-ups, work sets, supplemental sets; repeated equal weights are fine). Warm-ups (and the empty-bar set, as a fixed set) come first, so one pass covers the whole lift.

1. **Weight options per set.** A fixed set (`exact is None`) has exactly one option: its weight. If its weight is not loadable it is replaced by `nearest_loadable(weight)` (ties lower) and flagged `unloadable`. An adjustable set has options: its nominal weight plus every multiple of `step` in `[exact - max_adjust, exact + max_adjust]` that is `>= bar` and loadable. (`max_adjust = 0` leaves only the nominal.)
2. **Stack options.** Each weight option expands into ALL its loadable plate multisets (5.1), in biggest-first order (lexicographically largest count vector first); a stack's index in that order is the final tie-break key.
3. **Admissible transitions.** From the previous chosen weight `pw` (nominal `pn`) to a chosen weight `w` (nominal `n`): allowed iff `w > pw`, or (`w == n` and `pw == pn`). So adjustments never create a tie or a reversal (warm-ups stay strictly increasing), while a plain nominal sequence (even `205 -> 155`, or clamped equal weights) is always allowed. The first set has no predecessor.
4. **Cost** is a vector summed along the whole path and compared lexicographically:
   1. `total_moves`: total plate MOVES per side over the lift, strip included (5.1); the DP adds `len(stack)` of the last set to every path's cost before taking the minimum
   2. `avoided_sets`: number of sets using an avoided plate (so 35s are used only where they strictly reduce moves; spec: "use 35s only where they reduce plate changes")
   3. `total_deviation`: sum of `|chosen weight - nominal|` (adjustments only when they strictly save a move)
   4. `total_plates`: sum of stack sizes (fewest plates on the bar)
   5. then biggest-first: the sequence of stack indices (step 2) compared set by set, first set first.
5. Dynamic programming over (set, option, stack); backtrack the minimum. The final key makes the result deterministic, but equal optima can still be genuinely different plans (for example 145 as `25+25` or `45+5` in squat leader wave 1), so **tests assert cost totals, not tied plans**, except where the optimum is unique.
6. Flags per set: `adjusted` if chosen weight differs from the nominal on an adjustable set, `unloadable` as in step 1, `avoided_plate` if the stack uses an avoided plate.

The 35s rule and the within-5-lb rule are therefore the same mechanism: a costlier-in-the-tie-break option is only chosen when it strictly lowers total moves. Searching all multisets (instead of only the biggest-first stack) is what lets the planner find, for example, `[95, 145]` at 2 moves instead of 4.

### 5.3 What the glue does (chunk 3)

Per lift the payload carries `plate_changes` (whole-lift moves including the strip, = `plan.total_moves`) and `plate_strip_moves` (the strip part, = `plan.strip_moves`).

`services/payload.py` builds, per lift, `[PlateSet(bar)] + [PlateSet(w, exact=e) for warm-ups] + [PlateSet(w) for work sets] + [PlateSet(w) for supplemental sets]` in prescription order (the bar set is fixed; press and bench, which have no empty-bar set, simply start at the first warm-up), calls `plan_plates(..., step=lift.step, max_adjust=program.warmups.max_adjust)`, and writes the loaded `weight` (not the nominal) into the payload while keeping `nominal_weight`. Each set also carries `label`: `null` or `{"kind": "amrap" | "range", "text": ..., "long_text": ...}` (section 4.4 step 6), e.g. `{"kind": "amrap", "text": "AMRAP @ 2 RIR", "long_text": "As many reps as possible, stop with 2 reps in reserve"}` on the calibration set and Anchor "+" sets, and `{"kind": "range", "text": "3-5 reps", ...}` on the TM-test 100% set. Clients show `text` and reveal `long_text` on tap.

## 6. Chunk 3: data and sync

### 6.1 `db.py`, `settings.py`

```python
def get_db_path() -> Path                          # $EZGYM_DB_PATH or ./data/ezgym.db (parent dir created)
def connect(path: str | os.PathLike | None = None) -> sqlite3.Connection
    # sqlite3.connect(path, check_same_thread=False, isolation_level=None)  # we issue BEGIN IMMEDIATE ourselves
    # row_factory = sqlite3.Row; PRAGMA foreign_keys = ON; journal_mode = WAL; busy_timeout = 5000
def init_db(conn: sqlite3.Connection, program: ProgramConfig, *, now: datetime) -> None
    # if PRAGMA user_version == 0: executescript(schema.sql); then, if tm_history is empty, insert one
    # ('initial', effective_from_seq 0) row per lift from program.starting_tms. Idempotent.
def get_conn() -> Iterator[sqlite3.Connection]     # FastAPI dependency: one connection per request, closed in finally
```

`check_same_thread=False` is required: FastAPI runs sync dependencies and endpoints on different threadpool threads, but a connection is still used by exactly one request. Write paths use `BEGIN IMMEDIATE ... COMMIT` (rollback on any exception) so concurrent replays serialise.

`main.create_app(*, program_path=None, db_path=None, clock=None)`: lifespan loads the program once into `app.state.program`, opens a connection to run `init_db`, sets `app.state.clock`. Dependencies `get_program(request)` and `get_clock(request)` read from `app.state`. Tests build the app with a tmp DB and a fixed clock.

### 6.2 Schema

The full DDL is in `api/app/schema.sql` (already written and syntax-checked by `tests/test_skeleton.py`). Summary and invariants:

| Table | Purpose | Key constraints |
|---|---|---|
| `client_writes` | one row per accepted client write: `client_uuid` PK, `kind` (`session`/`tm_decision`), `status_code`, `response_json`, `received_at` | replay returns the stored body |
| `sessions` | one row per completed session: `client_uuid` UNIQUE, `seq` UNIQUE, `session_key`, `macro_cycle`, `block_key`, `wave`, `performed_at`, `received_at`, `minimum`, `note` | position columns are derived server-side |
| `set_logs` | one row per logged set: `session_id` FK cascade, `slot`, `exercise`, `kind` (incl. `accessory`), `n`, `ord`, `pct`, `tm`, `prescribed_weight`, `weight`, `reps`, `amrap`, `calibration` | UNIQUE(`session_id`,`slot`) |
| `tm_proposals` | derived suggestions: `lift`, `current_tm`, `proposed_tm`, `reason`, `trigger_seq`, `detail_json`, `status` (`pending`/`accepted`/`held`/`superseded`), `created_at`, `decided_at` | UNIQUE(`lift`,`reason`,`trigger_seq`) |
| `tm_history` | append-only TMs with dates: `lift`, `tm`, `effective_from_seq`, `set_at`, `source` (`initial`/`accepted`/`manual`), `proposal_id` | index on (`lift`,`effective_from_seq`,`id`) |

Invariants:
- Program position = `position_for(program, COUNT(sessions))`. `sessions.seq` values are always exactly `0..n-1`; there is no edit or delete of sessions in sprint 1.
- TM in force for a session at `seq` = the latest `tm_history` row for the lift with `effective_from_seq <= seq` (ties by highest `id`). Accepting a proposal inserts a row with `effective_from_seq = COUNT(sessions)` at that moment (applies to the next session and later, never rewrites history).
- At most one `pending` proposal per lift: inserting a new proposal first sets that lift's pending ones to `superseded`.
- Derived data (position, proposals, TM history) is a function of logs plus TM decisions; the client never sends position or proposals.
- A session counts as done even with `minimum = 1`. Only main-set slots are required for derivation (the calibration set and the TM-test top set are main sets).

### 6.3 Service signatures

```python
# services/state.py
def completed_count(conn) -> int
def current_tms(conn, program, *, as_of_seq: int | None = None) -> dict[str, float]   # None = in force for the next session
def tm_history(conn, lift: str | None = None) -> list[dict]
def program_state(conn, program, *, now) -> dict                                       # body of GET /program

# services/payload.py
def build_next_session(conn, program, *, now) -> dict                                  # body of GET /sessions/next

# services/sessions.py
class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra): ...

@dataclass(frozen=True)
class Outcome:
    status_code: int
    body: dict

def log_session(conn, program, data: "SessionLogIn", *, now: datetime) -> Outcome

# services/proposals.py
def list_proposals(conn, status: str = "pending") -> list[dict]                        # "pending" | "accepted" | "held" | "superseded" | "all"
def decide_proposal(conn, program, proposal_id: int, data: "DecisionIn", *, now: datetime) -> Outcome
```

`log_session` algorithm (one `BEGIN IMMEDIATE` transaction):
1. If `client_writes` has `data.client_uuid` for kind `session`: return its stored body with `duplicate: true` and status 200. (A uuid used for a different kind is a 409 `uuid_reuse`.)
2. `next_seq = completed_count`; `seq = data.seq if given else next_seq`. `seq < next_seq` -> 409 `seq_conflict` (that position is already logged under another uuid); `seq > next_seq` -> 409 `seq_gap` with `expected_seq`.
3. `data.session_key` must be in `program.session_order`, else 422 `unknown_session_key` (permanent, with `session_keys`; such a key can never become due, so it is checked before `seq`, whether or not `seq` was sent). Then `position = position_for(program, seq)`; `data.session_key` must equal `position.session_key`, else: if `data.seq` was omitted, 409 `session_not_due` (retryable, with `expected_seq` and `expected_session_key`: with `seq` omitted a wrong key is indistinguishable from a session that is simply early); if `seq` was given, 422 `session_mismatch` (the client contradicted itself).
4. `tms = current_tms(conn, program, as_of_seq=seq)`; `prescription = prescribe_session(...)`.
5. Every `data.sets[].slot` must be in `prescription.all_slots()` (accessory slot index in `1..sets`) else 422 `unknown_slot`; duplicate slots in one request -> 422 `duplicate_slot`. Missing slots are fine (unlogged sets); skipped sets are simply absent.
6. Insert `sessions`, then `set_logs` (derive `exercise`, `kind`, `n`, `ord`, `pct`, `tm`, `amrap`, `calibration` from the prescription; `weight`, `reps`, `prescribed_weight` from the client).
7. `results = top_set_results(prescription, logged, loaded)` where `logged` maps each COUNTED slot to `(weight, reps)` (a null or 0 weight is passed through and falls back to the prescribed weight, section 4.5) and `loaded` is the plate plan's weight for the top slots. Counted slots: every non-accessory set, or on a `minimum` session only the main (work and "+") sets; all sets are stored regardless. A lift whose last main set (the flagged calibration set, the 100% TM-test set) was not logged is omitted and gets no proposal: never substitute an earlier set. `new = derive_proposals(program, position, tms, results)`; for each: supersede that lift's pending proposals, then `INSERT OR IGNORE` the proposal.
8. Build the response body, insert `client_writes` with status 201, `COMMIT`. Return 201.

`decide_proposal` (one `BEGIN IMMEDIATE`): replay check on `client_uuid` (kind `tm_decision`); 404 `proposal_not_found`; if the proposal is not `pending`: same decision already recorded -> 200 with `duplicate: true` and no change, otherwise 409 `already_decided` (including `superseded`). `accept`: `tm = data.tm if given else proposed_tm`, validate it is positive, a multiple of the lift's step and at least the bar (422 `bad_tm`); a manual `tm` (one that differs from the proposal) more than 25% above or below the TM in force needs `confirm: true`, else 422 `tm_needs_confirm` (`current_tm`, `requested_tm`, `max_deviation_pct`; nothing is recorded, so a retry with `confirm` may reuse the uuid), insert `tm_history(source='accepted'` or `'manual'` when overridden`)`, set status `accepted`. `hold`: status `held`, `tm_history` untouched. Record `client_writes`, commit, 200.

### 6.4 REST endpoints (all under `/api/v2`)

Errors are `{"detail": {"code": "...", "message": "...", ...extra}}` with the status named. Request bodies are validated by pydantic (422 on shape errors). `client_uuid` is a UUID string (stored lower-case canonical).

| Method and path | Purpose |
|---|---|
| `GET /health` | liveness + DB check |
| `GET /program` | program state: position, TMs, pending proposals, block layout, recent sessions |
| `GET /sessions/next` | the full prescription (weights + plate plans + accessories) for the next session, one JSON payload |
| `POST /sessions` | log a completed session, idempotent |
| `GET /tm-proposals?status=pending` | list proposals (`pending` default, or `accepted`, `held`, `superseded`, `all`) |
| `POST /tm-proposals/{id}/decision` | Accept or Hold a proposal, idempotent |
| `GET /tm-history?lift=` | TM history with dates (lift optional) |

**GET /health** -> 200 `{"status":"ok","service":"ezgym","api":2,"schema":1,"program":"newborn_531"}`; 503 `{"status":"error"}` if `SELECT 1` fails.

**GET /program** -> 200:
```json
{
  "program": {"id": "newborn_531", "name": "...", "units": "lb"},
  "completed_sessions": 0,
  "position": {"seq": 0, "session_key": "A", "macro_cycle": 0, "block_key": "leader_1", "block_name": "Leader 1",
               "scheme_key": "leader", "scheme_label": "5's PRO", "scheme_kind": "leader",
               "wave": 0, "wave_number": 1, "waves_in_block": 3, "macro_wave": 0,
               "is_wave_end": false, "is_block_end": false, "calibration_lifts": ["squat", "bench"]},
  "tms": {"squat": {"tm": 240.0, "effective_from_seq": 0, "set_at": "2026-11-26T00:00:00Z", "source": "initial"}},
  "pending_proposals": [ {proposal} ],
  "blocks": [{"key": "leader_1", "name": "Leader 1", "scheme": "leader", "waves": 3, "first_seq": 0, "last_seq": 5}],
  "recent_sessions": [{"seq": 0, "session_key": "A", "block_key": "leader_1", "wave": 0, "performed_at": "...", "minimum": false}]
}
```
`blocks[].first_seq/last_seq` are within the current macro cycle. `recent_sessions` is the last 10, newest first.

**GET /sessions/next** -> 200 (this is what the offline client caches; it is complete without further requests):
```json
{
  "program_id": "newborn_531", "units": "lb", "generated_at": "2026-11-26T18:00:00Z",
  "seq": 0, "session_key": "A", "title": "Session A",
  "block": {"key": "leader_1", "name": "Leader 1", "scheme": "leader", "label": "5's PRO",
            "wave": 0, "wave_number": 1, "waves_in_block": 3, "macro_cycle": 0, "kind": "leader"},
  "tms": {"squat": 240.0, "bench": 180.0},
  "pending_proposal_count": 0,
  "plates": {"bar": 45.0, "inventory": [{"plate": 45.0, "count": 6}]},
  "lifts": [{
    "lift": "squat", "name": "Squat", "tm": 240.0, "step": 5.0,
    "sets": [{
      "slot": "squat:work:3", "kind": "work", "n": 3, "pct": 85, "reps": 5, "reps_max": null,
      "weight": 205.0, "nominal_weight": 205.0, "exact_weight": 204.0,
      "amrap": false, "calibration": true, "main": true,
      "label": {"kind": "amrap", "text": "AMRAP @ 2 RIR",
                "long_text": "As many reps as possible, stop with 2 reps in reserve"},
      "plates": {"per_side": [{"plate": 45.0, "count": 1}, {"plate": 35.0, "count": 1}],
                 "delta": [{"plate": 35.0, "count": 1}, {"plate": 10.0, "count": -2}, {"plate": 2.5, "count": -1}],
                 "removed": [{"plate": 10.0, "count": 2}, {"plate": 2.5, "count": 1}],
                 "added": [{"plate": 35.0, "count": 1}],
                 "changes": 4, "flags": ["avoided_plate"], "text": "45 + 35"}
    }]
  }],
  "accessories": [{
    "key": "face_pull", "name": "Pulley face pull", "sets": 5, "reps": 12, "reps_max": 15, "per_side": false,
    "equipment": "pulley", "equipment_note": "", "alternatives": [],
    "pairs_with": {"lift": "squat", "kind": "supplemental"},
    "slots": ["face_pull:1", "face_pull:2", "face_pull:3", "face_pull:4", "face_pull:5"]
  }]
}
```
`weight` is the loaded weight (equals `nominal_weight` unless the plate engine moved a warm-up or flagged an unloadable weight). The client echoes `weight` back as `prescribed_weight` when logging. In `plates`, `changes` is the number of plate moves from the previous set (LIFO, section 5.1), `removed` and `added` are the plates to take off (outside first) and then put on, and `delta` is only the net per-plate difference.

**POST /sessions** body:
```json
{
  "client_uuid": "2f0c1c7e-6c1e-4d0b-9b0e-3d8b5a1f7a10",
  "seq": 0, "session_key": "A",
  "performed_at": "2026-11-26T18:02:11Z",
  "minimum": false, "note": null,
  "sets": [
    {"slot": "squat:work:3", "prescribed_weight": 205.0, "weight": 205.0, "reps": 8},
    {"slot": "face_pull:1", "weight": null, "reps": 14}
  ]
}
```
`seq` is optional (omitted = next). `weight` is nullable (accessories and bodyweight; on a main-lift top set a null or 0 weight means "as prescribed" for derivation, while the log keeps what was sent). `minimum: true` stores every set sent but only the main sets count toward derivation. Limits: at most 200 sets, `reps` 0..200, `weight` 0..1500. Responses:
- 201 first time, 200 on replay (same body plus `duplicate: true`):
```json
{"duplicate": false,
 "session": {"id": 1, "seq": 0, "session_key": "A", "client_uuid": "...", "performed_at": "...", "minimum": false, "sets_logged": 2, "sets_counted": 2},
 "new_proposals": [ {proposal} ],
 "next": {"seq": 1, "session_key": "B"}}
```
- 409 `seq_conflict` / `seq_gap` (with `expected_seq`) / `session_not_due` (with `expected_seq`, `expected_session_key`) / `uuid_reuse`, 422 `unknown_session_key` / `session_mismatch` / `unknown_slot` / `duplicate_slot`; 422 also for `performed_at` outside the years 1970..2999 (UTC).
- **Client protocol for offline queues.** Always send `seq` (the server does not enforce it; see the hazard below) (the `seq` of the payload the session was prescribed from); then a future session is `seq_gap` and an already-logged position is `seq_conflict`. The retryable 409s (`seq_gap`, `session_not_due`) mean "not yet": keep the item and its `client_uuid` in the queue, deliver the sessions before it first (or `GET /sessions/next` and compare `seq`), and resend the identical body; nothing was recorded and the uuid is not burnt. `seq_conflict` (that position is taken by another uuid) and 422s are permanent: surface them, do not retry. A client that omits `seq` and gets `session_not_due` must treat it as retryable, never as an error; a 200 `duplicate` means it already landed. `unknown_session_key` is permanent (the key is not in the program).
  **Hazard of omitting `seq`:** a stale seq-less POST whose key happens to match a later due session is logged as that session. Example: device two re-sends an A after A (seq 0) already landed under another uuid; it gets 409 now, but once B lands the same body is accepted as seq 2, with its old `performed_at` and sets, against a different prescription. That is why clients must always send `seq`; the server leaves it optional so a hand-written request (curl) can log the next session.
- A replay returns the stored body verbatim: `new_proposals[].status` is as of the original write and may be stale (accepted, held or superseded since). A client must re-GET `/tm-proposals` rather than render proposal status from a replay.

**Proposal object** (everywhere): `{"id": 1, "lift": "squat", "current_tm": 240.0, "proposed_tm": 220.0, "reason": "calibration", "trigger_seq": 0, "detail": {...}, "status": "pending", "created_at": "...", "decided_at": null}`.

**GET /tm-proposals** -> `{"proposals": [ {proposal}, ... ]}` ordered by `id`.

**POST /tm-proposals/{id}/decision** (`id` is bounded 1..2^63-1, else 422) body `{"client_uuid": "...", "decision": "accept" | "hold", "tm": null | 217.5, "confirm": false}` -> 200 `{"duplicate": false, "proposal": {proposal}, "tm_applied": 220.0 | null}`. A manual `tm` must be a multiple of the lift's step and at least the 45 lb bar (else 422 `bad_tm`, `confirm` cannot override it); if it is more than 25% above or below the TM in force it also needs `"confirm": true`, else 422 `tm_needs_confirm` with `current_tm`, `requested_tm`, `max_deviation_pct`. Errors: 404 `proposal_not_found`, 409 `already_decided`, 422 `bad_tm` / `tm_needs_confirm`.

**GET /tm-history** -> `{"history": [{"id": 1, "lift": "squat", "tm": 240.0, "effective_from_seq": 0, "set_at": "...", "source": "initial", "proposal_id": null}]}` ordered by `id`.

## 7. Test plan and expected values

All numbers below were derived by hand from the spec with exact arithmetic (round half up) and cross-checked with a throwaway script; none come from the engines themselves.

### 7.1 Chunk 1 (program engine)

**Rounding (`test_rounding.py`)**

| value | step | floor | expected | why |
|---|---|---|---|---|
| 156 | 5 | 0 | 155 | 31.2 steps |
| 204 | 5 | 0 | 205 | 40.8 |
| 157.5 | 5 | 0 | 160 | tie, up |
| 62.5 | 5 | 0 | 65 | tie 12.5, up (banker's gives 60) |
| 117 | 2.5 | 0 | 117.5 | 46.8 |
| 68.25 | 2.5 | 0 | 67.5 | 27.3 |
| 78.75 | 2.5 | 0 | 80 | tie 31.5, up |
| 42 | 2.5 | 45 | 45 | bar floor |
| 292.5 | 5 | 0 | 295 | tie 58.5, up |

**Position (`test_position.py`, shipped program)**

| seq | session | macro_cycle | block | wave (0-based) | is_wave_end | is_block_end | calibration_lifts |
|---|---|---|---|---|---|---|---|
| 0 | A | 0 | leader_1 | 0 | no | no | squat, bench |
| 1 | B | 0 | leader_1 | 0 | yes | no | deadlift, press |
| 2 | A | 0 | leader_1 | 1 | no | no | none |
| 5 | B | 0 | leader_1 | 2 | yes | yes | none |
| 6 | A | 0 | leader_2 | 0 | no | no | none |
| 11 | B | 0 | leader_2 | 2 | yes | yes | none |
| 12 | A | 0 | deload | 0 | no | no | none |
| 13 | B | 0 | deload | 0 | yes | yes | none |
| 14 | A | 0 | anchor | 0 | no | no | none |
| 19 | B | 0 | anchor | 2 | yes | yes | none |
| 20 | A | 0 | tm_test | 0 | no | no | none |
| 21 | B | 0 | tm_test | 0 | yes | yes | none |
| 22 | A | 1 | leader_1 | 0 | no | no | none (seq >= 2) |

Also: `position_after` with `{0,1,2}` equals `position_for(3)`; `{0,2}` raises `ValueError`; `waves_per_macro == 11`, `sessions_per_macro == 22`.

**Work weights (`test_prescription.py`)**. TMs: squat 240 (step 5), bench 180 (step 2.5), deadlift 315 (step 5), press 105 (step 2.5).

| Lift, block, wave | Work sets (weight x reps) | Supplemental |
|---|---|---|
| Squat leader wave 1 | 155x5, 180x5, 205x5 | 5x5 at 155 |
| Squat leader wave 2 | 170x5, 190x5, 215x5 | 5x5 at 170 |
| Squat leader wave 3 | 180x5, 205x5, 230x5 | 5x5 at 180 |
| Bench leader wave 1 | 117.5x5, 135x5, 152.5x5 | 5x5 at 117.5 |
| Bench leader wave 2 | 125x5, 145x5, 162.5x5 | 5x5 at 125 |
| Bench leader wave 3 | 135x5, 152.5x5, 170x5 | 5x5 at 135 |
| Deadlift leader wave 1 | 205x5, 235x5, 270x5 | 5x5 at 205 |
| Deadlift leader wave 2 | 220x5, 250x5, 285x5 | 5x5 at 220 |
| Deadlift leader wave 3 | 235x5, 270x5, 300x5 | 5x5 at 235 |
| Press leader wave 1 | 67.5x5, 80x5, 90x5 | 5x5 at 67.5 |
| Press leader wave 2 | 72.5x5, 85x5, 95x5 | 5x5 at 72.5 |
| Press leader wave 3 | 80x5, 90x5, 100x5 | 5x5 at 80 |
| Squat anchor wave 1 | 155x5, 180x5, 205x5+ (amrap) | 3x5 at 155 |
| Squat anchor wave 2 | 170x3, 190x3, 215x3+ | 3x5 at 170 |
| Squat anchor wave 3 | 180x5, 205x3, 230x1+ | 3x5 at 180 |
| Bench anchor wave 2 | 125x3, 145x3, 162.5x3+ | 3x5 at 125 |
| Deadlift anchor wave 3 | 235x5, 270x3, 300x1+ | 3x5 at 235 |
| Squat deload | 170x5, 190x3-5, 215x1, 240x1 | none |
| Bench deload | 125x5, 145x3-5, 162.5x1, 180x1 | none |
| Press deload | 72.5x5, 85x3-5, 95x1, 105x1 | none |
| Squat TM test | 170x5, 190x5, 215x5, 240x3-5 | none |
| Deadlift TM test | 220x5, 250x5, 285x5, 315x3-5 | none |

Warm-ups, identical in every block (`reps` 5, 5, 3):
- Squat: empty bar 45x5 first, then 95 / 120 / 145 (exact 96 / 120 / 144).
- Bench: 72.5 / 90 / 107.5 (exact 72 / 90 / 108), no bar set.
- Deadlift: 45x5, then 125 / 160 / 190 (exact 126 / 157.5 / 189; 157.5 is a half-up tie).
- Press: 45 / 52.5 / 62.5 (exact 42 / 52.5 / 63; first clamped up to the bar).

Structure assertions: Squat leader wave 1 yields slots in this order: `squat:bar:1`, `squat:warmup:1..3`, `squat:work:1..3`, `squat:supplemental:1..5` (12 sets); anchor wave 1 slots end `squat:work:1`, `squat:work:2`, `squat:amrap:1`, then 3 supplemental; `squat:amrap:1.amrap` is true; with `position_for(0)` `squat:work:3.calibration` and `bench:work:3.calibration` are true and nothing else is; at `position_for(2)` none are. Session A lifts are `[squat, bench]`, session B `[deadlift, press]`; accessories: A = face_pull 5x12-15, one_arm_row 5x10-12 per_side, lateral_raise 3x15-20; B = curl 5x10-12, chin_up 5x5-10 with alternative "One-arm pulley pulldown", triceps_pushdown 3x15-20; accessory prescriptions carry no weight field. After TM bumps (squat 250): wave 1 is 165 / 190 / 215, warm-ups 100 / 125 / 150. Later in the macro (squat 270, bench 200, deadlift 355, press 125) the TM-test sets are squat 190/215/245/270, bench 140/160/180/200, deadlift 250/285/320/355, press 87.5/100/112.5/125.

**Calibration (`test_progression.py`)**. The e1RM counts reps + 2 (RIR-adjusted Epley). Clamp window per lift step = `[round(0.9 TM), floor(1.1 TM)]`.

| Lift (TM) | 85% set weight x reps | e1RM (reps + 2) | raw TM (85%) | rounded | window | proposed |
|---|---|---|---|---|---|---|
| Squat (240) | 205 x 5 | 252.83 | 214.91 | 215 | 215-260 | 215 |
| Squat (240) | 205 x 8 | 273.33 | 232.33 | 230 | 215-260 | 230 |
| Squat (240) | 205 x 9 | 280.17 | 238.14 | 240 | 215-260 | none (equals the TM: hold) |
| Squat (240) | 205 x 10 | 287.00 | 243.95 | 245 | 215-260 | 245 |
| Squat (240) | 205 x 12 | 300.67 | 255.57 | 255 | 215-260 | 255 |
| Squat (240) | 205 x 14 | 314.33 | 267.18 | 265 | 215-260 | 260 (capped: +10% = 264, floored to the grid) |
| Squat (240) | 205 x 20 | 355.33 | 302.03 | 300 | 215-260 | 260 (capped) |
| Squat (240) | 205 x 4 | n/a | n/a | n/a | n/a | 215 (fewer than 5 actual reps: -10% of 240 = 216, rounded) |
| Bench (180) | 152.5 x 8 | 203.33 | 172.83 | 172.5 | 162.5-197.5 | 172.5 |
| Bench (180) | 152.5 x 9 | 208.42 | 177.16 | 177.5 | 162.5-197.5 | 177.5 |
| Bench (180) | 152.5 x 10 | 213.50 | 181.48 | 182.5 | 162.5-197.5 | 182.5 |
| Bench (180) | 152.5 x 5 | 188.08 | 159.87 | 160 | 162.5-197.5 | 162.5 (clamped up) |
| Bench (180) | 152.5 x 4 | n/a | n/a | n/a | n/a | 162.5 (-10% of 180 = 162, rounded to 162.5) |
| Deadlift (315) | 270 x 5 | 333.00 | 283.05 | 285 | 285-345 | 285 |
| Deadlift (315) | 270 x 6 | 342.00 | 290.70 | 290 | 285-345 | 290 |
| Deadlift (315) | 270 x 10 | 378.00 | 321.30 | 320 | 285-345 | 320 |
| Press (105) | 90 x 7 | 117.00 | 99.45 | 100 | 95-115 | 100 |
| Press (105) | 90 x 9 | 123.00 | 104.55 | 105 | 95-115 | none (equals the TM) |

Also: `propose_calibration` returns `None` outside `calibration_lifts` (e.g. position seq 2); returns `None` when the proposal equals the current TM; `epley_e1rm(205, 8) == 259.666...` and `epley_e1rm(205, 8, rir=2) == 273.333...`. TM test (`test_progression.py`, `test_rules_v2.py`): a top set lighter than the prescribed 100% weight fails with any rep count (squat TM 240, 235 x 5 -> 215), prescribed weight with 3 reps passes, heavier passes, prescribed weight with 2 reps fails; a null top-set weight counts as the prescribed weight.

**Cycle end**: at `position_for(5)`, `position_for(11)`, `position_for(19)` with TMs 240/180/315/105: proposals squat 250, bench 185, deadlift 325, press 110 (increments +10/+5/+10/+5), `reason == "cycle_end"`, `trigger_seq` equal to the seq. No proposals at seq 12 or 13 (deload), at seq 21 with enough reps, or at any non-block-end seq (e.g. 4).

**TM test fails** at `position_for(21)` (results at the prescribed weight): results with reps 2 give: squat TM 250 -> 225, bench 185 -> 167.5, deadlift 325 -> 295 (292.5 ties up), press 110 -> 100. Reps 3 (equal to the minimum) or more give no proposal for that lift. A lift with no result gives none.

### 7.2 Chunk 2 (plate engine), real inventory

Inventory: bar 45; 45x6, 35x2, 25x4, 10x4, 5x4, 2.5x4, 1.25x2 (pairs 3, 1, 2, 2, 2, 2, 1); avoid = {35}. Maximum per side 256.25 lb (max total 557.5).

**Canonical stacks per side** (`stack_for`, no avoided plates / with avoided plates allowed):

| Weight | Per side | Default stack | With 35s allowed |
|---|---|---|---|
| 45 | 0 | bar only | same |
| 135 | 45 | 45 | same |
| 155 | 55 | 45, 10 | same |
| 180 | 67.5 | 45, 10, 10, 2.5 | same |
| 205 | 80 | 45, 25, 10 | 45, 35 |
| 225 | 90 | 45, 45 | same |
| 315 | 135 | 45, 45, 45 | same |
| 125 | 40 | 25, 10, 5 | 35, 5 |
| 117.5 | 36.25 | 25, 10, 1.25 | 35, 1.25 |
| 62.5 | 8.75 | 5, 2.5, 1.25 | same |
| 557.5 | 256.25 | `None` (infeasible without 35s) | 45x3, 35, 25x2, 10x2, 5x2, 2.5x2, 1.25 |

**Loadability and flags**: 47.5 loadable (per side 1.25); 46 -> nearest loadable 45 flagged `unloadable` (1 away vs 1.5); 101.25 (tie between 100 and 102.5) -> 100; 40 -> 45; 560 -> 557.5. With a custom inventory of only 45x2 (bar 45, loadable weights 45 and 135): request 100 -> 135 (35 away vs 55), request 90 -> 45 (tie, lower), both flagged.

**Fixed sequences** (all sets non-adjustable; `changes` are LIFO plate moves, section 5.1; every value below was also recomputed with a standalone brute-force script, `itertools` over all multisets plus a plain Viterbi, not with the planner):
1. `[155, 180, 205]`: stacks `[45,10]`, `[45,10,10,2.5]`, `[45,35]`; removed `-`, `-`, `10 10 2.5`; added `45 10`, `10 2.5`, `35`; `changes` 2, 2, 4; `total_changes == 8`, `avoided_sets == 1`. `45+25+10` for the 205 would cost 5, so the 35 stack wins. Net `delta`s: `+45 +10`, `+10 +2.5`, `+35 -10 -10 -2.5`.
2. `[117.5]` alone: `[35, 1.25]`, `changes == 2` (2 plates beats 3), flag `avoided_plate`, `avoided_sets == 1`; `strip_moves == 2`, `total_moves == 4`.
3. `[135, 117.5]`: `[45]` then `[35, 1.25]`; moves 1 and 3; `total_changes == 4`, `strip_moves == 2`, `total_moves == 6`, `avoided_sets == 1` (the default stack `[25,10,1.25]` would cost 4 for the second set and 3 to strip: 8 in all).
4. `[95, 117.5]`: `[25]` then `[25,10,1.25]`; moves 1 and 2; `total_changes == 3`, `strip_moves == 3`, `total_moves == 6`, `avoided_sets == 0` (the 35 variant also totals 6, 1 + 3 + strip 2, so the tie-break keeps the 35 off).
5. `[155, 155, 155]`: moves 2, 0, 0; `total_changes == 2`, `strip_moves == 2`, `total_moves == 4`.
6. `[155]` alone: 2 to load + 2 to strip = `total_moves == 4`; `[155, 45]`: 4 (stripping to the bar mid-lift counts, and the lift already ends on the bar so the final strip is 0).
6b. The strip changes plans: `[172.5, 270, 287.5]` loads `[45,10,5,2.5,1.25]`, `[45,45,10,10,2.5]`, `[45,45,25,5,1.25]` for 5 + 8 + 6 = 19 loading moves + 5 strip = 24; the stacks that minimise loading alone (starting `35+25+2.5+1.25`) cost 26 once stripped.
7. Spec examples (`transition_moves`): `25+10 -> 25+25 == 2`, `25+10 -> 45+5 == 4`, `45+10 -> 45+25+10 == 3`. With an inventory without 35s, `[115, 145]` loads `[25,10]` then `[25,25]` (removed `10`, added `25`), not `[45,5]`; `total_changes == 4`, `total_moves == 6`.
8. Global minimum: for `[80, 90, 137.5]`, `[95, 145]`, `[115, 145, 175]` and `[100, 145]` the planner equals a brute-force minimum over every multiset; for `[95, 145]` that is 4 with the strip (`25` then `25+25`: 1 + 1 + 2) where the biggest-first stacks `25`, `45+5` cost 6 (1 + 3 + 2).
9. Tie-breaks: `[145]` alone loads `[45,5]` rather than `[25,25]` (same moves and plates, biggest-first wins).

**Adjustable warm-up** (step 5, `max_adjust` 5): `[PlateSet(45), PlateSet(100, exact=99), PlateSet(135)]` -> loaded weights `[45, 95, 135]`, stacks `[]`, `[25]`, `[45]`; net deltas none, `+25`, `-25 +45`; moves 0, 1, 2; `total_changes == 3`, `strip_moves == 1`, `total_moves == 4` (the nominal path 45, 100, 135 costs 5 + 1 = 6), `total_deviation == 5`, flags `adjusted` on the middle set. With `max_adjust=0` the result is `[45, 100, 135]` with `total_changes == 5`, `total_moves == 6`. A plan never produces non-increasing adjusted weights (property test: for random warm-up sequences the adjusted weights are strictly increasing and each within `max_adjust` of `exact`).

**Full sessions** (inputs from the section 7.1 prescriptions; warm-ups adjustable, everything else fixed; `max_adjust` 5). Squat leader wave 1 has two tied optima (145 as `25+25` or `45+5`), deadlift leader wave 1 a unique one:

- Squat TM 240, leader wave 1, sets `[45, 95*, 120*, 145*, 155, 180, 205, 155 x5]` (`*` = adjustable, exact 96 / 120 / 144):
  loaded weights `[45, 95, 115, 145, 155, 180, 205, 155x5]`; cost `total_moves == 18` (`total_changes == 16` loading + `strip_moves == 2` for the last `45+10`), `avoided_sets == 1` (the 205 as `45+35`), `total_deviation == 5` (only 120 moved to 115), `total_plates == 23`. The planner's deterministic pick: stacks `[]`, `[25]`, `[25,10]`, `[45,5]`, `[45,10]`, `[45,10,10,2.5]`, `[45,35]`, `[45,10]` x5; per-set moves `0, 1, 1, 4, 2, 2, 4, 2, 0, 0, 0, 0`. The same session with no adjusting costs 20 (18 loading + 2 strip).
- Deadlift TM 315, leader wave 1, sets `[45, 125*, 160*, 190*, 205, 235, 270, 205 x5]` (exact 126 / 157.5 / 189):
  loaded weights `[45, 125, 155, 185, 205, 235, 270, 205x5]`; stacks `[]`, `[35,5]`, `[45,10]`, `[45,25]`, `[45,25,10]`, `[45,25,25]`, `[45,25,25,10,5,2.5]`, `[45,25,10]` x5; per-set moves `0, 2, 4, 2, 1, 2, 3, 5, 0, 0, 0, 0`; `total_moves == 22` (`total_changes == 19` + `strip_moves == 3` for the last `45+25+10`), `avoided_sets == 1`, `total_deviation == 10`, `total_plates == 33`. Without adjusting it costs 26 (23 + 3).

Cost vectors for the remaining sessions (`total_moves` including the strip, `avoided_sets, total_deviation, total_plates`; assert these, not the stacks, because most optima are not unique):

| Lift | Session | Cost vector |
|---|---|---|
| Squat | leader wave 1 | 18, 1, 5, 23 |
| Squat | anchor wave 3 (warm-ups, 180/205/230, 3x5 at 180) | 26, 1, 5, 26 |
| Squat | deload and TM test (same weights) | 22, 4, 5, 20 |
| Bench | leader wave 1 (no bar set) | 22, 0, 10, 32 |
| Bench | anchor wave 3 (135/152.5/170, 3x5 at 135) | 22, 0, 10, 17 |
| Bench | deload and TM test | 26, 0, 10, 18 |
| Deadlift | leader wave 1 | 22, 1, 10, 33 |
| Deadlift | anchor wave 3 (235/270/300, 3x5 at 235) | 26, 1, 10, 32 |
| Deadlift | deload and TM test | 28, 1, 10, 22 |
| Press | leader wave 1 (no bar set) | 16, 0, 5, 20 |
| Press | anchor wave 3 (80/90/100, 3x5 at 80) | 20, 0, 5, 21 |
| Press | deload and TM test | 14, 0, 5, 10 |

Before and after (plate moves per lift summed over the 11 sessions of one macro cycle at the starting TMs, 22 sessions in all). Before (final strip free, optimum under that rule): squat 199, bench 225, deadlift 260, press 152; total 836. After (strip counted, optimum under the new rule): squat 236, bench 256, deadlift 296, press 184; total 972 (the +136 is the strip: the old plans end with 136 plates to strip over the cycle). The old plans re-costed with their strip also come to 236 / 256 / 296 / 184, so at the starting TMs the new objective picks different stacks in 4 of the 44 lift-sessions (the new plans carry 130 plates to strip and pay 6 more moves loading) but leaves the cycle totals unchanged; at other weights it can also lower the total (see 6b). All figures come from a standalone brute-force script (`itertools` over every loadable multiset plus a plain Viterbi with the strip in the terminal cost) that imports nothing from `app`, and every one of the 44 lift-sessions agrees with the planner.

Invariants (property tests over random inputs and these sessions): `delta` of set i equals `per_side` of set i minus `per_side` of set i-1 (net) and cumulative deltas reproduce `per_side`; taking `removed` off the outside of set i-1's heaviest-first stack and putting `added` on gives set i's stack, the first removed plate differs from the first added plate, and `changes` is their total count and equals `transition_moves`; each `weight == bar + 2 * sum(plate * count)`; no plate count exceeds `inventory.pairs`; stacks are sorted biggest plate first; `plan_plates` is deterministic; sum of `changes` equals `total_changes`; every `weight >= bar`; `total_changes` equals an independent brute-force minimum over all multisets for fixed weights and never exceeds the cost of the biggest-first stacks.

Engine behaviours the test file must also cover: a fixed non-loadable weight in the middle of a sequence is replaced and flagged without breaking the DP; an empty `sets` list returns an empty plan; `format_stack(((45.0,1),(10.0,2)))` is `"45 + 10 + 10"`.

### 7.3 Chunk 3 (data and sync)

Database (`test_db.py`): `init_db` on an empty file creates all tables, `user_version == 1`, and seeds exactly four `tm_history` rows (squat 240, bench 180, deadlift 315, press 105, `effective_from_seq` 0, `source` initial); a second `init_db` changes nothing; `PRAGMA foreign_keys` is 1 on a new connection; `get_conn` yields a distinct connection per request and closes it.

API, fresh database (`test_api_health_program.py`, `test_api_sessions.py`), fixed clock 2026-11-26T18:00:00Z:
- `GET /health` -> 200, `api == 2`.
- `GET /program` -> `completed_sessions == 0`, position `A / leader_1 / wave_number 1`, TMs 240/180/315/105, no pending proposals, `blocks` first_seq/last_seq `0-5, 6-11, 12-13, 14-19, 20-21`.
- `GET /sessions/next` -> `seq 0`, `session_key A`, lifts `[squat, bench]`; squat sets match section 7.1 and 7.2 (weights `[45, 95, 115, 145, 155, 180, 205, 155x5]`, the `115` set has flag `adjusted` and `nominal_weight 120`); set `squat:work:3` has `calibration true`, `plates.text "45 + 35"`, `plates.changes 4`, `removed [10 x2, 2.5]`, `added [35]`; bench `weight` list `[70, 95, 107.5, 117.5, 135, 152.5, 117.5x5]` is not asserted exactly (non-unique plan), only its cost via `sum(changes) == 19`; the three session A accessories (face_pull 5 slots, one_arm_row 5, lateral_raise 3) with their `slots` lists; `pending_proposal_count 0`.

Logging and idempotency:
- POST a full session A at `seq 0` with squat top set `205 x 6` and bench top set `152.5 x 6` (other sets optional) -> 201; `session.sets_logged` equals the number posted; `new_proposals` has exactly squat `240 -> 220` and bench `180 -> 165`, both `calibration`, `trigger_seq 0`; `next == {seq 1, session_key B}`.
- Re-POST the identical body -> 200, `duplicate true`, body otherwise identical, and `COUNT(sessions) == 1`, no new proposal rows. Re-POST the same `client_uuid` with different contents -> still the stored response (replay wins). 20 concurrent identical POSTs (threads) -> exactly one 201, the rest 200.
- POST with a new uuid and `seq 0` -> 409 `seq_conflict`; with `seq 2` when 1 is expected -> 409 `seq_gap`, `expected_seq 1`; `session_key "B"` at `seq 0` -> 422 `session_mismatch`; `session_key "Z"` (not in the program), with or without `seq` -> 422 `unknown_session_key`, nothing recorded; the same B with `seq` omitted -> 409 `session_not_due` (`expected_seq 0`, `expected_session_key A`) that succeeds unchanged once A is logged; slot `squat:work:9` -> 422 `unknown_slot`; the same slot twice -> 422 `duplicate_slot`; `reps -1` -> 422.
- Omitting `seq` logs at the next position. A `minimum: true` session still advances the position; sent with every set it stores them all, `sets_counted` is the number of main sets, and the proposals equal those of the same session with only the main sets (extra sets never stand in for a missing top set).
- A top set with weight `null` or `0` derives from the prescribed weight (squat `205 x 10` with a null weight -> 245, detail weight 205); the stored row keeps the null. With a custom program whose inventory (45s and 25s only) cannot load any squat work weight, the payload has `weight != nominal_weight` and `unloadable` in the flags on each work set, and a null-weight top set derives from the loaded weight (`test_rules_v2.py`).
- Labels: seq 0 and 1 calibration sets are `AMRAP @ 2 RIR`; seq 14 `squat:amrap:1` and `bench:amrap:1` are `AMRAP @ 2 RIR`; seq 20 `squat:work:4` is `3-5 reps`; ordinary sets have `label null`.
- POST session B at `seq 1` with deadlift `270 x 5` and press `90 x 7` -> proposals deadlift `315 -> 285` and press `105 -> 100`; deadlift `260 x 5` gives `285` clamped up.

Proposals (`test_api_proposals.py`): `GET /tm-proposals` lists four pending after the two sessions above; accept squat (220) -> 200, `tm_applied 220`, `tm_history` gains `(squat, 220, effective_from_seq 2, source accepted)`; hold bench -> status `held`, no history row, TM stays 180; accepting squat again with a new uuid -> 200 `duplicate true` (returns the originally applied TM; a different manual `tm` on that repeat is ignored, so a client compares `tm_applied`); holding an already accepted proposal -> 409 `already_decided`; replaying the accept uuid -> 200 `duplicate true`, one history row; accept with `tm 217.5` on squat is a 422 `bad_tm` (step 5), `tm 220` is accepted with `source manual`; `tm` below 45 -> 422 `bad_tm` even with `confirm`; squat `tm 300` (exactly +25%) is accepted, `305` -> 422 `tm_needs_confirm` until `confirm: true`; unknown id -> 404.

The next prescription uses the TM in force: after sessions 0 and 1 are logged and squat 220 and bench 165 are accepted, `GET /sessions/next` (now seq 2 session A, leader wave 2) shows squat work weights `[155, 175, 200]` with supplemental 5x5 at 155 and bench `[115, 132.5, 147.5]` with 5x5 at 115 (squat 220: 70% = 154, 80% = 176, 90% = 198; bench 165: 70% = 115.5, 80% = 132, 90% = 148.5). If bench was held instead, bench shows `[125, 145, 162.5]`.

End-of-cycle flow (`test_flow_macro.py`): log sessions 0-5 (calibration proposals decided or left pending, results chosen so no calibration proposal equals the TM). At seq 5 the response `new_proposals` are four `cycle_end` rows squat 250, bench 185, deadlift 325, press 110 (if no calibration decisions were made, the earlier pending calibration proposals for the same lifts become `superseded`); accepting all four makes seq 6 prescribe squat leader wave 1 as `[165, 190, 215]`, bench `[120, 140, 157.5]`, and (for seq 7) deadlift `[210, 245, 275]`, press `[72.5, 82.5, 92.5]`. Logging seq 12 and 13 (deload) creates no proposals. Logging through seq 21 with a squat TM-test top set of 2 reps yields a `tm_test_fail` proposal for squat (`TM -> round(0.9 TM)`) and none for lifts with at least 3 reps. Seq 22 is `A / macro_cycle 1 / leader_1 / wave 1` with `calibration_lifts == []`.

### 7.4 Integration (`tests/integration/`)

`test_full_cycle.py` drives the whole HTTP API against an independent oracle (`oracle.py`, spec numbers re-typed in Decimal, nothing imported from `app`). `checks.check_payload` verifies every payload set by set: weights, labels (`AMRAP @ 2 RIR` on calibration and Anchor "+" sets, `3-5 reps` on ranged main sets, else null), loadability, `delta`/`removed`/`added` consistency, and `plate_changes` equal to the oracle's brute-force optimum (`min_plate_moves`: every loadable multiset, LIFO cost, warm-ups adjustable within 5 lb). Hand-computed anchors: session 0 squat 16 moves (`bar | 25 | 25+10 | 45+5 | 45+10 | 45+10+10+2.5 | 45+35`, per-set changes 0,1,1,4,2,2,4,2,0,0,0,0), bench 19, session 1 deadlift 19 and press 14, seq 14 squat 22 and bench 25. Other anchors: calibration 205 x reps at squat TM 240 (4 -> 215, 5 -> 215, 8 -> 230, 9 -> no proposal, 10 -> 245, 15 -> 260 clamped); the TM test (squat 275 x 2 fails on reps; bench 195 x 3 passes; deadlift with a null weight is judged at the prescribed 365; press 115 x 5 against a prescribed 120 fails as lighter, proposing 107.5); input guards (unknown key 422, early key 409 `session_not_due`, minimum session stores extras and counts 6, manual TM 40/0/-5/247 `bad_tm`, 305 `tm_needs_confirm`, 225 exactly +25% accepted, a JSON `NaN` is a 422).

## 8. Interpretations to confirm with Edward

Each is implemented as stated and is a config or small code change to reverse.

1. **Calibration counts reps + 2 (RIR-adjusted Epley)** (spec-v2 "Calibration", Edward 2026-11-25): the user stops the set with 2 reps in reserve, so `e1RM = weight x (1 + (reps + 2)/30)` and `TM = 85%` of that. At squat TM 240 the 85% set is 205: 5 reps proposes 215, 9 reps holds the TM (238.1 rounds to 240, no proposal), 10 gives 245. Fewer than 5 ACTUAL reps is still the -10% rule (reps + 2 is only used for the estimate). Because the user confirms or holds, nothing is applied silently. `calibration.rir` (default 2) makes the 2 a config value, and the label text follows it.
2. **Clamp window is [-10% rounded to nearest, +10% rounded down]**: squat 240 -> 215..260, bench 180 -> 162.5..197.5. The low end is the same value the fail rule proposes, so the spec's "5 reps -> 215" is reachable (a strict grid-inside-the-window rule would give 220); the high end never exceeds +10% (squat 14 reps: 267 -> capped at 264 -> 260). If you would rather have a strict window on both sides, change `lo` in `propose_calibration` to `ceil_to_step`.
3. **"Rounded up to 5 lb off the exact value"** is read as: a warm-up may be loaded anywhere within 5 lb of its exact percentage (either direction, on the lift's step grid) if that lowers total plate moves for the lift's session, never creating ties or reversals with neighbouring sets. This can move 90 to 95 on bench or 120 to 115 on squat.
4. **35s are an avoid-by-default plate** (`avoid_by_default` in config), used only where they strictly reduce plate moves (the cost vector ranks `avoided_sets` right after moves). A 35s stack may therefore appear for one block of sets and not another at the same weight.
4b. **Plate cost is LIFO moves** (spec-v2 "Plates", Edward 2026-11-25): heaviest innermost, lightest outermost, and changing a plate means taking off everything outside it; the planner searches every loadable multiset per weight. This supersedes "biggest plates first" as a hard rule (it survives as the last tie-break), so a lighter stack such as `25+25` can beat `45+5` when it is cheaper to reach. The lift starts on the empty bar and ends stripped (Edward clears the bar between lifts to move the hooks), so the final strip of the last stack IS counted (total moves = loads + transitions + strip = 2 x plates added), and `delta` stays the net per-plate difference while `removed`/`added` carry the real moves.
5. **Position is the count of completed sessions**, strictly A, B, A, B. Doing B first or skipping a session is not modelled; a missed day simply shifts everything.
6. **TM decisions never block training.** The next session is prescribed with the TM in force; the client is expected to nag when `pending_proposal_count > 0`. A new proposal for a lift supersedes its undecided older one.
7. **Slots are strict.** The client may not log sets that were not prescribed (no ad-hoc extra sets) in sprint 1; extra accessory sets beyond the prescribed count are rejected too.
8. **The program file lives at `api/programs/newborn_531.toml`** (inside the Docker build context), not the repo root.
9. **TM test needs the prescribed weight** (spec-v2 "TM test"): the 100% top set passes only with at least 3 reps AND a logged weight not lighter than the prescribed one; lighter is a fail (-10%) however many reps. "Prescribed" is the weight the screen showed (the plate plan's loaded weight), so an unloadable weight is not held against the lifter. A missing (null or 0) top-set weight counts as the prescribed weight, for calibration too.
10. **Manual TM guards**: a manual TM below the 45 lb bar is 422 `bad_tm`; more than 25% away from the TM in force needs `confirm: true` (422 `tm_needs_confirm` otherwise). The proposal's own value never needs confirmation, and `confirm` cannot waive the bar floor. The same floor is applied when a proposal is derived (calibration, cycle end, TM-test fail), so a pending proposal is always acceptable; a TM-test fail on a lift already at the bar proposes nothing.
11. **Early sessions are retryable**: with `seq` omitted, a `session_key` that is not the one due is 409 `session_not_due`, not a permanent 422 (an offline queue cannot tell "early" from "wrong"). With `seq` given a wrong key remains 422, and a key that is not in the program at all is always 422 `unknown_session_key` (it can never become due, so retrying would loop forever). Client protocol in section 6.4.
12. **Minimum sessions store everything, count the main sets**: extra sets are kept in the log but only work and "+" sets feed derivation; `sets_counted` in the response says how many counted. The session still advances the program.
13. **Labels**: `AMRAP @ 2 RIR` (long: "As many reps as possible, stop with 2 reps in reserve") on the calibration rep-out and Anchor "+" sets; `3-5 reps` on ranged main sets (TM-test 100% set and also the deload 80% set, which has the same 3-5 range).
14. **Input robustness**: a manual `tm` of 0 or below reaches the service and is a 422 `bad_tm` like any TM under the bar (the request model no longer rejects it first with an error list). JSON `NaN` / `Infinity` literals in any number are rejected by the request models (`allow_inf_nan=False`), and the 422 renderer (an app-level `RequestValidationError` handler) replaces non-finite inputs with their text, so they can never become a 500.

## 9. Definition of done per chunk

- All tests for the chunk from section 7 pass; `cd api && .venv/bin/pytest` is green including `test_skeleton.py`.
- No file over roughly 300 lines; no function over roughly 60.
- Public functions have docstrings stating units and rounding behaviour.
- Commit message names the chunk and ends with the attribution line. Never push.
