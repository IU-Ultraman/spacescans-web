/**
 * Output level of a linkage task: what one row of result.csv stands for.
 *
 * "participant" (the default since phase D): one row per participant id in
 * the upload, each exposure averaged over all of that participant's location
 * episodes, weighted by the days that contribute a value. "episode": one row
 * per uploaded row (location episode), the shape every task had before.
 *
 * Kept free of React and of `@/` imports so scripts/*.test.mjs can load the
 * tsc-emitted JS directly (npm run check:lib).
 */
export type OutputLevel = "participant" | "episode";

export const OUTPUT_LEVELS: readonly OutputLevel[] = ["participant", "episode"];

export const DEFAULT_OUTPUT_LEVEL: OutputLevel = "participant";

export function isOutputLevel(value: unknown): value is OutputLevel {
  return value === "participant" || value === "episode";
}

/**
 * The level a task's results describe: the first valid candidate, in the
 * order given (results response first, then the task's saved config).
 * Results from before participant-level output existed carry no level and
 * were computed per location episode, so that is the fallback.
 */
export function resultLevel(...candidates: unknown[]): OutputLevel {
  for (const c of candidates) if (isOutputLevel(c)) return c;
  return "episode";
}

export const OUTPUT_LEVEL_INFO: Record<
  OutputLevel,
  { label: string; short: string; explain: string }
> = {
  participant: {
    label: "One row per participant",
    short: "per participant",
    explain:
      "Each exposure is averaged over all of a participant's location episodes, weighted by the days that contribute a value.",
  },
  episode: {
    label: "One row per location episode",
    short: "per location episode",
    explain:
      "One row for each row of your upload, with your own columns kept next to the exposures.",
  },
};

/**
 * Exposure windows. A task may carry, next to its cohort, a table of periods
 * per participant (each trimester of a pregnancy, a calendar year). Its result
 * then has one row per participant and window. The output level stays
 * "participant"; the server marks such a result with row_unit "windows".
 */
export type RowKind = OutputLevel | "window";

/** What one row of a result is: a window when any of `rowUnits` (the results
 *  response's row_unit, the task's result_row_unit) says "windows", else the
 *  level. */
export function rowKind(level: OutputLevel, ...rowUnits: unknown[]): RowKind {
  return rowUnits.some((u) => u === "windows") ? "window" : level;
}

export const WINDOW_INFO: { label: string; short: string; explain: string } = {
  label: "One row per participant and window",
  short: "per participant and window",
  explain:
    "Each exposure is averaged over the participant's location episodes within each exposure window, weighted by the days that contribute a value.",
};

/** Label, short form and explanation of a row kind. */
export function rowInfo(kind: RowKind): { label: string; short: string; explain: string } {
  return kind === "window" ? WINDOW_INFO : OUTPUT_LEVEL_INFO[kind];
}

/** The summary the server returns for an uploaded windows table
 *  (POST /api/tasks/{id}/windows; the task's windows_summary). */
export interface WindowsSummary {
  filename: string;
  row_count: number;
  participants: number;
  labels: number;
  date_range?: { min: string | null; max: string | null };
  sub_episodes: number;
  windows_without_episodes: number;
  windows_unknown_pid: number;
  participants_without_windows: number;
}

/** What the user should know before running with these windows: windows that
 *  will have no values and participants that will not be in the result. */
export function windowsNotes(summary: WindowsSummary): string[] {
  const notes: string[] = [];
  const n = (count: number, one: string, many: string) =>
    `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
  const unknown = summary.windows_unknown_pid;
  const uncovered = summary.windows_without_episodes - unknown;
  if (unknown > 0) {
    notes.push(
      `${n(unknown, "window names", "windows name")} a participant id that is not in the cohort and will have no values. Check that both files spell ids the same way.`,
    );
  }
  if (uncovered > 0) {
    notes.push(
      `${n(uncovered, "window shares", "windows share")} no day with a location episode of ${uncovered === 1 ? "its" : "their"} participant and will have no values.`,
    );
  }
  if (summary.participants_without_windows > 0) {
    notes.push(
      `${n(summary.participants_without_windows, "participant of the cohort has", "participants of the cohort have")} no window and will not be in the result.`,
    );
  }
  return notes;
}

/** "participant(s)", "location episode(s)" or "window(s)". */
export function unitNoun(kind: RowKind, count: number): string {
  const one =
    kind === "participant" ? "participant" : kind === "window" ? "window" : "location episode";
  return count === 1 ? one : `${one}s`;
}

/** "1,234 participants" / "1 location episode" / "12 windows". */
export function countLabel(kind: RowKind, count: number): string {
  return `${count.toLocaleString("en-US")} ${unitNoun(kind, count)}`;
}

/**
 * Whether the results map can be drawn. At episode level the server groups
 * result rows by their own state_fips column. At participant level result.csv
 * holds only pid and the exposures; the server places each participant in the
 * state of their longest location episode (ties: the most recent start), so
 * what matters is whether the uploaded cohort had a state_fips column.
 * Unknown columns (still loading, or a task without an upload summary) count
 * as present, so the map is not replaced by the explanation on every refresh.
 */
export function hasStateColumn(
  level: OutputLevel,
  resultColumns: readonly string[] | null | undefined,
  cohortColumns: readonly string[] | null | undefined,
): boolean {
  const columns = level === "participant" ? cohortColumns : resultColumns;
  return columns ? columns.includes("state_fips") : true;
}

/** Share of rows with a value (the linkage rate at the output's level), or
 *  null when there are no rows. */
export function linkageRate(summary: { non_null: number; null_count: number }): number | null {
  const total = summary.non_null + summary.null_count;
  return total > 0 ? summary.non_null / total : null;
}
