"""Time 200-job race for naive vs fixed: jobs/sec + p99 latency + doubles."""
import os, statistics, time, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from concurrent.futures import ThreadPoolExecutor
import db

URL = os.getenv("DATABASE_URL", "postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher")
os.environ["DATABASE_URL"] = URL

def reset(n=50):
    with db.get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
            cur.execute("""INSERT INTO workers (location, status)
                SELECT ST_MakePoint(-122.5 + random()*0.15, 37.7 + random()*0.1)::geography, 'free'
                FROM generate_series(1, %s)""", (n,))
            conn.commit()

def doubles():
    with db.get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("""SELECT COUNT(*) FROM (
                SELECT assigned_worker_id FROM jobs
                WHERE assigned_worker_id IS NOT NULL
                GROUP BY assigned_worker_id HAVING COUNT(*) > 1) d""")
            return cur.fetchone()[0]

def run_once(fn, n_jobs=200, workers=32):
    reset(50)
    lats = []
    def one(_):
        t0 = time.perf_counter()
        try:
            fn(-122.42, 37.77)
        finally:
            lats.append((time.perf_counter() - t0) * 1000)
    t0 = time.perf_counter()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(one, range(n_jobs)))
    wall = time.perf_counter() - t0
    lats.sort()
    p50 = lats[int(0.50 * len(lats))]
    p99 = lats[int(0.99 * len(lats)) - 1] if len(lats) >= 100 else lats[-1]
    return {"wall_s": wall, "jobs_per_s": n_jobs / wall,
            "p50_ms": p50, "p99_ms": p99, "doubles": doubles()}

for name, fn in [("naive", db.assign_naive), ("fixed", db.assign_fixed)]:
    for i in range(3 if name == "naive" else 4):
        r = run_once(fn)
        print(f"{name} run{i+1}: wall={r['wall_s']:.2f}s jobs_per_s={r['jobs_per_s']:.1f} "
              f"p50={r['p50_ms']:.1f}ms p99={r['p99_ms']:.1f}ms doubles={r['doubles']}", flush=True)
# restore small seed for normal tests
reset(50)
print("restored 50 workers", flush=True)
