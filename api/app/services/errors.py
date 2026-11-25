"""Service-layer error and result types, shared by the services and turned into HTTP by app.main."""
from dataclasses import dataclass


class ApiError(Exception):
    """An error with an HTTP status and a machine code: rendered as {"detail": {"code", "message", **extra}}."""

    def __init__(self, status: int, code: str, message: str, /, **extra):
        super().__init__(f"{status} {code}: {message}")
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra

    @property
    def detail(self) -> dict:
        return {"code": self.code, "message": self.message, **self.extra}


@dataclass(frozen=True)
class Outcome:
    """Status code and JSON body a write produced (stored verbatim for replays)."""
    status_code: int
    body: dict
