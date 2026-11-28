"""Home Assistant webhook hooks (docs/ha-hooks.md).

The server POSTs a small JSON body to a Home Assistant webhook URL when a fresh session_started / session_ended
event is accepted, and, one rest target after a fresh set_logged, a rest-end body with the next set and its plates.

The URLs come from the environment (EZGYM_HA_WEBHOOK_START, _END, _REST; unset or empty = that hook is off) and are
secrets: they are never logged, never put in an error message, never returned by the API. Everything here is
best effort. A hook can fail, hang or time out and event ingest is unaffected: posts run on daemon threads, every
exception is swallowed (a failure is logged by hook name and error class only).
"""
import json
import logging
import os
import threading
import urllib.request
from datetime import datetime
from typing import Callable

log = logging.getLogger("ezgym.ha")

HOOKS = ("start", "end", "rest")
ENV_NAMES = {"start": "EZGYM_HA_WEBHOOK_START", "end": "EZGYM_HA_WEBHOOK_END", "rest": "EZGYM_HA_WEBHOOK_REST"}
FRESH_SECONDS = 600           # a hook fires only when the event's device time is within 10 minutes of now
POST_TIMEOUT_S = 5.0


def _http_post(url: str, body: dict) -> None:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=POST_TIMEOUT_S) as resp:     # noqa: S310 (operator-configured URL)
        resp.read(1024)


def is_fresh(device_time: datetime, now: datetime) -> bool:
    return abs((now - device_time).total_seconds()) <= FRESH_SECONDS


class HaHooks:
    """Fire-and-forget webhook poster plus the single in-process rest-end timer."""

    def __init__(self, *, env: Callable[[], dict] | None = None, post: Callable[[str, dict], None] = _http_post,
                 timer: Callable = threading.Timer):
        self._env = env or (lambda: os.environ)
        self._post, self._timer_factory = post, timer
        self._lock = threading.Lock()
        self._timer = None
        self._timer_at: str | None = None          # device time of the set_logged the pending timer belongs to
        self._threads: list[threading.Thread] = []

    def url(self, hook: str) -> str | None:
        return (self._env().get(ENV_NAMES[hook]) or "").strip() or None

    def configured(self, hook: str) -> bool:
        return self.url(hook) is not None

    def fire(self, hook: str, body: dict) -> bool:
        """POST `body` to the hook's URL on a daemon thread. False when the hook is not configured."""
        url = self.url(hook)
        if url is None:
            return False

        def run() -> None:
            try:
                self._post(url, body)
            except Exception as exc:                  # never include `url` or the exception text (it can echo the URL)
                log.warning("ha hook %s failed: %s", hook, type(exc).__name__)

        t = threading.Thread(target=run, name=f"ha-{hook}", daemon=True)
        with self._lock:
            self._threads = [x for x in self._threads if x.is_alive()] + [t]
        t.start()
        return True

    def schedule_rest(self, delay_s: float, body: dict, *, event_at: str) -> None:
        """Replace the pending rest-end timer with one that posts `body` after `delay_s` seconds."""
        with self._lock:
            self._cancel_locked()
            timer = self._timer_factory(max(0.0, delay_s), self._rest_due, args=(body,))
            timer.daemon = True
            self._timer, self._timer_at = timer, event_at
            timer.start()

    def cancel_rest(self, *, since: str | None = None) -> None:
        """Cancel the pending timer. With `since` (a device time), only when the pending timer belongs to a set logged
        at or before it, so a late-synced older set cannot cancel the timer of a newer one."""
        with self._lock:
            if since is None or (self._timer_at is not None and self._timer_at <= since):
                self._cancel_locked()

    def _cancel_locked(self) -> None:
        if self._timer is not None:
            self._timer.cancel()
        self._timer = self._timer_at = None

    def _rest_due(self, body: dict) -> None:
        with self._lock:
            self._timer = self._timer_at = None
        self.fire("rest", body)

    def flush(self, timeout: float = 5.0) -> None:
        """Wait for in-flight posts (tests)."""
        with self._lock:
            threads = list(self._threads)
        for t in threads:
            t.join(timeout)
