import db


def test_nearest_returns_closest_first():
    with db.get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
            # 3 workers: A closest to pickup, C farthest
            cur.execute(
                """INSERT INTO workers (location, status) VALUES
                   (ST_MakePoint(-122.42, 37.77)::geography, 'free'),
                   (ST_MakePoint(-122.50, 37.70)::geography, 'free'),
                   (ST_MakePoint(-122.35, 37.80)::geography, 'free')"""
            )
            conn.commit()
            cur.execute(
                """SELECT id FROM workers WHERE status = 'free'
                   ORDER BY location <-> ST_MakePoint(-122.42, 37.77)::geography LIMIT 3"""
            )
            order = [r[0] for r in cur.fetchall()]
            assert order == [1, 3, 2]


def test_busy_excluded_from_nearest():
    with db.get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
            cur.execute(
                """INSERT INTO workers (location, status) VALUES
                   (ST_MakePoint(-122.42, 37.77)::geography, 'busy'),
                   (ST_MakePoint(-122.50, 37.70)::geography, 'free')"""
            )
            conn.commit()
            cur.execute(
                """SELECT id FROM workers WHERE status = 'free'
                   ORDER BY location <-> ST_MakePoint(-122.42, 37.77)::geography LIMIT 5"""
            )
            rows = cur.fetchall()
            assert [r[0] for r in rows] == [2]
