"""Program config (chunk 1): frozen dataclasses mirroring api/programs/newborn_531.toml and load_program().

Reads TOML with stdlib tomllib, validates, raises ConfigError. See docs/plan-sprint1.md sections 3 and 4.1.
The dataclasses live in config_types.py and the validation in config_parse.py; this module is the public face.
"""
import os
import tomllib
from pathlib import Path

from .config_parse import parse_program
from .config_types import (  # noqa: F401  (re-exported)
    AccessoryConfig, BlockConfig, CalibrationConfig, ConfigError, EquipmentConfig, LiftConfig,
    PairsWith, PlateEntry, PlatesConfig, ProgramConfig, SchemeConfig, SessionTemplate,
    SupplementalSpec, TmTestRule, WarmupConfig, WorkSetSpec,
)

__all__ = [
    "AccessoryConfig", "BlockConfig", "CalibrationConfig", "ConfigError", "EquipmentConfig", "LiftConfig",
    "PairsWith", "PlateEntry", "PlatesConfig", "ProgramConfig", "SchemeConfig", "SessionTemplate",
    "SupplementalSpec", "TmTestRule", "WarmupConfig", "WorkSetSpec", "default_program_path", "load_program",
]


def default_program_path() -> Path:
    """$EZGYM_PROGRAM_FILE if set, else api/programs/newborn_531.toml."""
    env = os.environ.get("EZGYM_PROGRAM_FILE")
    if env:
        return Path(env)
    return Path(__file__).resolve().parents[2] / "programs" / "newborn_531.toml"


def load_program(path: str | os.PathLike | None = None) -> ProgramConfig:
    """Read, validate and freeze the program TOML (default: default_program_path()). Raises ConfigError."""
    p = Path(path) if path is not None else default_program_path()
    try:
        with open(p, "rb") as fh:
            raw = tomllib.load(fh)
    except tomllib.TOMLDecodeError as exc:
        raise ConfigError(f"{p}: invalid TOML: {exc}") from exc
    except UnicodeDecodeError as exc:
        raise ConfigError(f"{p}: not valid UTF-8: {exc}") from exc
    return parse_program(raw)
