/**
 * Columns produced by the cohort upload or by geocoding — never an "exposure"
 * computed by the pipeline. Mirrors `backend/app/task_manager.py::INPUT_COLS`
 * so the frontend agrees with the backend on what to skip in histograms /
 * choropleths / column-summary stats.
 */
export const INPUT_COLUMNS: ReadonlySet<string> = new Set([
  "pid",
  "episode_id",
  "startDate",
  "endDate",
  "longitude",
  "latitude",
  "state_fips",
  "county_fips",
  "tract_geoid",
  "bg_geoid",
]);

/**
 * Whether a result.csv column holds a linked value. Not the cohort's own
 * columns above, and not a key column of the result: the results preview's
 * `key_columns`, which for a result with exposure windows names the `window`
 * label next to `pid`. A column that merely has that name in a result without
 * windows (a registered dataset's own variable) is an exposure.
 */
export function isExposureColumn(
  name: string,
  keyColumns?: readonly string[] | null,
): boolean {
  return !INPUT_COLUMNS.has(name) && !(keyColumns ?? []).includes(name);
}
