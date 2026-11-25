"""Timestamp helpers: every stored or returned timestamp is ISO-8601 UTC with a Z suffix, seconds precision."""
from datetime import datetime, timezone


def iso_z(dt: datetime) -> str:
    """Format an aware (or naive-as-UTC) datetime as `2026-11-26T18:02:11Z` (UTC, microseconds dropped)."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def utc_now() -> datetime:
    """The real clock: an aware UTC datetime. Tests inject a fixed callable instead."""
    return datetime.now(timezone.utc)
