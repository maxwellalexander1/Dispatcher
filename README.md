# dispatcher

![ci](https://github.com/maxwellalexander1/Dispatcher/actions/workflows/ci.yml/badge.svg)

Generic worker/job assignment: nearest free worker per job, Postgres + PostGIS + FastAPI.

## Run

```bash
docker compose up --build -d
```

- app: http://localhost:8001 (`/`, `/health`, `POST /jobs`)
- db: localhost:5432 (from `.env`)

```bash
curl -X POST http://localhost:8001/jobs -H 'Content-Type: application/json' -d '{"lon":-122.42,"lat":37.77}'
# -> {"job_id":1,"worker_id":49,"dist_m":911.56}
```

Fresh DB:

```bash
docker compose down -v && docker compose up --build -d
```

## Tests

### Scope

The suite covers the dispatcher's core contract: nearest-free-worker assignment, worker/job status constraints and foreign keys, HTTP health/root endpoints, input validation, queued-job behavior when no worker is free, concurrent assignment safety, and the performance characteristics of the nearest-free lookup and assignment path.

### Test types

| Type | Location | What it covers |
|---|---|---|
| **Unit** | `tests/test_status.py`, `tests/test_health.py`, `tests/test_nearest.py` | DB `CHECK` and FK constraints, job `queued -> assigned -> done` flow, nearest-first ordering and exclusion of busy workers, FastAPI `/` and `/health` responses. |
| **Concurrency** | `tests/test_race.py`, `tests/test_fixed.py` | 200 jobs submitted by 32 concurrent threads against a pool of free workers; asserts the fixed assigner never double-books a worker and queues the excess jobs. The naive path is kept as an `xfail` proof of the original race. |
| **API** | `postman/dispatcher.postman_collection.json`, `postman/ci.json` | Postman/Newman collection: `GET /`, `GET /health`, `POST /jobs` success, 4xx/405/422 bad-input cases, draining free workers, and returning a queued job (`worker_id: null`) once no worker is free. |
| **Performance** | `scripts/bench_index.py`, `scripts/bench_throughput.py` | Nearest-free lookup with/without the partial GiST index at 100k workers, and naive-vs-fixed throughput + p99 latency + double-booking counts over repeated 200-job runs. |

#### Performance results

- Partial GiST index (`WHERE status = 'free'`): nearest-free lookup dropped from **0.083 ms to 0.024 ms** at 100k workers (3.5x; 10k free / 90k busy).
- Assignment fix cost: **~498 jobs/s naive vs ~236 jobs/s fixed**, with p99 **~153 ms vs ~367 ms**.
- Race correctness: naive double-booked **25-30 workers per 200-job run**; fixed produced **0 doubles across 4 runs**.

### Run everything with one command

```bash
./scripts/test_all.sh
```

This brings up the compose stack, runs `pytest` (unit + concurrency), resets the database to 50 free workers, runs the Newman API collection, and runs both performance benchmarks.

For just the pytest suite:

```bash
DATABASE_URL=postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher .venv/bin/pytest -q
# 9 passed, 1 xfailed
```

### Results

**9 passed, 1 xfailed** (the `xfailed` test is `test_naive_race_proves_bug`, which intentionally reproduces the fixed defect). Latest CI run: [ci #50899280870](https://github.com/maxwellalexander1/Dispatcher/actions/runs/50899280870) (pytest + Newman jobs passed).

## Defect report: concurrent worker double-booking

**Symptom.** Under concurrent load, the same worker was assigned to multiple jobs at once. In a 200-job run on 31 workers (32 concurrent clients), the naive assigner produced 25-30 double-booked workers per run; a worker marked `busy` could still be handed out to another queued job instead of the excess jobs remaining queued.

**Root cause.** `db.assign_naive` performed a non-locking `SELECT ... FROM workers WHERE status = 'free' ... LIMIT 1`, then `UPDATE workers SET status = 'busy'` and `UPDATE jobs ...` in the same transaction but without locking the selected worker row. Under `READ COMMITTED`, multiple transactions could select the same free worker before any of them committed the `busy` update, so both jobs were assigned to that worker (last write wins on the worker row, while both jobs kept the assignment).

**Fix.** `db.assign_fixed` claims a worker atomically: it picks a candidate, then locks that exact row by primary key and re-checks availability with

```sql
SELECT id, ST_Distance(...)
FROM workers
WHERE id = %s AND status = 'free'
FOR UPDATE SKIP LOCKED
```

If the row was already claimed, the transaction skips it and retries the next-nearest candidate (up to 50 attempts); otherwise it marks the worker `busy` and the job `assigned`, then commits. `POST /jobs` uses `assign_fixed`. The lock is taken by PK rather than combining `ORDER BY <->` with `FOR UPDATE`, which can raise `attempted to lock invisible tuple` on the KNN-GiST index under concurrency.

**Regression test.** `tests/test_fixed.py::test_fixed_no_doubles` seeds 50 free workers, submits 200 jobs through 32 threads, and asserts: zero workers appear in more than one job, exactly 50 jobs are assigned to 50 distinct workers, and the remaining 150 jobs stay queued. `tests/test_race.py::test_naive_race_proves_bug` remains as an `xfail` that documents and reproduces the original failure on the naive path.

## API tests (Postman/Newman)

Collection and environments live in `postman/` (`local.json` and `ci.json`, both using `base_url=http://localhost:8001`).

```bash
docker compose up -d --build
npx newman run postman/dispatcher.postman_collection.json -e postman/ci.json
```
