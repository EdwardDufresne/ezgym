"""Home Assistant hooks: webhook posts on fresh events, the rest-end timer, toggles, failure isolation."""
import json
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from fastapi.testclient import TestClient

from app.ha_hooks import HaHooks
from app.main import create_app
from tests.api_helpers import event, new_uuid, post_events, tick
from tests.conftest import FIXED_NOW


class Stub:
    """A tiny HTTP server that records every POST body per path."""

    def __init__(self, status=200):
        self.calls = []
        stub = self

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                stub.calls.append((self.path, json.loads(body)))
                self.send_response(status)
                self.end_headers()

            def log_message(self, *a):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()


class FakeTimer:
    """Records (delay, fn) instead of waiting; run() fires it unless cancelled."""
    made = []

    def __init__(self, delay, fn, args=()):
        self.delay, self.fn, self.args, self.cancelled, self.daemon = delay, fn, args, False, False
        FakeTimer.made.append(self)

    def start(self):
        pass

    def cancel(self):
        self.cancelled = True

    def run(self):
        if not self.cancelled:
            self.fn(*self.args)


@pytest.fixture
def stub():
    s = Stub()
    yield s
    s.close()


def make(db_path, clock_box, env, **kw):
    hooks = HaHooks(env=lambda: env, **kw)
    app = create_app(db_path=db_path, clock=lambda: clock_box[0], ha_hooks=hooks)
    return app, hooks


def env_for(stub):
    return {"EZGYM_HA_WEBHOOK_START": stub.url + "/start", "EZGYM_HA_WEBHOOK_END": stub.url + "/end",
            "EZGYM_HA_WEBHOOK_REST": stub.url + "/rest"}


def start_session(c, at=None):
    sid = new_uuid()
    post_events(c, [event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid, at=at)])
    return sid


def test_start_and_end_post_to_their_hooks(db_path, clock_box, stub):
    FakeTimer.made.clear()
    app, hooks = make(db_path, clock_box, env_for(stub), timer=FakeTimer)
    with TestClient(app) as c:
        sid = start_session(c)
        post_events(c, [event("session_ended", {"ended_early": True}, session_id=sid)])
        hooks.flush()
    by_path = dict(stub.calls)
    assert by_path["/start"]["event"] == "session_started" and by_path["/start"]["session_id"] == sid
    assert by_path["/start"]["session_key"] == "A" and by_path["/start"]["seq"] == 0
    assert by_path["/end"]["event"] == "session_ended" and by_path["/end"]["ended_early"] is True


def test_stale_events_do_not_fire(db_path, clock_box, stub):
    app, hooks = make(db_path, clock_box, env_for(stub), timer=FakeTimer)
    old = (FIXED_NOW - timedelta(minutes=11)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    with TestClient(app) as c:
        sid = start_session(c, at=old)
        post_events(c, [event("session_ended", {}, session_id=sid, at=(FIXED_NOW - timedelta(minutes=10, seconds=-30))
                              .strftime("%Y-%m-%dT%H:%M:%S.000Z"))])
        hooks.flush()
    assert [p for p, _ in stub.calls] == ["/end"]          # 9.5 minutes old: still fresh; 11 minutes: stale


def test_unset_env_disables_everything(db_path, clock_box):
    app, hooks = make(db_path, clock_box, {}, timer=FakeTimer)
    FakeTimer.made.clear()
    with TestClient(app) as c:
        sid = start_session(c)
        post_events(c, [event("set_logged", {"slot": "squat:bar:1", "reps": 5, "weight": 45}, session_id=sid)])
    assert FakeTimer.made == []


def test_toggle_off_silences_a_hook(db_path, clock_box, stub):
    app, hooks = make(db_path, clock_box, env_for(stub), timer=FakeTimer)
    with TestClient(app) as c:
        post_events(c, [event("settings_changed", {"changes": {"ha_hooks": {"start": False}}})])
        sid = start_session(c)
        post_events(c, [event("session_ended", {}, session_id=sid)])
        hooks.flush()
        assert c.get("/api/v2/sessions/next").json()["settings"]["ha_hooks"] == {"start": False, "end": True, "rest": True}
    assert [p for p, _ in stub.calls] == ["/end"]


def test_bad_toggle_name_is_rejected(db_path, clock_box):
    app, _ = make(db_path, clock_box, {})
    with TestClient(app) as c:
        r = post_events(c, [event("settings_changed", {"changes": {"ha_hooks": {"nope": True}}})])
    assert r["results"][0]["status"] == "rejected"


def test_rest_end_schedules_next_set_with_plates(db_path, clock_box, stub):
    FakeTimer.made.clear()
    app, hooks = make(db_path, clock_box, env_for(stub), timer=FakeTimer)
    with TestClient(app) as c:
        sid = start_session(c)
        at = FIXED_NOW.strftime("%Y-%m-%dT%H:%M:%S.000Z")          # not tick(): its counter drifts over a whole suite run
        post_events(c, [event("set_logged", {"slot": "squat:bar:1", "reps": 5, "weight": 45}, session_id=sid, at=at)])
        assert len(FakeTimer.made) == 1
        t = FakeTimer.made[0]
        assert 55 <= t.delay <= 65                          # bar rest target is 60 s from the event time
        t.run()
        hooks.flush()
    path, body = next(c for c in stub.calls if c[0] == "/rest")
    assert path == "/rest" and body["event"] == "rest_end" and body["logged_slot"] == "squat:bar:1"
    nxt = body["next"]
    assert nxt["slot"] == "squat:warmup:1" and nxt["weight"] > 45
    assert nxt["plates_per_side"] and "lb" in body["message"] and "per side" in body["message"]


def test_next_set_log_cancels_the_pending_timer(db_path, clock_box, stub):
    FakeTimer.made.clear()
    app, hooks = make(db_path, clock_box, env_for(stub), timer=FakeTimer)
    with TestClient(app) as c:
        sid = start_session(c)
        post_events(c, [event("set_logged", {"slot": "squat:bar:1", "reps": 5, "weight": 45}, session_id=sid)])
        post_events(c, [event("set_logged", {"slot": "squat:warmup:1", "reps": 5, "weight": 95}, session_id=sid)])
        assert [t.cancelled for t in FakeTimer.made] == [True, False]
        post_events(c, [event("session_ended", {}, session_id=sid)])
        assert FakeTimer.made[1].cancelled
        hooks.flush()
    assert not any(p == "/rest" for p, _ in stub.calls)


def test_stale_set_logged_does_not_schedule(db_path, clock_box, stub):
    FakeTimer.made.clear()
    app, hooks = make(db_path, clock_box, env_for(stub), timer=FakeTimer)
    old = (FIXED_NOW - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    with TestClient(app) as c:
        sid = start_session(c, at=old)
        post_events(c, [event("set_logged", {"slot": "squat:bar:1", "reps": 5, "weight": 45}, session_id=sid,
                              at=old[:-5] + "1Z")])
    assert FakeTimer.made == []


def test_failing_hook_never_blocks_ingest(db_path, clock_box):
    def boom(url, body):
        raise RuntimeError("secret-url-should-not-leak " + url)

    app, hooks = make(db_path, clock_box, {"EZGYM_HA_WEBHOOK_START": "http://127.0.0.1:1/secret"}, post=boom,
                      timer=FakeTimer)
    with TestClient(app) as c:
        sid = new_uuid()
        r = post_events(c, [event("session_started", {"seq": 0, "session_key": "A"}, session_id=sid)])
        hooks.flush()
    assert r["results"][0]["status"] == "accepted"


def test_dispatch_crash_never_blocks_ingest(db_path, clock_box, monkeypatch):
    monkeypatch.setattr("app.services.ha_dispatch._dispatch", lambda *a, **k: 1 / 0)
    app, _ = make(db_path, clock_box, {"EZGYM_HA_WEBHOOK_START": "http://x/"})
    with TestClient(app) as c:
        assert start_session(c)


def test_unreachable_url_is_swallowed_and_not_logged(db_path, clock_box, caplog):
    app, hooks = make(db_path, clock_box, {"EZGYM_HA_WEBHOOK_START": "http://127.0.0.1:9/hook-secret-token"})
    with TestClient(app) as c:
        start_session(c)
        hooks.flush(10)
    assert "hook-secret-token" not in caplog.text
