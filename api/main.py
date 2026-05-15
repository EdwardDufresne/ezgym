"""
JT2.0 Tracker — FastAPI application entry point.

Implements:
- Lifespan handler: calls init_db() once at startup so schema + WAL are ready
  before any request is served. Uses @asynccontextmanager (recommended pattern
  since FastAPI ~0.93; @app.on_event is deprecated).
- GET /api/v1/health: API-01 — returns {"status": "ok"} with HTTP 200.
- API_PREFIX constant: "/api/v1" — all Phase 1 routes use this prefix.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI

from db import get_connection, init_db

API_PREFIX = "/api/v1"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler.

    Startup: initialise the SQLite database (create schema, enable WAL mode).
    Shutdown: nothing to clean up for a single-file SQLite setup.
    """
    init_db()
    yield


app = FastAPI(
    title="JT2.0 Tracker API",
    description="Self-hosted workout logging for Jacked & Tan 2.0 (GZCL)",
    version="1.0.0",
    lifespan=lifespan,
)


@app.get(f"{API_PREFIX}/health")
def health() -> dict:
    """API-01: Health check endpoint.

    Returns {"status": "ok"} with HTTP 200. Required for Phase 4 connectivity
    polling and Traefik health checks.
    """
    return {"status": "ok"}
