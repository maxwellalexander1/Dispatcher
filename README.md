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

Naive assignment double-books under race; fixed version uses a transaction + `FOR UPDATE SKIP LOCKED` (50 busy, 0 doubles).
