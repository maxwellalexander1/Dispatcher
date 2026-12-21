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

```bash
DATABASE_URL=postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher .venv/bin/pytest -q
# 9 passed, 1 xfailed
```

Naive assignment double-booked under race (25-30 doubles per 200-job run); eliminated it with `FOR UPDATE SKIP LOCKED` (0 doubles across 4 runs). Partial GiST index cut nearest-free lookups from 0.083 ms to 0.024 ms at 100k workers (3.5x, 10k free / 90k busy). Fix costs ~2x throughput: ~498 jobs/s naive vs ~236 jobs/s fixed (p99 ~153 ms vs ~367 ms).

## API tests (Postman/Newman)

Collection and environments live in `postman/` (`local.json` and `ci.json`, both using `base_url=http://localhost:8001`).

```bash
docker compose up -d --build
npx newman run postman/dispatcher.postman_collection.json -e postman/ci.json
```
