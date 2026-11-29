import os
from psycopg_pool import ConnectionPool

_pool = None


def get_database_url():
    # Compose sets this to ...@db:5432..., local runs can set DB_HOST=localhost
    if os.getenv("DATABASE_URL"):
        return os.getenv("DATABASE_URL")
    user = os.getenv("POSTGRES_USER", "dispatcher")
    pw = os.getenv("POSTGRES_PASSWORD", "dispatcher_pw")
    db = os.getenv("POSTGRES_DB", "dispatcher")
    host = os.getenv("DB_HOST", "db")
    port = os.getenv("DB_PORT", "5432")
    return f"postgresql://{user}:{pw}@{host}:{port}/{db}"


def get_pool():
    global _pool
    if _pool is None:
        # Sized for the Step 3 test (200 threads) so failures are doubles, not conn limits.
        _pool = ConnectionPool(get_database_url(), min_size=1, max_size=32, open=True)
    return _pool


def assign_naive(lon: float, lat: float):
    # Naive on purpose: 3 steps, no locking. Step 3 will prove it breaks.
    with get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO jobs (location, status) VALUES (ST_MakePoint(%s, %s)::geography, 'queued') RETURNING id",
                (lon, lat),
            )
            job_id = cur.fetchone()[0]

            cur.execute(
                """SELECT id, ST_Distance(location, ST_MakePoint(%s, %s)::geography)
                   FROM workers WHERE status = 'free'
                   ORDER BY location <-> ST_MakePoint(%s, %s)::geography LIMIT 1""",
                (lon, lat, lon, lat),
            )
            row = cur.fetchone()
            if row is None:
                conn.commit()
                return {"job_id": job_id, "worker_id": None, "dist_m": None}

            worker_id, dist_m = row
            cur.execute("UPDATE workers SET status = 'busy' WHERE id = %s", (worker_id,))
            cur.execute(
                "UPDATE jobs SET status = 'assigned', assigned_worker_id = %s WHERE id = %s",
                (worker_id, job_id),
            )
            conn.commit()
            return {"job_id": job_id, "worker_id": worker_id, "dist_m": float(dist_m)}


def assign_fixed(lon: float, lat: float):
    # Fixed: same 3 steps but the pick is locked so racers skip it.
    # Note: ORDER BY <-> + FOR UPDATE in one query can raise
    # "attempted to lock invisible tuple" under race (KNN-GiST quirk),
    # so we pick a candidate, then lock it by PK and re-check free.
    with get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO jobs (location, status) VALUES (ST_MakePoint(%s, %s)::geography, 'queued') RETURNING id",
                (lon, lat),
            )
            job_id = cur.fetchone()[0]

            for _ in range(50):
                cur.execute(
                    """SELECT id FROM workers WHERE status = 'free'
                       ORDER BY location <-> ST_MakePoint(%s, %s)::geography LIMIT 1""",
                    (lon, lat),
                )
                cand = cur.fetchone()
                if cand is None:
                    conn.commit()
                    return {"job_id": job_id, "worker_id": None, "dist_m": None}
                cur.execute(
                    """SELECT id, ST_Distance(location, ST_MakePoint(%s, %s)::geography)
                       FROM workers WHERE id = %s AND status = 'free'
                       FOR UPDATE SKIP LOCKED""",
                    (lon, lat, cand[0]),
                )
                row = cur.fetchone()
                if row is None:
                    continue  # someone else grabbed it, try next candidate
                worker_id, dist_m = row
                cur.execute("UPDATE workers SET status = 'busy' WHERE id = %s", (worker_id,))
                cur.execute(
                    "UPDATE jobs SET status = 'assigned', assigned_worker_id = %s WHERE id = %s",
                    (worker_id, job_id),
                )
                conn.commit()
                return {"job_id": job_id, "worker_id": worker_id, "dist_m": float(dist_m)}
            conn.commit()
            return {"job_id": job_id, "worker_id": None, "dist_m": None}
