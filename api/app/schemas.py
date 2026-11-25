"""Pydantic request models for the /api/v2 endpoints (chunk 3).

Shapes are specified in docs/plan-sprint1.md section 6.4. Response bodies are plain dicts built by the
services. Validation failures are FastAPI's standard 422.
"""
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

MAX_SETS = 200
MAX_REPS = 200
MAX_WEIGHT = 1500.0
MIN_YEAR, MAX_YEAR = 1970, 2999


class SetLogIn(BaseModel):
    """One logged set. `weight` is lb (null for accessories without a load and bodyweight work)."""
    slot: str = Field(min_length=1, max_length=64)
    prescribed_weight: float | None = Field(default=None, ge=0, le=MAX_WEIGHT, allow_inf_nan=False)
    weight: float | None = Field(default=None, ge=0, le=MAX_WEIGHT, allow_inf_nan=False)
    reps: int = Field(ge=0, le=MAX_REPS)


class SessionLogIn(BaseModel):
    """A completed session. `seq` omitted means "the next session"."""
    client_uuid: UUID
    seq: int | None = Field(default=None, ge=0)
    session_key: str = Field(min_length=1, max_length=16)
    performed_at: datetime
    minimum: bool = False
    note: str | None = Field(default=None, max_length=2000)
    sets: list[SetLogIn] = Field(default_factory=list, max_length=MAX_SETS)

    @field_validator("performed_at")
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        """Naive timestamps are taken as UTC. The UTC instant must fall in 1970..2999: the limits of the datetime
        range overflow on conversion (and would be a retryable-looking 500), so they are a plain 422 instead."""
        v = v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v
        try:
            year = v.astimezone(timezone.utc).year
        except OverflowError:
            year = -1
        if not MIN_YEAR <= year <= MAX_YEAR:
            raise ValueError(f"performed_at must be between years {MIN_YEAR} and {MAX_YEAR} (UTC)")
        return v


class DecisionIn(BaseModel):
    """Accept or Hold a TM proposal. `tm` (lb) overrides the proposed TM and only applies to accept.
    `confirm` must be true for an override more than 25% away from the TM in force (typo guard)."""
    client_uuid: UUID
    decision: Literal["accept", "hold"]
    tm: float | None = Field(default=None, le=MAX_WEIGHT, allow_inf_nan=False)   # <= 0 is a bad_tm 422 from the service
    confirm: bool = False

    @model_validator(mode="after")
    def _tm_only_with_accept(self) -> "DecisionIn":
        if self.tm is not None and self.decision != "accept":
            raise ValueError("tm is only allowed with decision 'accept'")
        return self
