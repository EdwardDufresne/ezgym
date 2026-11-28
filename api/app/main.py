"""FastAPI application factory (chunk 3).

create_app() wires the routers under /api/v2. The lifespan loads the program config once
(app.state.program) and initialises the database (schema + starting-TM seed). The clock and the
database path are injectable so tests are deterministic. See docs/plan-sprint1.md section 6.
"""
import os
from contextlib import asynccontextmanager
from typing import Callable

import math

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .ha_hooks import HaHooks
from .db import connect, get_db_path, init_db
from .program.config import load_programs
from .routes import events, health, program, sessions
from .services.errors import ApiError
from .timeutil import utc_now

API_PREFIX = "/api/v2"


def _finite(value):
    """Replace NaN/Infinity (which the JSON renderer refuses) with their text so a 422 body can always be built."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {k: _finite(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_finite(v) for v in value]
    return value


def create_app(*, program_path: str | os.PathLike | None = None, db_path: str | os.PathLike | None = None,
               programs_dir: str | os.PathLike | None = None, clock: Callable | None = None,
               ha_hooks: HaHooks | None = None) -> FastAPI:
    """Build the app. `program_path` and `db_path` default to the environment (see app.settings);
    `clock` is a zero-argument callable returning an aware datetime (default: the real UTC clock)."""

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.program = load_programs(program_path, programs_dir)
        app.state.db_path = str(db_path) if db_path is not None else str(get_db_path())
        conn = connect(app.state.db_path)
        try:
            init_db(conn, app.state.program, now=app.state.clock())
        finally:
            conn.close()
        yield

    app = FastAPI(title="ezgym", version="2.0.0", lifespan=lifespan)
    app.state.clock = clock or utc_now
    app.state.ha_hooks = ha_hooks or HaHooks()

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError):
        return JSONResponse({"detail": exc.detail}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError):
        # FastAPI's default 422 renderer raises (a 500) when the rejected input is a JSON NaN/Infinity literal.
        return JSONResponse({"detail": _finite(jsonable_encoder(exc.errors()))}, status_code=422)

    for module in (health, program, sessions, events):
        app.include_router(module.router, prefix=API_PREFIX)
    return app


app = create_app()
