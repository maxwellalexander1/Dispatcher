"""Seed 100k workers, time nearest-free lookup with/without partial GiST."""
import os, re, statistics, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import psycopg

URL = os.getenv("DATABASE_URL", "postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher")
Q = """SELECT id FROM workers WHERE status = 'free'
       ORDER BY location <-> ST_MakePoint(-122.42, 37.77)::geography LIMIT 1"""

def explain_ms(cur):
    cur.execute(f"EXPLAIN (ANALYZE, TIMING ON) {Q}")
    text = "\n".join(r[0] for r in cur.fetchall())
    m = re.search(r"Execution Time:\s+([\d.]+)\s*ms", text)
    return float(m.group(1)), text

def median_run(cur, n=5):
    # warmup then median of n
    cur.execute(Q)
    cur.fetchall()
    vals = []
    for _ in range(n):
        ms, _ = explain_ms(cur)
        vals.append(ms)
    return statistics.median(vals), vals

with psycopg.connect(URL, autocommit=True) as conn:
    with conn.cursor() as cur:
        print("seeding 100k workers...", flush=True)
        cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
        cur.execute("""
            INSERT INTO workers (location, status)
            SELECT ST_MakePoint(-122.5 + random()*0.15, 37.7 + random()*0.1)::geography, 'free'
            FROM generate_series(1, 100000)""")
        cur.execute("VACUUM ANALYZE workers")
        cur.execute("SELECT count(*) FROM workers")
        print("workers:", cur.fetchone()[0], flush=True)

        med_with, vals_with = median_run(cur)
        print(f"WITH partial GiST: median {med_with:.3f} ms over {vals_with}", flush=True)
        cur.execute("EXPLAIN " + Q)
        print("\n".join(r[0] for r in cur.fetchall()), flush=True)

        cur.execute("DROP INDEX IF EXISTS idx_workers_free_location")
        cur.execute("VACUUM ANALYZE workers")
        med_without, vals_without = median_run(cur)
        print(f"WITHOUT partial GiST: median {med_without:.3f} ms over {vals_without}", flush=True)
        cur.execute("EXPLAIN " + Q)
        print("\n".join(r[0] for r in cur.fetchall()), flush=True)

        cur.execute("CREATE INDEX idx_workers_free_location ON workers USING GiST (location) WHERE status = 'free'")
        cur.execute("VACUUM ANALYZE workers")

        ratio = med_without / med_with if med_with else 0
        print(f"\nRESULT with={med_with:.3f}ms without={med_without:.3f}ms ratio={ratio:.2f}x", flush=True)
