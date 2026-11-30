"""Exposure windows of a task: the periods, per participant, to average exposures over.

By default a task returns one row per participant, each exposure averaged over all of the
participant's location episodes. A task may also carry a windows table, uploaded next to the
cohort, with one row per participant and window (the trimesters of a pregnancy, the year
before a diagnosis, each calendar year)::

    pid, window, startDate, endDate

Its result then has one row per row of that table, in its order: ``pid``, ``window`` and the
variables, each averaged over the participant's location episodes within that window,
weighted by contributing days. A window that no location episode of its participant
overlaps, or whose id is not in the cohort, keeps its row with missing values.

The package does the work (``spacescans.windows``): :func:`prepare` cuts the cohort to the
windows and gives each window row a key in place of the participant id; the runners link
that cut cohort at participant level exactly as they link any cohort; :func:`collapse_result`
turns the keys of the merged table back into ``pid`` and ``window``. No runner changes.

Files in the task directory:

* ``windows.csv``: the uploaded table (its id column spelled ``pid``), kept until the user
  removes it or uploads another cohort;
* ``input_windows.csv``: the cut cohort the runners read instead of ``input.csv``
  (:func:`pipeline_csv`), written by :func:`prepare` when a run is dispatched;
* ``windows_index.csv``: ``key``, ``pid``, ``window``, one row per window row.

Nothing here logs or returns a value of either table (an id, a label, a date): messages
carry column names, row numbers and counts.
"""
from __future__ import annotations

import io
import json
from collections.abc import Iterable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

WINDOWS_FILE = "windows.csv"
PIPELINE_FILE = "input_windows.csv"
INDEX_FILE = "windows_index.csv"
#: What one row of a windows result is, for labels (``result_meta.json``'s ``row_unit``).
ROW_UNIT = "windows"
#: The key columns of a windows result.
KEY_COLUMNS: tuple[str, str] = ("pid", "window")
#: The summary fields taken from the cut's counts (``spacescans.windows.Expansion.stats``).
_SUMMARY_STATS = ("sub_episodes", "windows_without_episodes", "windows_unknown_pid",
                  "participants_without_windows")


class WindowsTaskError(ValueError):
    """A windows table that cannot be used, or a task that cannot run with one."""


def _windows():
    """``spacescans.windows``; a pipeline from before exposure windows is refused with words."""
    import spacescans

    if not spacescans.capabilities().get("flags", {}).get("windows"):
        raise WindowsTaskError(
            "exposure windows are not available: this deployment needs a newer spacescans "
            f"pipeline (installed: {getattr(spacescans, '__version__', 'unknown')})")
    from spacescans import windows

    return windows


def has_windows(task_dir: Path) -> bool:
    """True when the task carries a windows table."""
    return (Path(task_dir) / WINDOWS_FILE).is_file()


def pipeline_csv(task_dir: Path) -> Path:
    """The cohort file the runners convert and the participant merge reads ids from.

    The cut cohort when the task has windows and a run prepared it, else ``input.csv``.
    """
    task_dir = Path(task_dir)
    cut = task_dir / PIPELINE_FILE
    if has_windows(task_dir) and cut.is_file():
        return cut
    return task_dir / "input.csv"


def _read_text_table(source: Any):
    """A CSV read as text, blanks kept as empty strings (so row numbers match the file)."""
    import pandas as pd

    return pd.read_csv(source, dtype=str, keep_default_na=False)


def _expand(task_dir: Path, table: Any):
    """``spacescans.windows.expand`` of the task's cohort and ``table``."""
    from spacescans.cohort import CohortError

    cohort_csv = Path(task_dir) / "input.csv"
    if not cohort_csv.is_file():
        raise WindowsTaskError("Upload the cohort first: the windows are checked against it")
    try:
        return _windows().expand(_read_text_table(cohort_csv), table)
    except CohortError as exc:
        hint = exc.to_dict().get("hint") if getattr(exc, "code", None) == "no_overlap" else None
        raise WindowsTaskError(f"{exc}; {hint}" if hint else str(exc)) from None


def save_upload(task_dir: Path, content: bytes, filename: str) -> dict[str, Any]:
    """Check an uploaded windows table against the task's cohort and store it.

    The table is decoded as UTF-8 (a byte-order mark is dropped), a ``PATID`` column in any
    case is renamed ``pid``, and it must pass ``spacescans.windows.validate`` and share at
    least one day with a location episode. Returns the summary shown in the wizard:
    ``filename``, ``row_count``, ``participants``, ``labels``, ``date_range`` and the counts
    of the cut (pieces, windows without a location episode, windows whose id is not in the
    cohort, cohort participants without a window). Raises :class:`WindowsTaskError` with the
    reasons (row numbers, never values); the task's earlier table, if any, is kept then.
    """
    task_dir = Path(task_dir)
    windows = _windows()
    if not (task_dir / "input.csv").is_file():
        raise WindowsTaskError("Upload the cohort first: the windows are checked against it")
    try:
        table = _read_text_table(io.StringIO(content.decode("utf-8-sig")))
    except UnicodeDecodeError:
        raise WindowsTaskError("The windows file is not UTF-8 text") from None
    except Exception:  # noqa: BLE001 - an unreadable CSV: say so without quoting it
        raise WindowsTaskError("The windows file could not be read as a CSV table") from None
    from spacescans.cohort import find_id_alias

    alias = find_id_alias([str(c) for c in table.columns])
    if alias is not None:
        table = table.rename(columns={alias: "pid"})
    report = windows.validate(table)
    if not report.ok:
        raise WindowsTaskError("; ".join(i.message for i in report.errors))
    expansion = _expand(task_dir, table)

    tmp = task_dir / (WINDOWS_FILE + ".tmp")
    table.to_csv(tmp, index=False, lineterminator="\n")
    tmp.replace(task_dir / WINDOWS_FILE)
    _clear_derived(task_dir)
    return {
        "filename": filename,
        "row_count": report.n_rows,
        "participants": report.n_participants,
        "labels": report.n_labels,
        "date_range": dict(report.date_range),
        **{k: int(expansion.stats[k]) for k in _SUMMARY_STATS},
    }


def _clear_derived(task_dir: Path) -> None:
    for name in (PIPELINE_FILE, INDEX_FILE):
        (Path(task_dir) / name).unlink(missing_ok=True)


def remove(task_dir: Path) -> bool:
    """Delete the task's windows table and what a run derived from it. False if it had none."""
    task_dir = Path(task_dir)
    had = has_windows(task_dir)
    (task_dir / WINDOWS_FILE).unlink(missing_ok=True)
    _clear_derived(task_dir)
    return had


def _log(task_dir: Path, level: str, msg: str, **fields: Any) -> None:
    """Append a message line to the task's log, stamped as its other message lines are (a
    UTC ISO 8601 string: the task page shows it as the line's time and polls with it)."""
    record = {"ts": datetime.now(timezone.utc).isoformat(), "level": level, "source": "windows",
              "msg": msg, **fields}
    with (Path(task_dir) / "logs.jsonl").open("a") as f:
        f.write(json.dumps(record) + "\n")


def prepare(task_dir: Path, *, level: str,
            value_columns: Iterable[str] = ()) -> dict[str, int] | None:
    """Write the cut cohort and the index for a run; None when the task has no windows.

    Called when a task is dispatched, before any runner starts. Without a windows table it
    removes what an earlier run of the task derived, so the runners read ``input.csv``.
    Raises :class:`WindowsTaskError` when the task asks for episode-level output (a windows
    result has one row per participant and window), when a selected exposure has a column
    named ``window`` (the result's label column), or when the table no longer fits the
    cohort. Returns the counts of the cut and logs them (counts only).
    """
    task_dir = Path(task_dir)
    if not has_windows(task_dir):
        _clear_derived(task_dir)
        return None
    if level != "participant":
        raise WindowsTaskError(
            "exposure windows give one row per participant and window; choose "
            "participant-level output, or remove the windows file")
    if KEY_COLUMNS[1] in set(value_columns):
        raise WindowsTaskError(
            "a selected exposure has a column named 'window', the name of the result's "
            "window label; rename that column in the dataset, or run without windows")
    expansion = _expand(task_dir, _read_text_table(task_dir / WINDOWS_FILE))
    pieces = expansion.cohort.copy()
    for col in ("startDate", "endDate"):
        pieces[col] = pieces[col].dt.strftime("%Y-%m-%d")
    pieces.to_csv(task_dir / PIPELINE_FILE, index=False, lineterminator="\n")
    expansion.index.to_csv(task_dir / INDEX_FILE, index=False, lineterminator="\n")
    stats = {k: int(v) for k, v in expansion.stats.items()}
    _log(task_dir, "info",
         f"exposure windows: {stats['windows']} window row(s) for "
         f"{stats['window_participants']} participant(s), {stats['sub_episodes']} piece(s) "
         "of location episodes", event="windows_prepared", **stats)
    for warning in _windows().describe(stats):
        _log(task_dir, "warning", warning["message"], event=warning["code"])
    return stats


def stats(task_dir: Path) -> dict[str, int] | None:
    """The counts of the prepared cut (from the index and the cut cohort), or None."""
    task_dir = Path(task_dir)
    index, cut = task_dir / INDEX_FILE, task_dir / PIPELINE_FILE
    if not (has_windows(task_dir) and index.is_file() and cut.is_file()):
        return None
    idx = _read_text_table(index)
    pieces = _read_text_table(cut)
    return {
        "windows": len(idx),
        "window_participants": int(idx["pid"].nunique()),
        "sub_episodes": len(pieces),
        "windows_without_episodes": len(idx) - int(pieces["pid"].nunique()),
    }


def collapse_result(task_dir: Path, table: Any) -> Any:
    """The merged participant-level table of the cut cohort as one row per window row.

    ``table`` has the window keys in ``pid``; the result has ``pid``, ``window`` and the
    value columns, one row per row of the windows table in its order.
    """
    index = _read_text_table(Path(task_dir) / INDEX_FILE)
    try:
        return _windows().collapse(table, index)
    except ValueError as exc:
        raise WindowsTaskError(f"the windows result could not be assembled: {exc}") from None
