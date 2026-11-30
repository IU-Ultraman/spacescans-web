"""GET /api/tasks/{id}/logs?since=<ts>: the lines after the one the page already shows.

While a task runs, the task page asks every two seconds for the lines after the ``ts`` of the
last line it has. A task's ``logs.jsonl`` stamps its records in two ways: message lines carry a
UTC ISO 8601 string (dispatcher, runners, exposure windows), and warning records carry a number
of seconds (``_merge._emit_log_warning``, the package's ``LogWriter.record``). ``since`` comes
back in either form, and the ``+`` of an offset arrives as a space when the value was put into
the URL unescaped. So the times are compared as times, not as text.
"""
from __future__ import annotations

import json

import pytest

ISO = ["2026-11-30T20:52:04.262624+00:00",
       "2026-11-30T20:52:06.297272+00:00",
       "2026-11-30T20:52:11.273648+00:00"]
# between ISO[0] and ISO[1]: 2026-11-30T20:52:05.124598+00:00
SECONDS = 1796071925.124598


@pytest.fixture
def api(monkeypatch, tmp_path):
    import app.config
    from fastapi.testclient import TestClient

    from app.auth import create_access_token
    from app.main import app as fastapi_app

    monkeypatch.setattr(app.config.settings, "TASKS_DIR", tmp_path / "tasks")
    monkeypatch.setattr(app.config.settings, "DATA_DIR", tmp_path)
    token = create_access_token({"sub": "1", "email": "t@example.com"})
    return TestClient(fastapi_app, headers={"Authorization": f"Bearer {token}"})


def _line(ts, msg: str) -> dict:
    return {"ts": ts, "level": "info", "source": "runner", "msg": msg}


def _task_with_log(tmp_path, records: list[dict]) -> str:
    from app import task_manager

    meta = task_manager.create_task(1, "log")
    path = tmp_path / "tasks" / f"task-{meta['id']}" / "logs.jsonl"
    path.write_text("".join(json.dumps(r) + "\n" for r in records))
    return meta["id"]


def _names(resp) -> list[str]:
    assert resp.status_code == 200, resp.text
    return [r.get("msg") or r.get("event") for r in resp.json()]


def test_without_since_every_line_comes_back(api, tmp_path):
    task_id = _task_with_log(tmp_path, [_line(ISO[0], "a"), _line(ISO[1], "b")])
    assert _names(api.get(f"/api/tasks/{task_id}/logs")) == ["a", "b"]


def test_a_poll_returns_the_lines_after_since_and_not_that_line_again(api, tmp_path):
    task_id = _task_with_log(tmp_path, [_line(ISO[0], "a"), _line(ISO[1], "b"), _line(ISO[2], "c")])
    # as the task page sent it: the ts put into the URL as it is, its "+" unescaped
    assert _names(api.get(f"/api/tasks/{task_id}/logs?since={ISO[1]}")) == ["c"]
    assert _names(api.get(f"/api/tasks/{task_id}/logs?since={ISO[2]}")) == []
    # and escaped
    assert _names(api.get(f"/api/tasks/{task_id}/logs", params={"since": ISO[1]})) == ["c"]


def test_a_record_stamped_with_seconds_does_not_break_a_poll(api, tmp_path):
    warning = {"ts": SECONDS, "level": "warning", "event": "low_match", "match_pct": 50.0}
    task_id = _task_with_log(tmp_path, [_line(ISO[0], "a"), warning, _line(ISO[1], "b")])
    assert _names(api.get(f"/api/tasks/{task_id}/logs?since={ISO[0]}")) == ["low_match", "b"]
    # the page's last line was the warning: it polls with that number
    assert _names(api.get(f"/api/tasks/{task_id}/logs?since={SECONDS}")) == ["b"]
    assert _names(api.get(f"/api/tasks/{task_id}/logs?since={ISO[1]}")) == []
    # the record itself comes back as it was written
    full = api.get(f"/api/tasks/{task_id}/logs").json()
    assert full[1] == warning


def test_a_line_without_a_readable_time_is_in_the_full_read_only(api, tmp_path):
    task_id = _task_with_log(tmp_path, [
        _line(ISO[0], "a"), {"level": "info", "msg": "no time"}, _line("soon", "odd time"),
        _line(ISO[1], "b")])
    assert _names(api.get(f"/api/tasks/{task_id}/logs")) == ["a", "no time", "odd time", "b"]
    assert _names(api.get(f"/api/tasks/{task_id}/logs?since={ISO[0]}")) == ["b"]


def test_a_since_that_is_not_a_time_is_refused(api, tmp_path):
    task_id = _task_with_log(tmp_path, [_line(ISO[0], "a")])
    resp = api.get(f"/api/tasks/{task_id}/logs?since=yesterday")
    assert resp.status_code == 400 and "since" in resp.json()["detail"]
