"""FastAPI dependencies that read shared, read-only application state (program config, clock)."""
from datetime import datetime

from fastapi import Request

from .program.config_types import ProgramConfig


def get_program(request: Request) -> ProgramConfig:
    """The program loaded once at startup (`app.state.program`)."""
    return request.app.state.program


def get_now(request: Request) -> datetime:
    """The current time as an aware datetime, from the injectable `app.state.clock`."""
    return request.app.state.clock()
