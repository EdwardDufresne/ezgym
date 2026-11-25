"""Runtime settings read from environment variables (chunk 3).

Database path: EZGYM_DB_PATH, else DATABASE_PATH, else ./data/ezgym.db (relative to the process working
directory). Program file: EZGYM_PROGRAM_FILE (read by app.program.config.default_program_path), default
programs/newborn_531.toml. See docs/plan-sprint1.md section 6.1.
"""
import os
from pathlib import Path

DEFAULT_DB_PATH = Path("data") / "ezgym.db"


def db_path_setting() -> Path:
    """Database file from the environment: EZGYM_DB_PATH, then DATABASE_PATH, then ./data/ezgym.db."""
    for name in ("EZGYM_DB_PATH", "DATABASE_PATH"):
        value = os.environ.get(name)
        if value:
            return Path(value)
    return DEFAULT_DB_PATH
