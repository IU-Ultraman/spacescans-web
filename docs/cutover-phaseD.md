# Phase D cutover (2026-10-19): participant-level output, registered datasets

Done on 2026-10-19 by the project lead on the author's go-ahead ("推送、发布和切换 … 开始吧").
It moved the live app from web bcebc8f + spacescans d92f7a3 to web 4d2a636 + spacescans
fff65b7 (0.3.0): participant-level output by default, registered and shared datasets with
feature uploads, and the review fixes (uploads refused when their content is a GDAL VRT,
upload size capped during receipt, custom-raster weights independent of the first file's
nodata).

What changes on the volume: at startup the backend writes a `dataset.json` record next to
every earlier upload (private, owned by its user); nothing is moved or deleted, and the old
image ignores the extra file. New tasks default to participant level; earlier tasks keep
their episode-level results. Catalog C3 cache keys are unchanged; custom-raster weights get a
new tag (`CUSTOMGRIDND_`), so earlier custom-raster entries are recomputed once.

Order used: the package `main` pushed (fff65b7, CI green: test, test extras, R CMD check);
the candidate images built from a `git archive` of the web commit (the same context as
`docker compose build`); a rehearsal on a COPY of the live volume (port 8200, data root
read-only); then the live switch: running images tagged for rollback, no task running or
queued, the web `main` fast-forwarded (so `configs/` matches the new package before the
backend starts), the candidates tagged `latest`, `docker compose up -d backend` and then
`frontend`, the smoke checks, and `git push origin main`.

## Rollback

Both previous images are tagged: `spacescans-web-backend:pre-phaseD-d92f7a3` (image 4722a449b631)
and `spacescans-web-frontend:pre-phaseD-bcebc8f` (image 7c2a62a7da26).

```bash
cd spacescans-web
git checkout bcebc8f -- configs          # the templates the old package checks at startup
docker tag spacescans-web-backend:pre-phaseD-d92f7a3 spacescans-web-backend:latest
docker tag spacescans-web-frontend:pre-phaseD-bcebc8f spacescans-web-frontend:latest
docker compose up -d backend frontend
```

then revert the web commits after bcebc8f (or reset a local branch) so that the next
`docker compose build` does not bring phase D back. Tasks and datasets created after the
cutover stay on the volume; the old app does not list registered datasets created through
`/api/datasets` (32-hex folders) and cannot open participant-level results.

## What was checked

Images now running: backend `bbd1a4339849` (spacescans fff65b7, 0.3.0; pandas 3.0.5, pyarrow
26.0.0; every pin of `backend/constraints.txt` matched; PID 1 `docker-init`), frontend
`245b36eac960` (`NEXT_PUBLIC_API_URL` from `.env`). Backend recreated 15:19:25 EDT and frontend
15:20:39 EDT on 2026-10-19, with no task running or queued.

Rehearsal on a copy of the live volume (1.1 GB, 174 task folders, 7 users), the candidate
backend on port 8200 with the data root read-only; the copy was deleted afterwards:

- all 26 finished tasks readable, all at episode level; the results, preview and map
  endpoints answer for the earlier tasks of the throwaway account `paper-figures`;
- 5 earlier uploads got their `dataset.json` at startup; the 2 under `user-999` and
  `user-9998` belong to no user in the database and stay invisible; `paper-figures` sees
  its upload, private and ready;
- noise + walkability on the 10k cohort of an earlier smoke task, at episode level: both C3
  steps hit the existing cache entries (`3b628c95__BG__b270m__r25m`,
  `3b628c95__BG_NOISE__b270m`) and every value equals the earlier task's (max |diff| 0,
  10,002 rows);
- the same cohort at participant level with the earlier upload: 5,055 rows for 5,055
  participants, cache hits as above, noise equal to the day-weighted mean of the episode
  values (2.1e-14);
- an upload whose content is a GDAL VRT named `.tif`: 400.

Live smoke (as `paper-figures`): the earlier upload listed; the 5 earlier finished tasks'
results, preview and map endpoints answer; noise on the 300-episode cohort of
`cutover-smoke-new-182742` at participant level finished in 9 s with 154 rows for 154
participants. The task stays in that account. The frontend answers on `/` and `/login`.

## Release upgrade (2026-10-23): spacescans 0.3.0 from the release tag

On the author's go-ahead ("升级到正式发布版") the live app moved from spacescans fff65b7 to the
released 0.3.0 (tag v0.3.0, commit 374d7c6, also on PyPI as `spacescans`). Between the two
the package gained the duckdb < 2 cap and the pandas 3.1 FileNotFoundError fix, the 7
remaining mirror files became `available` in its data manifest, and the distribution was
renamed from `spacescans-pipeline` to `spacescans`; its config templates did not change.
Web commit 1dd8e77 follows the rename (Dockerfile install spec and requirements filter,
requirements.txt, tests, messages).

Checked before the switch: the web backend suite with the PyPI wheel installed (623 passed,
the known health-probe failure that needs real paths, 2 skips); the candidate image
`spacescans-web-backend:rel-1dd8e77` (8cc6a96c3c37) reports dist-info
`spacescans-0.3.0.dist-info` at commit 374d7c6, no `spacescans_pipeline` dist-info, and every
`constraints.txt` pin; in an isolated container (empty volume, data read-only) a
participant-level noise task on the committed synth_1k cohort finished in 9 s with 510 rows
for 510 participants.

Switched at 15:21 EDT with no task running or queued: backend 8cc6a96c3c37, frontend
`spacescans-web-frontend:rel-1dd8e77` (f7f4e64ac662). Live smoke as `paper-figures`: the
earlier upload listed, the 6 earlier finished tasks' results, preview and map endpoints
answer, noise on the 300-episode cohort at participant level finished in 6 s with 154 rows
for 154 participants.

The image check of step 7 now looks for `spacescans-*.dist-info` (not
`spacescans_pipeline-*`). Rollback to the phase-D images (spacescans fff65b7):

```bash
docker tag spacescans-web-backend:phaseD-4d2a636 spacescans-web-backend:latest
docker tag spacescans-web-frontend:phaseD-4d2a636 spacescans-web-frontend:latest
docker compose up -d backend frontend
```

then revert 1dd8e77 so that the next build does not bring 0.3.0 back.

## Release upgrade (2026-10-25): spacescans 0.3.1 with worker processes

On the author's go-ahead ("线上 web 升级到 0.3.1，默认 4 个 worker") the live app moved from
spacescans 0.3.0 (374d7c6) to 0.3.1 (tag v0.3.1, commit 3010689, on PyPI). 0.3.1 adds
`engine.workers`: the polygon-overlap weights (block groups, tracts, ZCTAs, counties) and the
ACAG NetCDF files are computed by that many worker processes, with the same Step 1 output as
one process. Web commit b5f527b passes `SPACESCANS_PIPELINE_WORKERS` (compose default 4) into
the run context when the package has the `workers` flag. Commit 5021bd0 moves
`SPACESCANS_REF` to 3010689.

Checked before the switch:
- The web backend suite: 630 passed, plus the known health-probe failure. This was run once
  with PyPI 0.3.0 and once with the 0.3.1 branch installed. A runner test asserts that every
  rendered config carries `engine.workers` 4 with 0.3.1 and none with 0.3.0.
- The candidate image `spacescans-web-backend:rel-5021bd0` (743a041205a2) reports
  `spacescans-0.3.1.dist-info` at commit 3010689, the `workers` flag, and all 49
  `constraints.txt` pins.
- Isolated containers: an empty volume, the data mounted read-only, `--oom-score-adj 500`,
  `SPACESCANS_PIPELINE_WORKERS=4`.
  - Walkability on synth_1k at participant level finished in 18 s with 510 rows for 510
    participants. Both configs carried `workers: 4`, and Step 1 logged "569 tiles with work
    in 32 chunks on 4 worker processes".
  - ACAG on synth_100k at episode level finished in 1,232 s. The paper's single-process run
    in this environment took 2,229 s. The ACAG run peaked at 19.3 GiB summed over processes
    (21.9 GiB cgroup `memory.peak`, page cache included) of 23.4 GiB, with no OOM kill. It
    wrote 99,549 result rows, the same count as the paper's 100k run
    (`paper-RT-100k-acag-r1`): episodes without any ACAG cell have no row in either.

Switched at 19:39 EDT, with no task running or queued: backend 743a041205a2; the frontend is
unchanged (f7f4e64ac662, also tagged `rel-5021bd0`). After the switch:
- `/api/health` answers ok; the container has `SPACESCANS_PIPELINE_WORKERS=4` and spacescans
  0.3.1.
- A walkability task on synth_1k in the live container (participant level, task
  `paper-relcheck-wi-1k`, removed afterwards) finished in 16.9 s with 510 rows, `workers: 4`
  in both configs, and four workers in Step 1.

Fewer workers without a rollback: set `SPACESCANS_PIPELINE_WORKERS=1` (or 2) in `.env`, then
`docker compose up -d backend`. Rollback to 0.3.0 (the env variable is then ignored):

```bash
docker tag spacescans-web-backend:rel-1dd8e77 spacescans-web-backend:latest
docker compose up -d backend
```

then revert 5021bd0 so that the next build does not bring 0.3.1 back.

## Release upgrade (2026-10-26): spacescans 0.3.2, workers for every Step 1

On the author's go-ahead (2026-10-26, to "upgrade the live web to 0.3.2") the live app moved
from spacescans 0.3.1 (3010689) to 0.3.2 (tag v0.3.2, commit 7827bdc, on PyPI). 0.3.2 runs the
spatial computation (Step 1) of every catalog source in `SPACESCANS_PIPELINE_WORKERS` worker
processes (4 here): the grid weights of noise, VIIRS, TEMIS, ACAG and custom grids, the NHD
and TIGER searches, and, as in 0.3.1, the polygon overlap. ACAG's NetCDF files are decoded in
workers as before, and TEMIS's daily HDF4 files when no converted copy covers the request. The
Step 1 output is the same as with one process. Web commit f80404d moves `SPACESCANS_REF` to
7827bdc and updates the comments and DOCKER.md; the runner code is unchanged.

Checked before the switch:
- The web backend suite with the 0.3.2 wheel: 630 passed, plus the known health-probe failure.
- The candidate image `spacescans-web-backend:rel-f80404d` (27c927f68e6b) reports spacescans
  0.3.2 installed from commit 7827bdc, the `workers` flag, and all 49 `constraints.txt` pins.
- An isolated container: an empty volume, the data mounted read-only, `--init`,
  `--oom-score-adj 500`, `SPACESCANS_PIPELINE_WORKERS=4`. Every run ended with exit code 0 and
  no OOM kill, every config carried `workers: 4`, and each Step 1 logged its worker processes.
  The paper's single-process runs in this environment are the comparison (Table 2, and
  Supplementary Table S1 for 10k):

  | Run | Time (s) | Paper, one process (s) | Rows | Peak, summed over processes (GiB) |
  |---|---|---|---|---|
  | Walkability, synth_1k, participant level | 18.8 | — | 510 | 6.4 |
  | Noise, synth_100k, episode level | 32.4 | 84.9 | 100,000 | 4.2 |
  | VIIRS, synth_100k, episode level | 42.1 | 96.6 | 100,000 | 8.1 |
  | NHD, synth_100k, episode level | 161.3 | 387.2 | 100,000 | 3.4 |
  | TIGER, synth_100k, episode level | 164.5 | 406.5 | 100,000 | 6.9 |
  | TEMIS, synth_10k, episode level | 36.6 | 34.6 | 10,002 | 9.5 |

  Walkability took 18 s in the same check of 0.3.1. The row counts equal those of the paper's
  runs (`paper-RT-100k-<key>-r1`, `paper-RT-10k-temis-r3`). TEMIS took about as long as with one
  process: 27.4 of its 34.6 s are Step 2, which reads the converted parquet in one process. The
  cgroup's `memory.peak` reached 21.4 GiB of 23.4 GiB over the six runs, page cache included.

Switched at 07:53 EDT, with no task running or queued: backend 27c927f68e6b; the frontend is
unchanged (f7f4e64ac662, also tagged `rel-f80404d`). After the switch:
- `/api/health` answers ok; the container has `SPACESCANS_PIPELINE_WORKERS=4` and spacescans
  0.3.2.
- Tasks in the live container, with four workers, exit code 0 and no OOM kill:
  - walkability on synth_1k at participant level (task `paper-relcheck-wi-1k`): 510 rows in
    2.1 s, its Step 1 weights served from the cache;
  - noise on a copy of synth_10k whose participant ids carry a new prefix, so the cache could
    not serve it (task `paper-relcheck-noise-10k`): 10,002 rows in 14.8 s, `workers: 4` in both
    configs, and Step 1 logged "3 chunks on 4 worker processes".

  The two task folders, three files under `/tmp` and the cache entry
  `3709a9e4__BG_NOISE__b270m` (parquet and meta.json) from these checks are still in the live
  container; they hold synthetic data only.

Fewer workers without a rollback: set `SPACESCANS_PIPELINE_WORKERS=1` (or 2) in `.env`, then
`docker compose up -d backend`. Rollback to 0.3.1:

```bash
docker tag spacescans-web-backend:rel-5021bd0 spacescans-web-backend:latest
docker compose up -d backend
```

then revert f80404d so that the next build does not bring 0.3.2 back.

## Release upgrade (2026-10-27): spacescans 0.3.3, the bridge interrupt fix

On the author's go-ahead ("把 web 升到 0.3.3") the live app moved from spacescans 0.3.2
(7827bdc) to 0.3.3 (tag v0.3.3, commit e8f99b6, on PyPI). 0.3.3 only changes how the Python
bridge, which the R package talks to, handles SIGINT/SIGTERM on Python 3.13 and later; the web
does not use the bridge, so the runners and every config are unchanged. Web commit 9bd76aa
moves `SPACESCANS_REF` to e8f99b6 and DOCKER.md's example.

Checked before the switch:
- The candidate image `spacescans-web-backend:rel-9bd76aa` (39c559abbda7) reports spacescans
  0.3.3 installed from commit e8f99b6, the `workers` flag, and all 49 `constraints.txt` pins.
- The web backend suite, run inside the candidate image with the compose mounts (`/configs`,
  the data read-only at `/project`): 617 passed in the image's own `/app`, and the five
  repository-layout tests (`test_data_sources_generated`, `test_install_posture`,
  `test_variable_registry`) pass with the repository mounted; 7 skipped. The health-probe test
  passes with the mounts.
- An isolated container (empty volume, data read-only, `--init`, `--oom-score-adj 500`, no
  network, `SPACESCANS_PIPELINE_WORKERS=4`), driven by the paper's `runtime.py`: noise on
  synth_1k, cold 8.0 s and cached 5.0 s, and walkability on synth_1k, cold 20.5 s (Step 1
  18.5 s on four workers) and cached 1.8 s; every run exit code 0, 1,001 rows, `workers: 4`
  in every config, the cached runs served from the cache.

Switched at 10:25 EDT, with no task running or queued (the task folders' `status.json`:
28 finished, 2 partial, 1 cancelled, none running): backend 39c559abbda7; the frontend is
unchanged (f7f4e64ac662, also tagged `rel-9bd76aa`). After the switch:
- `/api/health` answers ok; PID 1 is `docker-init`; the container has
  `SPACESCANS_PIPELINE_WORKERS=4` and spacescans 0.3.3 with the `workers` flag.
- Noise on synth_1k in the live container (task `paper-RT-1k-noise-r1-w4`, four workers):
  cold 8.5 s, cached 5.0 s, exit code 0, 1,001 rows.

Residue of the checks, synthetic data only, which the lead's tooling may not delete (its
`rm` in the live container is blocked): the task folders `paper-RT-1k-noise-r1-w4`,
`paper-relcheck-wi-1k` and `paper-relcheck-noise-10k` under `/app/data/tasks`, the cache entries
`33eebe32__BG_NOISE__b270m` and `3709a9e4__BG_NOISE__b270m` (parquet and meta.json) under
`/app/data/c3_cache`, and `/tmp/ss_relcheck*` from 2026-10-26. One command removes them:

```bash
docker exec spacescans-web-backend-1 rm -rf /app/data/tasks/paper-RT-1k-noise-r1-w4 \
  /app/data/tasks/paper-relcheck-wi-1k /app/data/tasks/paper-relcheck-noise-10k \
  /app/data/c3_cache/33eebe32__BG_NOISE__b270m.parquet /app/data/c3_cache/33eebe32__BG_NOISE__b270m.meta.json \
  /app/data/c3_cache/3709a9e4__BG_NOISE__b270m.parquet /app/data/c3_cache/3709a9e4__BG_NOISE__b270m.meta.json \
  /tmp/ss_relcheck.py /tmp/ss_relcheck_synth_1k.csv /tmp/ss_relcheck_synth_10k.csv
```

Rollback to 0.3.2:

```bash
docker tag spacescans-web-backend:rel-f80404d spacescans-web-backend:latest
docker compose up -d backend
```

then revert 9bd76aa so that the next build does not bring 0.3.3 back.

## Release upgrade (2026-11-04): spacescans 0.3.5, ontology concepts for registered datasets

On the author's go-ahead ("web 是否升级到 0.3.5 并部署": "是的") the live app moved from
spacescans 0.3.3 (e8f99b6) to 0.3.5 (tag v0.3.5, commit 6d970f6, on PyPI) and to web 56e95e9.
0.3.5 lets a registered dataset, and each of its variables, carry a concept of the Spatial and
Contextual Exposome Ontology (`ontology_id`), checked at registration against the package's
bundled index of the ontology's exposome branch (208 concepts). Web 9a071ad returns it from
`/api/datasets` and shows it in the dataset detail, linked to the node in the Data Catalog; web
56e95e9 moves `SPACESCANS_REF` to 6d970f6 and DOCKER.md's example. The upload form does not set
a concept, so datasets added through it, and every earlier dataset, have none; Python and R
set them. No dependency changed (`constraints.txt` as before). Both images were rebuilt: the
frontend's code changed too.

Checked before the switch:
- The candidate backend `spacescans-web-backend:rel-56e95e9` (943484a2319d) reports spacescans
  0.3.5 installed from commit 6d970f6, 208 ontology concepts, the `workers` flag and all 49
  `constraints.txt` pins. The candidate frontend `spacescans-web-frontend:rel-56e95e9`
  (e9a585cec995) was built with `NEXT_PUBLIC_API_URL` from `.env`.
- The web backend suite inside the candidate image with the compose mounts: 622 passed in the
  image's own `/app` (7 skipped); the five repository-layout tests, which fail there by design,
  pass with the repository mounted, together with `test_datasets_registry_live.py` (64 passed,
  1 skipped).
- Earlier records: the 5 registered datasets of the live volume, mounted read-only into a
  throwaway container of the candidate image, all load and are `ready`; their API form carries
  `ontology_id` (null for all 5).
- An isolated stack (the candidate backend on port 8200 with an empty volume, a frontend built
  for that port on 3001, a throwaway account): a county table uploaded through the form shows no
  concept; after `custom.update_dataset(..., metadata={"ontology_id": "000291"},
  variables=[{"name": "tree_cover", "ontology_id": "000094_2"}])` in the container the API
  returns both concepts, the definition carries `ontology_id` and `value_ontology_ids`, and the
  detail shows "Ontology concept: Meteorological Factor" and, under the variable, "Concept:
  Natural Environment Exposome" (headless Chrome screenshots); the concept link opens the Data
  Catalog with the node selected; an unknown id is refused with the package's message.
- The paper's `runtime.py` in the same candidate container: noise on synth_1k cold 12.9 s and
  cached 5.8 s, walkability cold 34.2 s and cached 1.7 s, four workers, every exit code 0, the
  cached runs served from the cache. These are slower than the 0.3.3 checks, with the engine
  unchanged; the machine was also building images and running other checks (not a benchmark).

Switched at 15:31 EST with no pipeline process in the live container (task folders: 28
finished, 2 partial, 1 cancelled; the 132 experiment entries of older benchmark folders that
still say `running` all report progress 1.0): backend 943484a2319d, frontend e9a585cec995.
After the switch: `/api/health` answers ok; PID 1 is `docker-init`; spacescans 0.3.5 with
`SPACESCANS_PIPELINE_WORKERS=4` and the `workers` flag; the 5 registered datasets are readable
and ready; the frontend answers on `/`, `/login` and `/signup`, and its bundle points at
`localhost:8000`.

Rollback to 0.3.3:

```bash
docker tag spacescans-web-backend:rel-9bd76aa spacescans-web-backend:latest
docker tag spacescans-web-frontend:rel-9bd76aa spacescans-web-frontend:latest
docker compose up -d backend frontend
```

then revert 56e95e9 and 9a071ad so that the next build does not bring 0.3.5 back. A dataset
given a concept under 0.3.5 stays readable: the 0.3.3 image loads such a record (checked on the
isolated stack's dataset) and ignores the concept.

## Release upgrade (2026-11-30): spacescans 0.3.6, exposure windows

On the author's go-ahead (2026-11-30: release 0.3.6, then upgrade the live app) the live app
moved from spacescans 0.3.5 (6d970f6) to 0.3.6 (tag v0.3.6, commit 12a1261, on PyPI) and to web
acd8b96. 0.3.6 adds exposure windows: next to the cohort a task may carry a table with `pid`,
`window`, `startDate` and `endDate`, one row per participant and window, and its result then has
one row per window row, each value averaged over the participant's location episodes within the
window. Web ed21469 adds the upload (`POST` and `DELETE /api/tasks/{id}/windows`), the cut of the
cohort before a run and the result per window; e630780 the block in the wizard's upload step and
the results page; b0389f6 makes a poll of the task log return only the lines after `since`
(times compared as times, `since` escaped by the page); ef114fe stamps the windows log lines as
the other lines are and keeps the `window` label out of the list of exposure columns; acd8b96
moves `SPACESCANS_REF` to 12a1261 and DOCKER.md's example. The package's config templates are
those of 0.3.5 and no dependency changed (`constraints.txt` as before). Both images were rebuilt.

On the volume, a task with windows keeps the uploaded table as `windows.csv`; a run writes
`input_windows.csv` (the cohort cut to the windows, under one key per window row) and
`windows_index.csv` next to it, and the `result_meta.json` of its result carries
`row_unit: windows` and `key_columns`. Earlier tasks are not touched.

Checked before the switch:
- The candidate backend `spacescans-web-backend:rel-acd8b96` (40827499d818) reports spacescans
  0.3.6 installed from commit 12a1261, the `workers` and `windows` flags, 208 ontology concepts
  and all 49 `constraints.txt` pins. The candidate frontend `spacescans-web-frontend:rel-acd8b96`
  (f6f8d676d8d0) was built with `NEXT_PUBLIC_API_URL` from `.env`. Both were built from a
  `git archive` of the web commit.
- The web backend suite inside the candidate image with the compose mounts: 655 passed in the
  image's own `/app` (7 skipped); the five repository-layout tests, which fail there by design,
  pass with the repository mounted, together with `test_datasets_registry_live.py` (64 passed,
  1 skipped).
- A rehearsal on a copy of the live volume (1.1 GB, 179 task folders, 7 users), the candidate
  backend on port 8200 with the data root read-only; the copy was deleted afterwards:
  - all 30 results on the volume read with the candidate's code (28 at episode level, 2 at
    participant level; row units `episodes` and `participants`), the metadata of all 41 tasks
    builds, and all 165 task logs read in full (one holds a record stamped in seconds); a poll
    with `since` answers for the 31 whose first record carries a time;
  - the 5 registered datasets load and are `ready`;
  - as the throwaway account `paper-figures`: the task, preview, map, histogram and log
    endpoints of its 7 finished tasks answer, and a log poll from the last line returns nothing;
  - a frontend built for port 8200, on 3001, driven in headless Chrome with new throwaway
    accounts on the copy: the wizard with a windows file (a table with a repeated label and an
    end before its start is refused with row numbers; the notes for a window without a location
    episode, an id that is not in the cohort and a participant without a window; the episode
    level is not offered; back, remove and replace), the run, and the results page: `pid`,
    `window` and three noise columns for 4 windows, the values of the package's own windows link
    of the same cohort, "3 exposure columns ... over all 4 windows"; during runs of the
    100-participant demo cohort with and without windows no log line was shown twice, and all
    47 log requests of the rehearsal answered 200.
- Rollback readability: the 0.3.5 image on a scratch volume holding the database and one task
  run with windows lists the task and answers its preview, map, histogram, log and download
  without an error. It shows the result as a participant-level table in which `window` is one
  more numeric column.

Switched at 20:00 EST with no task running or queued and no pipeline process in the live
container (task folders: 28 finished, 2 partial, 1 cancelled): backend 40827499d818, frontend
f6f8d676d8d0. After the switch: `/api/health` answers ok; PID 1 is `docker-init`; spacescans
0.3.6 with `SPACESCANS_PIPELINE_WORKERS=4` and the `workers` and `windows` flags; the 5
registered datasets are readable and ready; the frontend answers on `/`, `/login` and `/signup`,
and its bundle points at `localhost:8000`. Live smoke as `paper-figures`, through the wizard in
headless Chrome: a windows task on a five-episode synthetic cohort (noise, 4 windows; task
`622c766e`, kept in that account) finished in 8 s with 4 rows for 4 windows and the expected
values, its 19 log lines each shown once; the endpoints of the account's 7 earlier finished
tasks answer.

Rollback to 0.3.5:

```bash
docker tag spacescans-web-backend:rel-56e95e9 spacescans-web-backend:latest
docker tag spacescans-web-frontend:rel-56e95e9 spacescans-web-frontend:latest
docker compose up -d backend frontend
```

then revert acd8b96, ef114fe, b0389f6, e630780 and ed21469 so that the next build does not bring
0.3.6 back. Tasks run with windows stay on the volume and stay readable (see above); the 0.3.5
app cannot upload a windows table.

## Frontend update (2026-12-02): the upload step shows exposure windows from the start

On the author's go-ahead (2026-12-02: push, then switch the live frontend) the live frontend
moved from the build of acd8b96 to the build of 1df6908. The backend did not change and was not
restarted: image 40827499d818, spacescans 0.3.6, the container of the 2026-11-30 switch.

1df6908 changes the upload step of the new-task wizard in two places. The exposure-windows block
is on the page from the start: what the windows do and the four columns of the file, with the
upload button disabled and the reason next to it until the cohort file is uploaded and validated
(the server checks the windows against the cohort, and that upload creates the task they belong
to), and one sentence in the step's introduction. The box that describes the cohort file is
titled "Cohort CSV format" and has two named parts: the five required columns, and, set apart
and tagged "Optional", `state_fips`, which is not needed for linkage and only draws the results
map. Before, that column sat in a box titled "Required CSV format".

Checked before the switch:
- `check:lib` 34 passed, lint clean, `next build` compiles.
- A build of the commit for port 8200, on 3001, driven in headless Chrome against a backend
  started from the working tree on scratch data, with a new throwaway account there: 28 checks,
  of which the 19 new ones were first seen failing on a build of 7f1da32. Before a cohort is
  uploaded the block, its format table and the disabled upload with its reason are on the page,
  and the format box reads as described above; a cohort with the five required columns only is
  accepted; the windows upload then works, a windows file is accepted and Next leads to the
  settings; no sideways overflow at 1280 px or at 400 px; no console error. The walk of
  2026-11-30 through the wizard, a run and the results page passes unchanged on this build (the
  results page at 400 px is 4 px wider than the screen, as before).
- The release image `spacescans-web-frontend:rel-1df6908` (7897c0752d12), built from a
  `git archive` of the commit: its bundle points at `localhost:8000` and nowhere at port 8200.
  Run on port 3002 against the live backend, as the throwaway account `paper-figures`: the
  dashboard opens, the catalog loads, and the upload step shows the block, the disabled upload
  and the optional `state_fips`. Nothing was uploaded: the page sent no writing request.

Switched at 14:46 EST with no task running or queued (`docker tag ... :latest`, then
`docker compose up -d --no-build --no-deps frontend`): frontend 7897c0752d12; the backend
container is the same one, with the same start time. After the switch `/login` answers 200,
`/api/health` answers ok, and the same look on port 3000 passes, again without a writing
request.

Rollback:

```bash
docker tag spacescans-web-frontend:rel-acd8b96 spacescans-web-frontend:latest
docker compose up -d --no-build --no-deps frontend
```

then revert 1df6908 so that the next build does not bring it back.

## Release upgrade (2026-12-13): spacescans 0.3.7, ACAG from its S3 archive

On the author's go-ahead (2026-12-13: switch the live app to 0.3.7) the live backend and
frontend moved to the builds of 6e57e86: the backend from 40827499d818 (acd8b96, spacescans
0.3.6) to 1700c376e490, the frontend from 7897c0752d12 (1df6908) to 32b1b797518f.

spacescans 0.3.7 fixes the ACAG download: ACAG moved its North American archive from four WashU
Box shared folders, which answered HTTP 404 on 2026-12-11, to a public S3 bucket (`satpmdata`)
linked from the V5.NA.05 page of satpm.org, and `fetch` reads it with a new `s3` download
method. The catalog gives NPS Soundscape Noise (`noise`) the year 2015 (it said 2020); the
rasters, the linkage and every linked value are unchanged. ACAG's licence is CC BY 4.0, after
the provider's V5.NA.05 page. No linkage code changed between 0.3.6 and 0.3.7 (the source diff
is the catalog entry, the data manifest and its schema, and the download code), and no config
template changed.

The web commits: 332d6ae updates the backend's catalog copy (`variable_metadata.json`, `noise`
2015) and its test; 9556e97 moves `SPACESCANS_REF` to 995ba69, the 0.3.7 release commit, and
DOCKER.md's example; 6e57e86 regenerates the Data Setup cards from 0.3.7's manifest, so the
ACAG card names the S3 archive, the V5.NA.05 page and CC BY 4.0. `constraints.txt` is as
before. Nothing on the volume changes format, and earlier tasks are not touched.

Checked before the switch:
- The candidate backend `spacescans-web-backend:rel-6e57e86` (1700c376e490) reports spacescans
  0.3.7 installed from commit 995ba69, the year 2015 for `noise`, the `workers` and `windows`
  flags, 208 ontology concepts and all 49 `constraints.txt` pins. Its catalog copy is
  byte-identical to the package's catalog, and the 25 packaged config templates to `configs/`.
  Its pip and conda package lists equal those of the live image 40827499d818 apart from
  spacescans: 66 other pip entries and 198 conda packages at the same versions. The candidate
  frontend `spacescans-web-frontend:rel-6e57e86` (32b1b797518f) was built with
  `NEXT_PUBLIC_API_URL` from `.env`; its bundle names the S3 archive and no longer the Box
  shares, and points at `localhost:8000` and nowhere at port 8200. Both were built from a
  `git archive` of the commit.
- The web backend suite inside the candidate image with the compose mounts: 655 passed in the
  image's own `/app` (7 skipped); the five repository-layout tests fail there by design. With
  the repository (the same `git archive`) mounted, four of them pass, among them
  `test_committed_json_is_the_generator_output` (the committed cards are what 0.3.7's manifest
  generates); the fifth, `test_requirements_pin_resolves`, skips because it needs a locally
  built wheel (`requirements.txt` did not change, and the image installed from it). With
  `test_datasets_registry_live.py`: 64 passed, 1 skipped. The 24 end-to-end tests marked
  `integration` are deselected by `pytest.ini` and were not run; they exercise the linkage
  code, which 0.3.7 does not change.
- A rehearsal on a copy of the live volume (1.1 GB; 7 accounts, 42 tasks), the candidate
  backend on port 8200 with the data root read-only; the copy was deleted afterwards:
  - every account's tasks, read through the candidate's API with tokens signed by the
    rehearsal's own key: the metadata, status and full log of all 43 tasks (the 42 and the
    rehearsal's smoke task) answer; a log poll from the last record returns nothing for each of
    the 33 with a log; the download, preview, histogram and map of all 32 results answer (28 at
    episode level, 3 at participant level, 1 per window). No request failed;
  - as the throwaway account `paper-figures`: the variable list gives `noise` the year 2015;
    the task, preview, map, histogram and log endpoints of its 8 finished tasks answer; a noise
    task on the package README's cohort (3 participants, 4 location episodes) at participant
    level finished in 10 s with the values of the package's own link of that cohort, to six
    decimals.
- The 5 registered datasets on the volume load with the candidate's code and are ready (the
  live volume mounted read-only). One belongs to `paper-figures`; four belong to user ids 999
  and 9998, which have no account, so no one is shown them.

Switched at 20:33 EST with no task running or queued and no pipeline process in the live
container (task folders: 29 finished, 2 partial, 1 cancelled, 10 not started): both candidates
tagged `latest`, then `docker compose up -d --no-build --no-deps backend frontend`. After the
switch: `/api/health` answers ok; PID 1 is `docker-init`; spacescans 0.3.7 with
`SPACESCANS_PIPELINE_WORKERS=4` and the `workers` and `windows` flags; the frontend answers on
`/`, `/login` and `/signup`, its bundle points at `localhost:8000`, and the Data Setup page
serves the new ACAG card. Live smoke as `paper-figures`: the same noise task (task `10b7c4a7`,
kept in that account) finished in 10 s with the expected values, and the endpoints of the
account's 8 earlier finished tasks answer.

Rollback readability: the 0.3.6 image, on a copy of the volume taken after the switch, reads
all 43 tasks and 32 results, the 0.3.7 smoke task among them, without a failed request; it
lists `noise` with the year 2020, as 0.3.6 did.

Rollback to 0.3.6:

```bash
docker tag spacescans-web-backend:rel-acd8b96 spacescans-web-backend:latest
docker tag spacescans-web-frontend:rel-1df6908 spacescans-web-frontend:latest
docker compose up -d --no-build --no-deps backend frontend
```

then revert 6e57e86, 9556e97 and 332d6ae so that the next build does not bring 0.3.7 back. The
ACAG card would then point at the Box shares again, which no longer answer.

## Release upgrade (2026-12-14): spacescans 0.3.8, FAQSD from the project mirror

On the author's go-ahead (2026-12-14: upgrade the live app to 0.3.8) the live backend and
frontend moved to the builds of f1fc1fa: the backend from 1700c376e490 (6e57e86, spacescans
0.3.7) to f0457b1ad105, the frontend from 32b1b797518f to 9570cccab774.

spacescans 0.3.8 downloads EPA FAQSD from the project's OneDrive mirror: seven yearly archives
for 2013–2019 (6.6 GB, 23.3 GB extracted) instead of 14 files from EPA's server, which streams
at about 0.25 MB/s and cannot resume. The years, the files and every linked value are
unchanged (each archive holds EPA's two files of its year, byte for byte). No terms need
accepting, and `--accept-terms epa-faqsd` is still accepted; `spacescans data import` still
places EPA's `.txt.gz`. No linkage code, config template or catalog entry changed between 0.3.7
and 0.3.8.

f1fc1fa moves `SPACESCANS_REF` to 698e927, the 0.3.8 release commit, with DOCKER.md's example,
and regenerates the Data Setup cards from 0.3.8's manifest; only the FAQSD card changes: its
source, size and files are now the seven archives. The generator learned datasets with several
archives: the fetch command names the dataset key (`scripts/fetch_distribution.sh faqsd` fetches
all seven) and the extract command loops over every archive instead of naming the first. FAQSD's
notes say the files come from the mirror from 0.3.8 and keep EPA as the by-hand route.
`test_data_sources_generated` accepts a fetch command that names the artifact's dataset key.
Nothing on the volume changes format.

Checked before the switch:
- The candidate backend `spacescans-web-backend:rel-f1fc1fa` (f0457b1ad105) reports spacescans
  0.3.8 installed from commit 698e927, FAQSD as a mirror dataset with seven archives, the year
  2015 for `noise`, the `workers` and `windows` flags, 208 ontology concepts and all 49
  `constraints.txt` pins; its catalog copy is byte-identical to the package's. Its pip and conda
  package lists equal those of the live image 1700c376e490 apart from spacescans. The candidate
  frontend `spacescans-web-frontend:rel-f1fc1fa` (9570cccab774) was built with
  `NEXT_PUBLIC_API_URL` from `.env`; its bundle carries the new FAQSD card (the seven archive
  names and `scripts/fetch_distribution.sh faqsd`), no longer the `--accept-terms epa-faqsd`
  note, and points at `localhost:8000` and nowhere at port 8200. Both were built from a
  `git archive` of the commit; the backend build took 17 s (the five hours of the 0.3.7 build
  did not recur).
- The web backend suite inside the candidate image with the compose mounts: 655 passed in the
  image's own `/app` (7 skipped); the five repository-layout tests fail there by design. With
  the repository (the same `git archive`) mounted: 64 passed, 1 skipped
  (`test_requirements_pin_resolves`, which needs a locally built wheel), among them the
  generator's tests (the committed cards are what 0.3.8 generates; the fetch wrapper lists the
  manifest's artifacts).
- A rehearsal on a copy of the live volume (1.1 GB; 7 accounts, 43 tasks), the candidate
  backend on port 8200 with the data root read-only; the copy was deleted afterwards: every
  account's 44 tasks (the 43 and the rehearsal's smoke task) and 33 results read through the
  candidate's API, with tokens signed by the rehearsal's own key, without a failed request; as
  `paper-figures`, the year 2015 for `noise`, the endpoints of its finished tasks, and a noise
  task on the package README's cohort that finished in 10 s with the package's own values.
- The 5 registered datasets on the volume load with the candidate's code and are ready (the
  live volume mounted read-only).

Switched at 13:22 EST with no task running or queued and no pipeline process in the live
container (task folders: 30 finished, 2 partial, 1 cancelled, 10 not started): both candidates
tagged `latest`, then `docker compose up -d --no-build --no-deps backend frontend`. After the
switch: `/api/health` answers ok; PID 1 is `docker-init`; spacescans 0.3.8 with
`SPACESCANS_PIPELINE_WORKERS=4`, the `workers` and `windows` flags and FAQSD from the mirror;
the frontend answers on `/`, `/login` and `/signup`, its bundle points at `localhost:8000`, and
the Data Setup page serves the new FAQSD card. Live smoke as `paper-figures`: the same noise
task (task `15d93217`, kept in that account as `smoke-0.3.8-20261214-1322`; the check script
first named it with the 0.3.7 prefix, and it was renamed) finished in 10 s with the expected
values, and the endpoints of the account's earlier finished tasks answer.

Rollback readability: the 0.3.7 image (`rel-6e57e86`), on a copy of the volume taken after the
switch, reads all 44 tasks and 33 results, the 0.3.8 smoke task among them, without a failed
request.

Rollback to 0.3.7:

```bash
docker tag spacescans-web-backend:rel-6e57e86 spacescans-web-backend:latest
docker tag spacescans-web-frontend:rel-6e57e86 spacescans-web-frontend:latest
docker compose up -d --no-build --no-deps backend frontend
```

then revert f1fc1fa so that the next build does not bring 0.3.8 back. The FAQSD card would
then describe EPA's server again, which still works but streams slowly.

## Release upgrade (2026-12-14): spacescans 0.3.9, later years for five sources

On the author's go-ahead (2026-12-14) the live backend and frontend moved to the builds of
60d3d5b: the backend from f0457b1ad105 (f1fc1fa, spacescans 0.3.8) to aa2c14d2acf3, the frontend
from 9570cccab774 to 6109489c7a80.

spacescans 0.3.9 links later years of five catalog sources: EPA FAQSD Air Quality 2013–2022, ACAG
PM2.5 Composition 2013–2023, TEMIS UV Exposure 2013–2025, VIIRS Nighttime Lights 2013–2021 and the
Neighborhood Deprivation Index 2012–2022 (each was linked for 2013–2019; the index's catalog entry
already said 2012–2022). A run reads only the years a cohort's episodes overlap, and TEMIS years
added to the raw archive are converted to parquet by the next run. Unlike 0.3.8, this release
changes catalog entries, five linkage templates and linkage code, so three things moved together:

- 37fc5a2: the app's copies of the package's catalog (`backend/app/data/variable_metadata.json`)
  and of five `configs/c4` templates, and the Data Setup cards regenerated from 0.3.9's manifest
  (FAQSD ten archives, ACAG through 2023, TEMIS through 2025, VIIRS nine files).
- 60d3d5b: `SPACESCANS_REF` to b4d608b, the 0.3.9 release commit, with DOCKER.md's example.
- The data folder: the later years were added before the switch, files only added (FAQSD 6 files,
  2020–2022 on 2010 census tracts under the standard names; ACAG 1,664; TEMIS 24 year folders;
  VIIRS 2). spacescans 0.3.8 accepts a folder that already holds them, so the live app kept all
  eleven variables usable in between. A data folder with only 2013–2019 is incomplete for FAQSD,
  ACAG, TEMIS and VIIRS under 0.3.9, which then refuses those sources.

`configs/` is mounted into the backend and compared with the packaged templates at start-up, so
the live folder was fast-forwarded to 60d3d5b in the same step as the images, with no restart of
the old backend in between.

Checked before the switch:
- The candidate backend `spacescans-web-backend:rel-60d3d5b` reports spacescans 0.3.9 installed
  from commit b4d608b, the five sources' new years, the year 2015 for `noise`, FAQSD as a mirror
  dataset with ten archives, the `workers` and `windows` flags, 208 ontology concepts and all 49
  `constraints.txt` pins; its catalog copy is byte-identical to the package's. Its pip and conda
  package lists equal those of the live image f0457b1ad105 apart from spacescans. With the live
  data folder mounted read-only it finds all eleven variables usable. The candidate frontend
  `spacescans-web-frontend:rel-60d3d5b` was built with `NEXT_PUBLIC_API_URL` from `.env`; its
  bundle carries the new cards, no longer the seven-archive text, and points at `localhost:8000`.
  Both were built from a `git archive` of the commit (backend 32 s, frontend 50 s).
- The web backend suite inside the candidate image with the new configs: 655 passed (7 skipped);
  the five repository-layout tests fail there by design. With the repository mounted: 64 passed,
  1 skipped.
- A rehearsal on a copy of the live volume (1.1 GB; 7 accounts, 44 tasks), the candidate on port
  8200 with the new configs and the data folder read-only; the copy was deleted afterwards: the
  API reports the new years; every account's 46 tasks (the 44 and the rehearsal's two) and 35
  results read without a failed request; a noise task on the package README's cohort finished in
  20 s with the package's values; a later-years task (the deprivation index and TEMIS, one
  location, four episodes from 2019-07 to 2025-12) finished in 140 s with the values checked
  against the raw files beforehand, the index empty for 2024–2025 where it ends.

Switched at 18:15 EST with no task running or queued and no pipeline process in the live
container (task folders: 31 finished, 2 partial, 1 cancelled, 10 not started): the live folder
fast-forwarded to 60d3d5b, both candidates tagged `latest`, then
`docker compose up -d --no-build --no-deps backend frontend`. After the switch: `/api/health`
answers ok; PID 1 is `docker-init`; spacescans 0.3.9 with `SPACESCANS_PIPELINE_WORKERS=4`; the
eleven variables usable; the frontend answers on `/`, `/login` and `/signup` and serves the new
cards. Live smoke as `paper-figures`: the noise task (`smoke-0.3.9-…`) finished in 15 s and the
later-years task (`smoke-0.3.9-later-years-…`) in 216 s, both with the expected values; that
second run converted the TEMIS years 2020–2025 to parquet in the data folder (52 files now, four
variables by thirteen years). The endpoints of the account's earlier finished tasks answer.

Rollback readability: the 0.3.8 image (`rel-f1fc1fa`) with the configs of f1fc1fa, on a copy of
the volume taken after the switch, starts with the extended data folder and reads all 46 tasks
and 35 results, the two 0.3.9 smoke tasks among them, without a failed request.

Rollback to 0.3.8 (the images and the configs together):

```bash
git checkout f1fc1fa -- configs backend/app/data/variable_metadata.json
docker tag spacescans-web-backend:rel-f1fc1fa spacescans-web-backend:latest
docker tag spacescans-web-frontend:rel-f1fc1fa spacescans-web-frontend:latest
docker compose up -d --no-build --no-deps backend frontend
```

then revert 37fc5a2 and 60d3d5b so that the next build does not bring 0.3.9 back. The later-year
files in the data folder can stay: 0.3.8 ignores them.
