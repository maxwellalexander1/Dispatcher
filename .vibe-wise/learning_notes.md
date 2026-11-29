# Step 0 - Repo setup
- `app.py`: 2 routes (`/` + `/health`), config via `os.getenv` from `.env`.
- `Dockerfile`: slim python, install reqs, run uvicorn.
- `docker-compose.yml`: `app` (8000) + `db` (postgis 16-3.4, 5432) with `pg_isready` healthcheck + `depends_on`.
- `.env`: single place for user/pass/db/host/port.
- `migrations/001_init.sql`: placeholder for Step 1 tables.
- `tests/test_health.py`: 2 passed. `pytest.ini` sets `pythonpath=.` so `from app import app` works.
- `docker compose config`: valid.
Why: compose = one switch for both boxes; .env avoids hard-coding; healthcheck stops app starting before db is ready.

# Step 1 - Schema
- `001_init.sql`: workers(free/busy) + jobs(queued/assigned/done/cancelled + FK), CHECKs, GiST x2 + partial GiST WHERE free.
- `002_seed.sql`: 1 INSERT SELECT, 50 free workers random in SF box.
- `003_nearest.sql`: WHERE free ORDER BY location <-> point LIMIT 5.
- `compose`: mount ./migrations to initdb.d for fresh auto-seed.
- Real run: 50 workers / 50 free, nearest-5 returned ordered 451m..3154m. `pytest`: 2 passed.

# Step 2 - Naive assignment
- `db.py`: lazy ConnectionPool(max 32) + `assign_naive` (INSERT queued -> SELECT nearest free -> UPDATE busy+assigned, no lock) + `assign_fixed` stub.
- `app.py`: POST /jobs {lon,lat} -> {job_id,worker_id,dist_m}.
- `psycopg[binary,pool]==3.3.9` (3.2.3 has no py3.14 wheel), Dockerfile copies db.py, DATABASE_URL in .env+compose.
- Real run: job1->w25 1190m, job2->w24 1579m, via API job3->w44 1662m. One-at-a-time = different workers. pytest 2 passed.

# Step 3 - Prove the bug
- `tests/test_race.py`: reset (TRUNCATE+50) -> 200x assign_naive in ThreadPool(32) -> assert doubles==[].
- `004_doubles.sql`: GROUP BY assigned_worker_id HAVING COUNT>1.
- Real fail: 200 jobs assigned to only 31 distinct workers, 30 workers double-booked (e.g. w10x11, w11x11, w7x9). Test RED as intended.

# Step 4 - Fix
- `assign_fixed`: txn + pick candidate ORDER BY <->, then lock by PK FOR UPDATE SKIP LOCKED + re-check free, retries 50.
- Why 2 queries: single-query ORDER BY+FOR UPDATE raises invisible-tuple under KNN race.
- Why retries 50 not 3: all threads pile on same nearest row; 3 gave 22/50, 50 gives 50/50. Pool 32 = threads.
- Real: 50 busy, 50 assigned/150 queued, 0 doubles, 4/4 green. Endpoint switched to fixed.
# Step 5 - Solid
- `test_status.py` (4): CHECK + FK + happy flow. `test_nearest.py` (2): order + busy-excluded with fixed points.
- `test_race.py` marked xfail (bug doc), CI `.github/workflows/ci.yml` (postgis service, py3.14, apply 001 via psycopg, pytest).
- Real: 9 passed, 1 xfailed.
# Step 6 - README
- One-liner, run, problem (30 doubles / 31 distinct), fix (2-query lock + retries), results (9+1, 50/150/0), limits (single DB, no retry, CHECK not transitions).

# Step 7 - Cleanup (secrets + py version + wording)
- `.env` kept out via `.gitignore` + `.git/info/exclude` (double-lock, like gload); `.env.example` committed with fake `changeme` pw.
- Python matched to local 3.14 everywhere: `Dockerfile FROM python:3.14-slim`, `ci.yml python-version: "3.14"` (was 3.12). Same pins behave same everywhere.
- Wording generic worker/job everywhere: README one-liner + 50-worker seed + 200-jobs-vs-50-workers, `001/002/003.sql` comments, `test_race.py` + `test_nearest.py` comments. `ORDER BY` untouched.
Why: .env.example = blank menu to copy; exclude = personal lock; one oven temp (3.14) so recipe bakes same; generic terms keep repo reusable.

# Step 8 - README tiny (Beginner)
- `README.md` cut from ~80 lines to ~25: What + Run + Tests only. Dropped big SQL tables, retry counts, KNN quirk, full test list, limits.
- Kept 1-line fix note: naive double-books, fixed uses txn + FOR UPDATE SKIP LOCKED (50 busy, 0 doubles).
Why: menu not kitchen diary; details live in code + tests.
