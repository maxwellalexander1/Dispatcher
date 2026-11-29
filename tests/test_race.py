from concurrent.futures import ThreadPoolExecutor
import pytest
import db


def reset_db():
    with db.get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
            cur.execute(
                """INSERT INTO workers (location, status)
                   SELECT ST_MakePoint(-122.5 + random() * 0.15, 37.7 + random() * 0.1)::geography, 'free'
                   FROM generate_series(1, 50)"""
            )
            conn.commit()


def find_doubles():
    with db.get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT assigned_worker_id, COUNT(*)
                   FROM jobs WHERE assigned_worker_id IS NOT NULL
                   GROUP BY assigned_worker_id HAVING COUNT(*) > 1"""
            )
            return cur.fetchall()


@pytest.mark.xfail(reason="Step 3 proof: naive double-books under race")
def test_naive_race_proves_bug():
    reset_db()
    with ThreadPoolExecutor(max_workers=32) as pool:
        list(pool.map(lambda _: db.assign_naive(-122.42, 37.77), range(200)))
    doubles = find_doubles()
    # This MUST fail on naive: same worker in 2+ jobs.
    assert doubles == [], f"double-booked workers: {doubles}"
