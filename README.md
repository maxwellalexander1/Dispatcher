# dispatcher

Generic worker/job assignment: nearest-free-worker per job, Postgres + PostGIS + FastAPI.

## Run

```bash
docker compose up --build -d
```

- app: http://localhost:8001 (`/` , `/health`, `POST /jobs`)
- db: localhost:5432 (user/pass/db from `.env`)

```bash
curl -X POST http://localhost:8001/jobs -H 'Content-Type: application/json' -d '{"lon":-122.42,"lat":37.77}'
# -> {"job_id":1,"worker_id":49,"dist_m":911.56} (nearest free; next call -> w27 1022m)
```

Fresh DB (re-runs schema + 50-worker seed):

```bash
docker compose down -v && docker compose up --build -d
```

Tests (local):

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt
DATABASE_URL=postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher .venv/bin/pytest -q
# 9 passed, 1 xfailed
```

## Problem (Step 3 output, real numbers)

Naive `assign_naive`: INSERT queued → SELECT nearest free → UPDATE busy/assigned, no locking.
200 concurrent jobs vs 50 workers (`ThreadPoolExecutor(32)`):

```
FAILED tests/test_race.py::test_naive_race_proves_bug
AssertionError: double-booked workers: [(22, 7), (11, 11), ...]  # 30 rows
```

```sql
-- migrations/004_doubles.sql
 worker_id | job_count
-----------+-----------
        10 |        11
        11 |        11
         7 |         9
-- ... 30 workers double-booked
-- jobs=200, assigned=200, distinct_workers=31
```

Two threads read the same `free` row before either marks it `busy`.

## Fix (Step 4)

`assign_fixed` in `db.py`: same 3 steps inside one transaction, candidate locked by PK with
`FOR UPDATE SKIP LOCKED` + re-check `status='free'`, up to 50 retries (all threads pile on the
same nearest row, 3 retries was not enough — measured 22/50 with 3, 50/50 with 50).
`POST /jobs` now calls `assign_fixed`; `assign_naive` stays for the race test.

Two things learned while fixing:
- `SELECT ... ORDER BY location <-> point LIMIT 1 FOR UPDATE SKIP LOCKED` in one query raises
  `attempted to lock invisible tuple` under race (KNN-GiST quirk), so the lock is a second
  query by PK: `SELECT ... WHERE id=%s AND status='free' FOR UPDATE SKIP LOCKED`.
- Pool `max_size=32` matches test threads so failures are doubles, not connection limits.

Same 200-vs-50 test on the fix (real numbers, 4/4 runs green):

```
1 passed
workers: busy=50 | jobs: assigned=50, queued=150 | double-booked workers=0
```

## Test results

```
tests/test_fixed.py::test_fixed_no_doubles PASSED
tests/test_health.py (2) PASSED
tests/test_nearest.py (2) PASSED — closest-first order, busy excluded
tests/test_status.py (4) PASSED — CHECK rejects bad statuses, FK rejects unknown worker, queued->assigned->done
tests/test_race.py::test_naive_race_proves_bug XFAIL (documents the bug)
9 passed, 1 xfailed
```

Nearest-5 example (real run, point -122.42,37.77): `911m, 1022m, 1267m, 2248m, 2404m`, all `free`, ordered.

## Limitations

- Single database, no failover; sequence is per-DB.
- Contended jobs return `{worker_id: null}` (stay `queued`) — no client retry/backoff yet.
- `CHECK(status IN ...)` guards values, not transitions; illegal jumps (queued→done) are app-level.
- Nearest-candidate retry is bounded (50); under extreme load some jobs queue even with free workers elsewhere.
