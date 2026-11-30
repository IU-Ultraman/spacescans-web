"""Exposure windows in the web app: one row per participant and window.

A task may carry, next to its cohort, a table of exposure windows (``pid``, ``window``,
``startDate``, ``endDate``). The run then links the cohort cut to those windows under one key
per window row (``spacescans.windows``) and the result has one row per window row. Tested
here, with synthetic cohorts only:

* the upload: what is stored and summarised, what is refused (with row numbers, never
  values), and that a new cohort drops the windows;
* the preparation before a run: the cut cohort the runners read, the index, the refusals;
* a whole runner + fan-in with the level-aware fake CLI: ``result.csv`` keyed by ``pid`` and
  ``window`` in the table's order, windows without a location episode kept with no value;
* the results endpoints: the row unit, linkage rates per window, the map.

The window VALUES are the package's participant-level values of the cut cohort (its own
tests compare them with one link per window); this file tests the web's plumbing.
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import pandas as pd
import pytest

from app import exposure_windows, output_level
from app.experiments import _merge, bg_ndi_wi

FIXTURES = Path(__file__).parent / "fixtures"

# A7 moved on 2017-04-01 (MN -> IA); B12 stayed; C450 has one month only.
COHORT = (
    "pid,startDate,endDate,longitude,latitude,state_fips\n"
    "A7,2017-01-01,2017-03-31,-93.0,45.0,27\n"
    "B12,2017-01-01,2017-12-31,-90.0,40.0,17\n"
    "A7,2017-04-01,2017-12-31,-94.0,44.0,19\n"
    "C450,2017-02-01,2017-02-28,-80.0,35.0,37\n"
)
# A7's first window spans the move; its second lies at the second address; B12 has one;
# C450's window lies after its only episode; Z9 is not in the cohort.
WINDOWS = (
    "pid,window,startDate,endDate\n"
    "A7,spring,2017-03-01,2017-05-31\n"
    "A7,fall,2017-09-01,2017-11-30\n"
    "B12,spring,2017-03-01,2017-05-31\n"
    "C450,spring,2017-03-01,2017-05-31\n"
    "Z9,spring,2017-03-01,2017-05-31\n"
)


@pytest.fixture
def fake_cli(monkeypatch, tmp_path):
    """A run with the level-aware fake CLI: data, lock and cache under tmp_path."""
    import app.config

    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(app.config.settings, "SPACESCANS_PIPELINE_CLI",
                        FIXTURES / "fake_spacescans_levels.py")
    monkeypatch.setattr(app.config.settings, "SPACESCANS_PIPELINE_PYTHON", Path(sys.executable))
    monkeypatch.setattr(app.config.settings, "SPACESCANS_DATA_DIR", data)
    monkeypatch.setattr(app.config.settings, "DATA_DIR", tmp_path / "appdata")
    monkeypatch.setattr(app.config.settings, "C3_CACHE_DIR", tmp_path / "appdata" / "c3_cache")
    monkeypatch.delenv("FAKE_SPACESCANS_GROUPING", raising=False)
    monkeypatch.delenv("FAKE_SPACESCANS_NO_VALUE", raising=False)
    return tmp_path


def _task(root: Path, name: str, variables: list[str], *, windows: str | None = WINDOWS,
          level: str = "participant") -> Path:
    task_dir = root / name
    task_dir.mkdir()
    (task_dir / "output").mkdir()
    (task_dir / "input.csv").write_text(COHORT)
    if windows is not None:
        (task_dir / "windows.csv").write_text(windows)
    (task_dir / "config.json").write_text(json.dumps({
        "experiment": "auto", "version": 1, "input_file": "input.csv", "variables": variables,
        "buffer": {"shape": "circle", "size": 270, "raster_res_m": 25},
        "output_level": level}))
    return task_dir


def _status(task_dir: Path) -> dict:
    return json.loads((task_dir / "status.json").read_text())


# ---------------------------------------------------------------------------
# upload
# ---------------------------------------------------------------------------

def test_upload_stores_the_table_and_summarises_it(tmp_path):
    task_dir = _task(tmp_path, "task-up000001", ["ndi"], windows=None)
    summary = exposure_windows.save_upload(task_dir, WINDOWS.encode(), "my windows.csv")
    assert summary == {
        "filename": "my windows.csv", "row_count": 5, "participants": 4, "labels": 2,
        "date_range": {"min": "2017-03-01", "max": "2017-11-30"},
        "sub_episodes": 4, "windows_without_episodes": 2, "windows_unknown_pid": 1,
        "participants_without_windows": 0,
    }
    assert (task_dir / "windows.csv").read_text() == WINDOWS
    assert exposure_windows.has_windows(task_dir)


def test_upload_accepts_patid_a_bom_and_us_dates_and_stores_pid(tmp_path):
    task_dir = _task(tmp_path, "task-up000002", ["ndi"], windows=None)
    text = ("﻿PATID,window,startDate,endDate,note\n"
            "A7,1,3/1/2017,5/31/2017,x\n"
            "B12,1,3/1/2017,5/31/2017,y\n")
    summary = exposure_windows.save_upload(task_dir, text.encode("utf-8"), "w.csv")
    assert (summary["row_count"], summary["participants"], summary["labels"]) == (2, 2, 1)
    stored = pd.read_csv(task_dir / "windows.csv", dtype=str)
    assert list(stored.columns)[:4] == ["pid", "window", "startDate", "endDate"]
    assert stored["window"].tolist() == ["1", "1"]


def test_upload_says_so_when_the_installed_pipeline_has_no_windows(tmp_path, monkeypatch):
    import spacescans

    task_dir = _task(tmp_path, "task-up00000a", ["ndi"], windows=None)
    monkeypatch.setattr(spacescans, "capabilities", lambda: {"flags": {"output_level": True}})
    with pytest.raises(exposure_windows.WindowsTaskError, match="needs a newer spacescans"):
        exposure_windows.save_upload(task_dir, WINDOWS.encode(), "w.csv")
    assert not (task_dir / "windows.csv").exists()


def test_upload_needs_the_cohort_first(tmp_path):
    task_dir = tmp_path / "task-up000003"
    task_dir.mkdir()
    with pytest.raises(exposure_windows.WindowsTaskError, match="Upload the cohort first"):
        exposure_windows.save_upload(task_dir, WINDOWS.encode(), "w.csv")
    assert not (task_dir / "windows.csv").exists()


@pytest.mark.parametrize("text, expected", [
    ("pid,startDate,endDate\nA7,2017-03-01,2017-05-31\n", "missing required columns: window"),
    ("pid,window,startDate,endDate\n", "has no rows"),
    ("pid,window,startDate,endDate\nA7,s,2017-03-01,2017-05-31\nA7,s,2017-06-01,2017-06-30\n",
     "same window label is repeated for one participant in 1 row (row 2)"),
    ("pid,window,startDate,endDate\nA7,s,2017-06-01,2017-05-31\n",
     "endDate before startDate in 1 row (row 1)"),
    ("pid,window,startDate,endDate\nA7,s,,2017-05-31\n", "Blank startDate in 1 row (row 1)"),
    ("pid,window,startDate,endDate\n,s,2017-03-01,2017-05-31\n", "Missing pid in 1 row (row 1)"),
    ("pid,window,startDate,endDate\nA7,s,March 2017,2017-05-31\n", "Unrecognized date format"),
    ("pid,window,startDate,endDate\nQ1,s,2017-03-01,2017-05-31\n",
     "No window shares a day with a location episode"),
])
def test_upload_refuses_a_table_it_cannot_use_and_keeps_nothing(tmp_path, text, expected):
    task_dir = _task(tmp_path, "task-up000004", ["ndi"], windows=None)
    with pytest.raises(exposure_windows.WindowsTaskError) as exc:
        exposure_windows.save_upload(task_dir, text.encode(), "w.csv")
    assert expected in str(exc.value)
    for value in ("March", "Q1", "2017-06-01"):          # row numbers, never values
        assert value not in str(exc.value)
    assert not (task_dir / "windows.csv").exists()


def test_a_failed_upload_keeps_the_earlier_table(tmp_path):
    task_dir = _task(tmp_path, "task-up000005", ["ndi"])
    with pytest.raises(exposure_windows.WindowsTaskError):
        exposure_windows.save_upload(task_dir, b"pid,window\nA7,s\n", "bad.csv")
    assert (task_dir / "windows.csv").read_text() == WINDOWS


def test_remove_deletes_the_table_and_what_was_derived_from_it(tmp_path):
    task_dir = _task(tmp_path, "task-up000006", ["ndi"])
    exposure_windows.prepare(task_dir, level="participant")
    assert exposure_windows.remove(task_dir) is True
    assert not any((task_dir / name).exists()
                   for name in ("windows.csv", "input_windows.csv", "windows_index.csv"))
    assert exposure_windows.remove(task_dir) is False
    assert exposure_windows.pipeline_csv(task_dir) == task_dir / "input.csv"


# ---------------------------------------------------------------------------
# before a run
# ---------------------------------------------------------------------------

def test_prepare_writes_the_cut_cohort_under_window_keys(tmp_path):
    task_dir = _task(tmp_path, "task-pr000001", ["ndi"])
    stats = exposure_windows.prepare(task_dir, level="participant")
    assert stats["windows"] == 5 and stats["sub_episodes"] == 4
    assert stats["windows_without_episodes"] == 2 and stats["windows_unknown_pid"] == 1
    assert exposure_windows.pipeline_csv(task_dir) == task_dir / "input_windows.csv"
    pieces = pd.read_csv(task_dir / "input_windows.csv", dtype=str)
    assert list(pieces.columns) == ["pid", "startDate", "endDate", "longitude", "latitude"]
    index = pd.read_csv(task_dir / "windows_index.csv", dtype=str)
    assert index[["pid", "window"]].values.tolist() == [
        ["A7", "spring"], ["A7", "fall"], ["B12", "spring"], ["C450", "spring"], ["Z9", "spring"]]
    keys = index["key"].tolist()
    # A7/spring spans the move: March at the first address, April-May at the second
    assert pieces.values.tolist() == [
        [keys[0], "2017-03-01", "2017-03-31", "-93.0", "45.0"],
        [keys[0], "2017-04-01", "2017-05-31", "-94.0", "44.0"],
        [keys[1], "2017-09-01", "2017-11-30", "-94.0", "44.0"],
        [keys[2], "2017-03-01", "2017-05-31", "-90.0", "40.0"],
    ]
    assert not any(v in " ".join(keys) for v in ("A7", "B12", "spring"))


def test_prepare_without_a_table_clears_what_an_earlier_run_left(tmp_path):
    task_dir = _task(tmp_path, "task-pr000002", ["ndi"])
    exposure_windows.prepare(task_dir, level="participant")
    (task_dir / "windows.csv").unlink()
    assert exposure_windows.prepare(task_dir, level="participant") is None
    assert not (task_dir / "input_windows.csv").exists()
    assert not (task_dir / "windows_index.csv").exists()
    assert exposure_windows.pipeline_csv(task_dir) == task_dir / "input.csv"


def test_prepare_refuses_episode_level_and_a_value_column_named_window(tmp_path):
    task_dir = _task(tmp_path, "task-pr000003", ["ndi"])
    with pytest.raises(exposure_windows.WindowsTaskError, match="one row per participant"):
        exposure_windows.prepare(task_dir, level="episode")
    with pytest.raises(exposure_windows.WindowsTaskError, match="column named 'window'"):
        exposure_windows.prepare(task_dir, level="participant", value_columns=["ndi", "window"])
    assert not (task_dir / "input_windows.csv").exists()


def test_the_dispatcher_fails_a_task_whose_windows_cannot_be_prepared(fake_cli, monkeypatch):
    from app import dispatcher

    task_dir = _task(fake_cli, "task-pr000004", ["ndi"], level="episode")
    started = []
    monkeypatch.setattr(dispatcher.subprocess, "Popen",
                        lambda *a, **k: started.append(a) or pytest.fail("a runner started"))
    out = dispatcher.dispatch(str(task_dir))
    assert out["failed"] == ["bg_ndi_wi"] and not started
    status = _status(task_dir)
    assert status["status"] == "error" and "one row per participant" in status["message"]


# ---------------------------------------------------------------------------
# a whole run (runner + fan-in)
# ---------------------------------------------------------------------------

def test_a_windows_run_writes_one_row_per_window(fake_cli):
    if not output_level.supports_participant():
        pytest.skip("the installed spacescans takes no output level")
    task_dir = _task(fake_cli, "task-run00001", ["ndi", "walkability"])
    exposure_windows.prepare(task_dir, level="participant")
    assert bg_ndi_wi.run(task_dir) == 0, _status(task_dir)
    # the runner read the cut cohort: four pieces under window keys
    pieces = pd.read_parquet(task_dir / "input.parquet")
    assert len(pieces) == 4 and pieces["pid"].str.match(r"^w\d+$").all()

    result = pd.read_csv(_merge.fan_in(task_dir, ["bg_ndi_wi"]), dtype={"pid": str, "window": str})
    assert list(result.columns) == ["pid", "window", "ndi", "NatWalkInd"]
    assert result[["pid", "window"]].values.tolist() == [
        ["A7", "spring"], ["A7", "fall"], ["B12", "spring"], ["C450", "spring"], ["Z9", "spring"]]
    # The fake's per-key value: the mean of (piece row + 1) over the key's pieces.
    assert result["ndi"].tolist()[:3] == [1.5, 3.0, 4.0]
    assert result["ndi"].isna().tolist() == [False, False, False, True, True]

    meta = output_level.read_result_meta(task_dir)
    assert meta["output_level"] == "participant" and meta["row_unit"] == "windows"
    assert meta["key_columns"] == ["pid", "window"] and meta["rows"] == 5
    assert meta["windows"]["windows_without_episodes"] == 2
    assert output_level.result_row_unit(task_dir) == "windows"
    dictionary = pd.read_csv(task_dir / "output" / "feature_dictionary.csv")
    assert dictionary["feature_name"].tolist()[:2] == ["pid", "window"]
    assert "one row per participant and window" in dictionary["detailed_description"][0].lower()
    logs = (task_dir / "logs.jsonl").read_text()
    assert "5 window row(s) for 4 participant(s), 4 piece(s)" in logs
    assert "1 window row(s) share no day" in logs and "Z9" not in logs


def test_a_run_without_windows_is_unchanged(fake_cli):
    if not output_level.supports_participant():
        pytest.skip("the installed spacescans takes no output level")
    task_dir = _task(fake_cli, "task-run00002", ["ndi"], windows=None)
    assert exposure_windows.prepare(task_dir, level="participant") is None
    assert bg_ndi_wi.run(task_dir) == 0, _status(task_dir)
    result = pd.read_csv(_merge.fan_in(task_dir, ["bg_ndi_wi"]), dtype={"pid": str})
    assert list(result.columns) == ["pid", "ndi"]
    assert result["pid"].tolist() == ["A7", "B12", "C450"]
    meta = output_level.read_result_meta(task_dir)
    assert meta["row_unit"] == "participants" and "windows" not in meta
    assert output_level.result_row_unit(task_dir) == "participants"


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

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


def _new_task(api, name: str = "w") -> str:
    task_id = api.post("/api/tasks", json={"task_name": name}).json()["id"]
    resp = api.post(f"/api/tasks/{task_id}/upload",
                    files={"file": ("cohort.csv", io.BytesIO(COHORT.encode()), "text/csv")})
    assert resp.status_code == 200, resp.text
    return task_id


def _upload_windows(api, task_id: str, text: str = WINDOWS, name: str = "windows.csv"):
    return api.post(f"/api/tasks/{task_id}/windows",
                    files={"file": (name, io.BytesIO(text.encode()), "text/csv")})


def test_api_upload_show_and_remove_windows(api, tmp_path):
    task_id = _new_task(api)
    resp = _upload_windows(api, task_id)
    assert resp.status_code == 200, resp.text
    assert resp.json()["row_count"] == 5 and resp.json()["windows_unknown_pid"] == 1
    task = api.get(f"/api/tasks/{task_id}").json()
    assert task["windows_summary"]["participants"] == 4
    assert (tmp_path / "tasks" / f"task-{task_id}" / "windows.csv").exists()
    assert api.delete(f"/api/tasks/{task_id}/windows").json() == {"status": "removed"}
    assert api.get(f"/api/tasks/{task_id}").json()["windows_summary"] is None
    assert api.delete(f"/api/tasks/{task_id}/windows").status_code == 404


def test_api_refuses_a_bad_table_with_its_message(api):
    task_id = _new_task(api)
    resp = _upload_windows(api, task_id, "pid,window,startDate,endDate\nA7,s,2017-06-01,2017-05-31\n")
    assert resp.status_code == 400 and "endDate before startDate in 1 row (row 1)" in resp.json()["detail"]
    assert _upload_windows(api, task_id, name="windows.xlsx").status_code == 400
    assert api.get(f"/api/tasks/{task_id}").json()["windows_summary"] is None
    other = api.post("/api/tasks", json={"task_name": "no cohort"}).json()["id"]
    resp = _upload_windows(api, other)
    assert resp.status_code == 400 and "Upload the cohort first" in resp.json()["detail"]


def test_a_new_cohort_drops_the_windows(api, tmp_path):
    task_id = _new_task(api)
    assert _upload_windows(api, task_id).status_code == 200
    resp = api.post(f"/api/tasks/{task_id}/upload",
                    files={"file": ("cohort2.csv", io.BytesIO(COHORT.encode()), "text/csv")})
    assert resp.status_code == 200
    assert api.get(f"/api/tasks/{task_id}").json()["windows_summary"] is None
    assert not (tmp_path / "tasks" / f"task-{task_id}" / "windows.csv").exists()


def test_config_refuses_episode_level_while_windows_are_uploaded(api):
    task_id = _new_task(api)
    assert _upload_windows(api, task_id).status_code == 200
    base = {"buffer": {"shape": "circle", "size": 270, "raster_res_m": 25}, "variables": ["ndi"]}
    resp = api.put(f"/api/tasks/{task_id}/config", json={**base, "output_level": "episode"})
    assert resp.status_code == 400 and "one row per participant" in resp.json()["detail"]
    assert api.put(f"/api/tasks/{task_id}/config", json=base).status_code == 200


def _finished_windows_task(tmp_path, result: str, *, windows: bool = True,
                           level: str = "participant"):
    """A finished task with ``result`` as its result.csv: a windows result unless told otherwise."""
    from app import task_manager

    meta = task_manager.create_task(1, f"done-{len(result)}-{windows}-{level}")
    task_dir = tmp_path / "tasks" / f"task-{meta['id']}"
    (task_dir / "input.csv").write_text(COHORT)
    (task_dir / "config.json").write_text(json.dumps({
        "variables": ["ndi", "walkability"], "output_level": level,
        "buffer": {"shape": "circle", "size": 270, "raster_res_m": 25}}))
    (task_dir / "output" / "result.csv").write_text(result)
    rows = result.count("\n") - 1
    output_level.write_result_meta(
        task_dir, level=level, rows=rows, experiments=["bg_ndi_wi"],
        windows={"windows": rows, "windows_without_episodes": 1} if windows else None)
    return meta["id"]


RESULT = ("pid,window,ndi,NatWalkInd\n"
          "A7,2017,1.5,\n"
          "A7,2018,2.5,3\n"
          "B12,2017,4.0,5\n"
          "C450,2017,,\n")


def test_preview_of_a_windows_result_counts_windows(api, tmp_path):
    task_id = _finished_windows_task(tmp_path, RESULT)
    body = api.get(f"/api/tasks/{task_id}/results/preview").json()
    assert body["level"] == "participant" and body["row_unit"] == "windows"
    assert body["columns"] == ["pid", "window", "ndi", "NatWalkInd"]
    assert body["rows"][0][:2] == ["A7", "2017"]                    # the label stays text
    assert body["linkage"] == {
        "ndi": {"linked": 3, "total": 4, "rate_pct": 75.0},
        "NatWalkInd": {"linked": 2, "total": 4, "rate_pct": 50.0},
    }
    task = api.get(f"/api/tasks/{task_id}").json()
    assert task["result_row_unit"] == "windows"


def test_preview_names_the_key_columns(api, tmp_path):
    """The results page lists every column that is neither a key nor a cohort column as an
    exposure. The label column of a windows result is a key; a column that merely has that
    name in a result without windows is an exposure."""
    task_id = _finished_windows_task(tmp_path, RESULT)
    body = api.get(f"/api/tasks/{task_id}/results/preview").json()
    assert body["key_columns"] == ["pid", "window"]
    assert [s["name"] for s in body["summary"]] == ["pid", "window", "ndi", "NatWalkInd"]

    plain = _finished_windows_task(tmp_path, "pid,ndi,window\nA7,1.5,3\nB12,4.0,5\n", windows=False)
    body = api.get(f"/api/tasks/{plain}/results/preview").json()
    assert body["row_unit"] == "participants" and body["key_columns"] == ["pid"]

    episodes = _finished_windows_task(
        tmp_path, "pid,startDate,endDate,longitude,latitude,ndi\nA7,2017-01-01,2017-03-31,-93.0,45.0,1.5\n",
        windows=False, level="episode")
    body = api.get(f"/api/tasks/{episodes}/results/preview").json()
    assert body["row_unit"] == "episodes" and body["key_columns"] == []


def test_the_windows_lines_of_the_task_log_are_stamped_like_its_other_lines(api, tmp_path):
    """They are message lines, so their ts is the log's UTC ISO string. The task page shows
    it as the line's time and polls with the ts of the last line it has; a number there made
    every poll of a running windows task fail."""
    from datetime import datetime, timedelta

    task_id = _new_task(api)
    assert _upload_windows(api, task_id).status_code == 200
    exposure_windows.prepare(tmp_path / "tasks" / f"task-{task_id}", level="participant")
    lines = [r for r in api.get(f"/api/tasks/{task_id}/logs").json() if r.get("source") == "windows"]
    assert [r["level"] for r in lines] == ["info", "warning", "warning"]
    for record in lines:
        assert isinstance(record["ts"], str), record["ts"]
        assert datetime.fromisoformat(record["ts"]).utcoffset() == timedelta(0)
    polled = api.get(f"/api/tasks/{task_id}/logs", params={"since": lines[0]["ts"]})
    assert polled.status_code == 200, polled.text
    assert [r["msg"] for r in polled.json()] == [r["msg"] for r in lines[1:]]


def test_histogram_and_map_of_a_windows_result(api, tmp_path):
    task_id = _finished_windows_task(tmp_path, RESULT)
    body = api.get(f"/api/tasks/{task_id}/results/histogram").json()
    assert [h["name"] for h in body["histograms"]] == ["ndi", "NatWalkInd"]   # not the label
    assert body["row_unit"] == "windows"
    body = api.get(f"/api/tasks/{task_id}/results/geo?value_col=ndi").json()
    assert body["row_unit"] == "windows" and body["state_rule"] == "longest_episode"
    by_state = {b["state_fips"]: b for b in body["by_state"]}
    # A7's two windows both count in the state of A7's longest episode (19)
    assert by_state == {"19": {"state_fips": "19", "count": 2, "mean": 2.0},
                        "17": {"state_fips": "17", "count": 1, "mean": 4.0}}
    resp = api.get(f"/api/tasks/{task_id}/results/geo?value_col=window")
    assert resp.status_code == 400
