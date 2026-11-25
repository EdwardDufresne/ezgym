"""Chunk 3 fixtures: a fresh app on a temp database with a fixed clock, and a TestClient."""
import sqlite3
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.program.config import load_program

FIXED_NOW = datetime(2026, 11, 26, 18, 0, 0, tzinfo=timezone.utc)
PREFIX = "/api/v2"


@pytest.fixture(scope="session")
def program():
    return load_program()


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "ezgym.db"


@pytest.fixture
def clock_box():
    """A mutable clock: tests set box[0] to move time."""
    return [FIXED_NOW]


@pytest.fixture
def app(db_path, clock_box):
    return create_app(db_path=db_path, clock=lambda: clock_box[0])


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


@pytest.fixture
def db(db_path, client):
    """A separate read connection to the app's database (for asserting on stored rows)."""
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    yield conn
    conn.close()
