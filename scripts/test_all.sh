#!/usr/bin/env bash
# Runs the full test suite: pytest (unit + concurrency), Postman/Newman API tests,
# and the performance benchmarks. Requires Docker and npm/npx.
set -euo pipefail
cd "$(dirname "$0")/.."

export DATABASE_URL="${DATABASE_URL:-postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher}"

if [ -x .venv/bin/pytest ]; then
  PYTEST=.venv/bin/pytest
  PYTHON=.venv/bin/python
else
  PYTEST=pytest
  PYTHON=python3
fi

echo "== starting stack =="
docker compose up -d --build
for i in $(seq 1 30); do
  if curl -sf http://localhost:8001/health >/dev/null; then
    break
  fi
  if [ "$i" -eq 30 ]; then
    docker compose logs
    exit 1
  fi
  sleep 2
done

echo "== pytest (unit + concurrency) =="
"$PYTEST" -q

echo "== resetting to 50 free workers for API tests =="
"$PYTHON" - <<'PY'
import db

with db.get_pool().connection() as conn:
    with conn.cursor() as cur:
        cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
        cur.execute(
            """INSERT INTO workers (location, status)
               SELECT ST_MakePoint(-122.5 + random() * 0.15, 37.7 + random() * 0.1)::geography, 'free'
               FROM generate_series(1, 50)"""
        )
        conn.commit()
PY

echo "== API tests (Postman/Newman) =="
npx newman run postman/dispatcher.postman_collection.json -e postman/ci.json

echo "== performance benchmarks =="
"$PYTHON" scripts/bench_index.py
"$PYTHON" scripts/bench_throughput.py
