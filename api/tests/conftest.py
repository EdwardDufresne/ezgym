"""
pytest fixtures for the JT2.0 Tracker API test suite.

Developer setup (before running tests):
    pip install pytest httpx

These packages are NOT in api/requirements.txt (which is for the production image only).

Isolation strategy:
    db.py and main.py both read DATABASE_PATH at import time. To give each test
    an isolated SQLite database, we:
      1. Set os.environ["DATABASE_PATH"] to a fresh tmp path.
      2. importlib.reload(db) so db.DATABASE_PATH re-reads the env var.
      3. importlib.reload(main) so main.app re-binds all lifespan/route handlers
         to the reloaded db module.
    This is the correct isolation guarantee for the connection-per-request pattern
    (no FastAPI Depends injection on db). Reference: RESEARCH.md Pattern 3.

Teardown:
    - The temp directory (including .db, .db-wal, .db-shm WAL sidecar files) is
      removed after each test.
    - app.dependency_overrides is cleared (guard for future overrides).
"""

import importlib
import os
import shutil
import tempfile

import pytest


@pytest.fixture()
def temp_db():
    """Yield an isolated SQLite DATABASE_PATH; teardown removes all SQLite files.

    Sets DATABASE_PATH env var to a unique path inside a per-test tempdir.
    Reloads the 'db' module so it picks up the new path (module-level caching fix).
    Calls db.init_db() to create schema + enable WAL mode on the fresh file.
    """
    tmpdir = tempfile.mkdtemp(prefix="jt20test_")
    db_path = os.path.join(tmpdir, "test.db")

    # Point DATABASE_PATH at the isolated file before any module sees it
    os.environ["DATABASE_PATH"] = db_path

    # Reload db so its module-level DATABASE_PATH = os.environ.get("DATABASE_PATH")
    # picks up the new value (not the value cached at the first import).
    import db as db_module
    importlib.reload(db_module)

    # Create schema and WAL on the fresh db file
    db_module.init_db()

    yield db_path

    # Teardown: remove tmpdir including .db-wal and .db-shm sidecar files
    shutil.rmtree(tmpdir, ignore_errors=True)
    # Clean up env var so it doesn't leak to the next test
    os.environ.pop("DATABASE_PATH", None)


@pytest.fixture()
def client(temp_db):
    """Yield a FastAPI TestClient backed by the isolated SQLite DB from temp_db.

    importlib.reload(main) ensures main.app re-imports the already-reloaded db
    module (so routes use the isolated DATABASE_PATH, not the cached original).

    The TestClient 'with' block triggers the lifespan handler (init_db startup),
    which is a no-op since temp_db already called init_db — but the with block
    is required for the official lifespan-aware TestClient pattern (RESEARCH.md).

    Teardown: app.dependency_overrides is cleared as a safety guard.
    """
    from starlette.testclient import TestClient

    import main as main_module
    importlib.reload(main_module)

    with TestClient(main_module.app) as c:
        yield c

    # Clear any dependency overrides registered during tests
    main_module.app.dependency_overrides.clear()
