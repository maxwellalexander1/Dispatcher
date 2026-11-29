Repo setup (15 min)

Create dispatcher with a FastAPI app, docker-compose.yml (Postgres with PostGIS), a migrations/ folder and a tests/ folder.
Done when docker compose up starts the app and the database.

1. Schema (30 min)

Tables: workers (id, location, status), jobs (id, location, status, assigned worker), plus a status check so jobs can only move through valid states.
Add a GiST index on location. Seed 50 workers.
Done when you can query the 5 nearest free workers to a point.

2. Naive assignment (45 min)

Write an endpoint that picks the nearest free worker, then updates it, with no locking.
Done when it works for one request at a time.

3. Prove the bug (45 min)

Write a pytest that fires 200 concurrent assignment requests at 50 workers using a thread pool.
Write an SQL query that finds workers assigned more than once.
Done when the test fails because of double assignments. Save that output, since it's the best part of the README.

4. Fix it (45 min)

Wrap the selection in a transaction and use FOR UPDATE SKIP LOCKED on the worker row.
Done when the same test passes: exactly 50 assignments, zero doubles, and the 150 extra jobs queued or rejected cleanly.

5. Make it solid (30 min)

Add a few unit tests for the status transitions and for the nearest-worker query.
Add GitHub Actions to run the tests against a Postgres service container.
Done when CI is green on a push.

6. README (30 min)

Cover what it is in one line, how to run it, the problem (with the failing output), the fix, and the test results. Add a short "limitations" section, for example single database and no retry logic.
Use only real numbers from your runs.
