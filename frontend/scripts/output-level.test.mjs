// Output-level helpers (src/lib/output-level.ts), via the tsc-emitted JS.
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_OUTPUT_LEVEL,
  OUTPUT_LEVEL_INFO,
  isOutputLevel,
  resultLevel,
  unitNoun,
  countLabel,
  hasStateColumn,
  linkageRate,
  rowKind,
  rowInfo,
  windowsNotes,
} from "../.next-check/lib/output-level.js";
import { isExposureColumn } from "../.next-check/lib/result-columns.js";

test("participant is the default", () => {
  assert.equal(DEFAULT_OUTPUT_LEVEL, "participant");
  assert.ok(isOutputLevel("episode") && isOutputLevel("participant"));
  assert.ok(!isOutputLevel("patient") && !isOutputLevel(undefined));
  assert.match(OUTPUT_LEVEL_INFO.participant.explain, /weighted by the days/);
});

test("the level of a result: first valid candidate, else episode (pre-phase-D results)", () => {
  assert.equal(resultLevel("participant", "episode"), "participant");
  assert.equal(resultLevel(undefined, "participant"), "participant");
  assert.equal(resultLevel(null, "patient"), "episode");
  assert.equal(resultLevel(), "episode");
});

test("nouns and counts", () => {
  assert.equal(unitNoun("participant", 1), "participant");
  assert.equal(unitNoun("participant", 2), "participants");
  assert.equal(unitNoun("episode", 1), "location episode");
  assert.equal(countLabel("episode", 1234), "1,234 location episodes");
  assert.equal(countLabel("participant", 0), "0 participants");
});

test("map rule: participant level asks the cohort, episode level the result", () => {
  // Participant level: result.csv has only pid + exposures; the cohort decides.
  assert.equal(hasStateColumn("participant", ["pid", "ndi"], ["pid", "state_fips"]), true);
  assert.equal(hasStateColumn("participant", ["pid", "ndi"], ["pid", "startDate"]), false);
  assert.equal(hasStateColumn("participant", ["pid", "ndi"], null), true); // unknown: try
  // Episode level: the result rows carry the cohort's columns.
  assert.equal(hasStateColumn("episode", ["pid", "state_fips", "ndi"], ["pid"]), true);
  assert.equal(hasStateColumn("episode", ["pid", "ndi"], ["pid", "state_fips"]), false);
  assert.equal(hasStateColumn("episode", undefined, undefined), true);
});

test("exposure windows: a result's rows are windows when the server says so", () => {
  assert.equal(rowKind("participant", "windows"), "window");
  assert.equal(rowKind("participant", undefined, "windows"), "window");
  assert.equal(rowKind("participant", "participants", undefined), "participant");
  assert.equal(rowKind("episode"), "episode");
  assert.equal(unitNoun("window", 1), "window");
  assert.equal(countLabel("window", 2040), "2,040 windows");
  assert.equal(rowInfo("window").label, "One row per participant and window");
  assert.equal(rowInfo("participant").label, OUTPUT_LEVEL_INFO.participant.label);
});

test("exposure windows: what the wizard says before a run", () => {
  const base = {
    filename: "w.csv", row_count: 5, participants: 4, labels: 2, sub_episodes: 4,
    windows_without_episodes: 0, windows_unknown_pid: 0, participants_without_windows: 0,
  };
  assert.deepEqual(windowsNotes(base), []);
  const notes = windowsNotes({
    ...base, windows_without_episodes: 3, windows_unknown_pid: 1, participants_without_windows: 2,
  });
  assert.equal(notes.length, 3);
  assert.match(notes[0], /^1 window names a participant id that is not in the cohort/);
  assert.match(notes[1], /^2 windows share no day with a location episode of their participant/);
  assert.match(notes[2], /^2 participants of the cohort have no window/);
});

test("exposure windows: the window label is a key of the result, not an exposure", () => {
  const keys = ["pid", "window"];                       // the preview's key_columns
  assert.equal(isExposureColumn("window", keys), false);
  assert.equal(isExposureColumn("pid", keys), false);
  assert.equal(isExposureColumn("l50dba_exi", keys), true);
  // without windows, a dataset's column that happens to be named "window" is an exposure
  assert.equal(isExposureColumn("window", ["pid"]), true);
  assert.equal(isExposureColumn("window", undefined), true);
  // the cohort's own columns never are
  assert.equal(isExposureColumn("state_fips", []), false);
  assert.equal(isExposureColumn("pid", null), false);
});

test("linkage rate is the share of output rows with a value", () => {
  assert.equal(linkageRate({ non_null: 3, null_count: 1 }), 0.75);
  assert.equal(linkageRate({ non_null: 0, null_count: 0 }), null);
});
