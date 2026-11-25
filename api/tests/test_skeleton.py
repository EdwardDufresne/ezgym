"""Skeleton smoke tests: packages import, the program TOML parses, the schema DDL is valid SQLite."""
import importlib
import sqlite3
import tomllib
from pathlib import Path

API_DIR = Path(__file__).resolve().parent.parent

MODULES = [
    "app", "app.main", "app.settings", "app.db", "app.schemas", "app.plates",
    "app.program", "app.program.config", "app.program.rounding", "app.program.position",
    "app.program.prescription", "app.program.progression",
    "app.routes", "app.routes.health", "app.routes.program", "app.routes.sessions", "app.routes.proposals",
    "app.services", "app.services.state", "app.services.payload", "app.services.sessions",
    "app.services.proposals",
]


def test_modules_import():
    for name in MODULES:
        assert importlib.import_module(name).__doc__, f"{name} needs a module docstring"


def test_program_toml_parses():
    with open(API_DIR / "programs" / "newborn_531.toml", "rb") as fh:
        cfg = tomllib.load(fh)
    assert cfg["starting_tms"] == {"squat": 240.0, "bench": 180.0, "deadlift": 315.0, "press": 105.0}
    assert [b["key"] for b in cfg["blocks"]] == ["leader_1", "leader_2", "deload", "anchor", "tm_test"]
    assert sum(len(cfg["schemes"][b["scheme"]]["waves"]) for b in cfg["blocks"]) == 11


def test_schema_sql_is_valid():
    conn = sqlite3.connect(":memory:")
    conn.executescript((API_DIR / "app" / "schema.sql").read_text())
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 1
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"client_writes", "sessions", "set_logs", "tm_proposals", "tm_history"} <= tables
