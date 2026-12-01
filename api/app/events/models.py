"""Event envelope and per-type payload models (pydantic). See docs/api-v2.md for the wire format.

Every payload model forbids unknown fields. A payload is stored as `model_dump(exclude_unset=True)`: what the
client sent is what the log holds, nothing is added by the server.
"""
import re
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_REPS = 200
MAX_WEIGHT = 1500.0
MIN_YEAR, MAX_YEAR = 1970, 2999
LIFT_KINDS = ("bar", "warmup", "work", "amrap", "supplemental")
REST_KINDS = ("bar", "warmup", "work", "amrap", "supplemental", "accessory")
LIFT_REST_KEY = re.compile(r"^[a-z0-9_]{1,32}:(work|supplemental)$")      # a per-lift override of `work` / `supplemental`


class _P(BaseModel):
    model_config = ConfigDict(extra="forbid")


Weight = Field(default=None, ge=0, le=MAX_WEIGHT, allow_inf_nan=False)
Slot = Field(min_length=1, max_length=64)


class SessionStarted(_P):
    seq: int = Field(ge=0)
    session_key: str = Field(min_length=1, max_length=16)


class SetLogged(_P):
    slot: str = Slot
    reps: int = Field(ge=0, le=MAX_REPS)
    weight: float | None = Weight
    prescribed_weight: float | None = Weight


class SetCorrected(_P):
    """Partial replacement: only the fields present are changed (weight: null clears the weight)."""
    slot: str = Slot
    reps: int | None = Field(default=None, ge=0, le=MAX_REPS)
    weight: float | None = Weight

    @model_validator(mode="after")
    def _something(self) -> "SetCorrected":
        if not ({"reps", "weight"} & self.model_fields_set):
            raise ValueError("set_corrected needs reps and/or weight")
        if "reps" in self.model_fields_set and self.reps is None:
            raise ValueError("reps cannot be null")
        return self


class SetSkipped(_P):
    slot: str = Slot
    reason: str | None = Field(default=None, max_length=200)


class SetUnskipped(_P):
    slot: str = Slot


class SetCleared(_P):
    """Back to pending: the slot's logged numbers and any skip are dropped, as if it had never been logged. Log it again to restore it."""
    slot: str = Slot


REST_EVENT_KINDS = ("pause", "resume", "target_reached", "app_hidden", "app_visible")


class RestEvent(_P):
    """Rest-timer telemetry sent by the phone, so real rest can be told apart from set time later. Stored and
    exported only: it never changes a projection decision. `slot_after` is the set the rest led to (when known)."""
    kind: Literal["pause", "resume", "target_reached", "app_hidden", "app_visible"]
    slot_after: str | None = Field(default=None, min_length=1, max_length=64)


class AuxSetAdded(_P):
    aux_id: UUID
    exercise: str = Field(min_length=1, max_length=80)
    weight: float | None = Weight
    reps: int = Field(ge=0, le=MAX_REPS)
    note: str | None = Field(default=None, max_length=200)


class AuxSetCorrected(_P):
    """Partial replacement of one AUX set: only the fields present change (weight: null clears the weight)."""
    aux_id: UUID
    reps: int | None = Field(default=None, ge=0, le=MAX_REPS)
    weight: float | None = Weight

    @model_validator(mode="after")
    def _something(self) -> "AuxSetCorrected":
        if not ({"reps", "weight"} & self.model_fields_set):
            raise ValueError("aux_set_corrected needs reps and/or weight")
        if "reps" in self.model_fields_set and self.reps is None:
            raise ValueError("reps cannot be null")
        return self


class AuxSetDeleted(_P):
    aux_id: UUID


class AccessorySwapped(_P):
    accessory: str = Field(min_length=1, max_length=32)
    to: str = Field(min_length=1, max_length=80)


class AccessoryAdded(_P):
    key: str = Field(pattern=r"^[a-z0-9_]{1,32}$")
    name: str = Field(min_length=1, max_length=80)
    sets: int = Field(ge=1, le=20)
    reps: int = Field(ge=1, le=MAX_REPS)
    reps_max: int | None = Field(default=None, ge=1, le=MAX_REPS)
    per_side: bool = False


class SessionEnded(_P):
    ended_early: bool = False
    minimum: bool = False
    note: str | None = Field(default=None, max_length=2000)


class SessionDeleted(_P):
    reason: str | None = Field(default=None, max_length=200)


class SessionRestored(_P):
    pass


class TmProposalDecided(_P):
    """Accept (with the TM applied, `tm`) or Hold a proposal. `proposed_tm` is the value the client displayed: when
    `tm` differs from it the decision is a manual override (source 'manual'; more than 25% from the TM in force needs
    `confirm`). The applied TM travels in the event, so later corrections to the session never change what was accepted."""
    proposal: str = Field(min_length=1, max_length=200)
    decision: Literal["accept", "hold"]
    tm: float | None = Field(default=None, le=MAX_WEIGHT, allow_inf_nan=False)   # <= 0 is a bad_tm rejection at ingest
    proposed_tm: float | None = Field(default=None, gt=0, le=MAX_WEIGHT, allow_inf_nan=False)
    confirm: bool = False

    @model_validator(mode="after")
    def _tm_rules(self) -> "TmProposalDecided":
        if self.decision == "accept" and self.tm is None:
            raise ValueError("accept needs tm (the training max applied)")
        if self.decision == "hold" and (self.tm is not None or self.proposed_tm is not None):
            raise ValueError("tm and proposed_tm are only allowed with decision 'accept'")
        return self


class PlateEntryIn(_P):
    plate: float = Field(gt=0, le=100, allow_inf_nan=False)
    count: int = Field(ge=0, le=40)


class SettingsChanges(_P):
    """Changed settings. Dict settings (rest_targets, increments, default_accessories) merge key by key;
    a null value in default_accessories clears that default."""
    plate_inventory: list[PlateEntryIn] | None = Field(default=None, max_length=30)
    rest_targets: dict[str, int] | None = None
    increments: dict[str, float] | None = None
    default_accessories: dict[str, str | None] | None = None
    rest_buzz: bool | None = None
    second_buzz_offset_s: int | None = Field(default=None, ge=0, le=1800)
    keep_awake: bool | None = None
    program: str | None = Field(default=None, min_length=1, max_length=64)    # switch program (id of a program file)
    ha_hooks: dict[str, bool] | None = None      # Home Assistant hook toggles: start, end, rest

    @field_validator("ha_hooks")
    @classmethod
    def _ha(cls, v):
        if v is not None:
            bad = sorted(set(v) - {"start", "end", "rest"})
            if bad or not v:
                raise ValueError(f"ha_hooks: toggles are start, end, rest (got {', '.join(bad) or 'none'})")
        return v

    @field_validator("plate_inventory")
    @classmethod
    def _unique(cls, v):
        if v is not None and len({e.plate for e in v}) != len(v):
            raise ValueError("plate_inventory lists a plate twice")
        return v

    @field_validator("rest_targets")
    @classmethod
    def _rest(cls, v):
        if v is not None:
            for k, secs in v.items():
                if (k not in REST_KINDS and not LIFT_REST_KEY.match(k)) or not 0 <= secs <= 3600:
                    raise ValueError(f"rest_targets: bad entry {k!r}={secs!r} (kinds: {', '.join(REST_KINDS)}, or "
                                     f"'<lift>:work' / '<lift>:supplemental'; 0-3600 s)")
        return v

    @field_validator("increments")
    @classmethod
    def _inc(cls, v):
        if v is not None:
            for k, inc in v.items():
                if not 0 < inc <= 100 or inc != inc:
                    raise ValueError(f"increments: bad value for {k!r}")
        return v

    @model_validator(mode="after")
    def _nonempty(self) -> "SettingsChanges":
        if not self.model_fields_set:
            raise ValueError("no settings given")
        if any(getattr(self, f) is None for f in self.model_fields_set if f not in ("default_accessories",)):
            raise ValueError("settings values cannot be null")
        return self


class SettingsChanged(_P):
    changes: SettingsChanges


class SuggestionDecided(_P):
    suggestion: str = Field(min_length=1, max_length=200)
    kind: Literal["rest", "accessory"]
    decision: Literal["accept", "keep"]
    apply: SettingsChanges | None = None        # the settings change an accepted suggestion makes


PAYLOADS: dict[str, type[_P]] = {
    "session_started": SessionStarted, "set_logged": SetLogged, "set_corrected": SetCorrected,
    "rest_event": RestEvent, "set_skipped": SetSkipped, "set_unskipped": SetUnskipped, "set_cleared": SetCleared, "aux_set_added": AuxSetAdded,
    "aux_set_corrected": AuxSetCorrected, "aux_set_deleted": AuxSetDeleted, "accessory_swapped": AccessorySwapped, "accessory_added": AccessoryAdded,
    "session_ended": SessionEnded, "session_deleted": SessionDeleted, "session_restored": SessionRestored,
    "tm_proposal_decided": TmProposalDecided, "suggestion_decided": SuggestionDecided,
    "settings_changed": SettingsChanged,
}
EVENT_TYPES = tuple(PAYLOADS)
SESSION_TYPES = frozenset(t for t in PAYLOADS
                          if t not in ("tm_proposal_decided", "suggestion_decided", "settings_changed"))


class EventIn(BaseModel):
    """The envelope a client sends."""
    model_config = ConfigDict(extra="forbid")
    id: UUID
    type: str
    at: datetime
    program_id: str | None = Field(default=None, max_length=64)
    session_id: UUID | None = None
    payload: dict[str, Any] = Field(default_factory=dict)

    @field_validator("at")
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        v = v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v
        try:
            year = v.astimezone(timezone.utc).year
        except OverflowError:
            year = -1
        if not MIN_YEAR <= year <= MAX_YEAR:
            raise ValueError(f"at must be between years {MIN_YEAR} and {MAX_YEAR} (UTC)")
        return v


def device_time(dt: datetime) -> str:
    """Canonical stored device time: UTC, millisecond precision, Z. Sorts correctly as text."""
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def parse_event(raw: Any) -> tuple[EventIn, dict]:
    """Validate an envelope and its payload; returns (envelope, normalised payload dict).

    Raises pydantic.ValidationError or ValueError (unknown type, missing session_id)."""
    ev = EventIn.model_validate(raw)
    model = PAYLOADS.get(ev.type)
    if model is None:
        raise ValueError(f"unknown event type {ev.type!r} (known: {', '.join(EVENT_TYPES)})")
    if ev.type in SESSION_TYPES and ev.session_id is None:
        raise ValueError(f"{ev.type} needs a session_id")
    if ev.type not in SESSION_TYPES and ev.session_id is not None:
        raise ValueError(f"{ev.type} is not tied to a session: omit session_id")
    payload = model.model_validate(ev.payload).model_dump(mode="json", exclude_unset=True)
    return ev, payload
