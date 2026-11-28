"""Program config (chunk 1): frozen dataclasses mirroring api/programs/newborn_531.toml and load_program().

Reads TOML with stdlib tomllib, validates, raises ConfigError. See docs/plan-sprint1.md sections 3 and 4.1.
The dataclasses live in config_types.py and the validation in config_parse.py; this module is the public face.
"""
import logging
import os
import tomllib
from dataclasses import replace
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
    "SupplementalSpec", "TmTestRule", "WarmupConfig", "WorkSetSpec", "default_program_path", "default_programs_dir",
    "load_program", "load_programs",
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


def default_programs_dir() -> Path:
    """$EZGYM_PROGRAMS_DIR if set, else api/programs (the folder the server lists in Settings > Program)."""
    env = os.environ.get("EZGYM_PROGRAMS_DIR")
    return Path(env) if env else Path(__file__).resolve().parents[2] / "programs"


def load_programs(path: str | os.PathLike | None = None, programs_dir: str | os.PathLike | None = None) -> ProgramConfig:
    """The startup program (`path`, default default_program_path()) with every other valid *.toml in `programs_dir`
    reachable through `.siblings` / `.resolve(id)`. A file that does not parse is skipped (logged), never fatal; the
    startup program itself must be valid. On an id clash the startup program wins."""
    main = load_program(path)
    registry: dict = {}
    main_path = Path(path) if path is not None else default_program_path()
    found = [main_path.resolve()]
    folder = Path(programs_dir) if programs_dir is not None else default_programs_dir()
    others = sorted(folder.glob("*.toml")) if folder.is_dir() else []
    configs = [(main, main_path)]
    for f in others:
        if f.resolve() in found:
            continue
        try:
            configs.append((load_program(f), f))
        except ConfigError as exc:
            logging.getLogger("ezgym").warning("skipping program file %s: %s", f, exc)
    for cfg, f in sorted(configs, key=lambda c: (c[0] is not main, c[1].name)):
        if cfg.id in registry:
            continue
        registry[cfg.id] = replace(cfg, siblings=registry, source=f.name)
    return registry[main.id]
