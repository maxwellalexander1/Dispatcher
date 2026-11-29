import pytest
import psycopg
import db


def _conn():
    return psycopg.connect(db.get_database_url())


def test_worker_status_check_rejects_bad():
    with _conn() as conn:
        with conn.cursor() as cur:
            with pytest.raises(Exception):
                cur.execute(
                    "INSERT INTO workers (location, status) VALUES (ST_MakePoint(0, 0)::geography, 'flying')"
                )


def test_job_status_check_rejects_bad():
    with _conn() as conn:
        with conn.cursor() as cur:
            with pytest.raises(Exception):
                cur.execute(
                    "INSERT INTO jobs (location, status) VALUES (ST_MakePoint(0, 0)::geography, 'teleported')"
                )


def test_job_flow_queued_assigned_done():
    with _conn() as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE jobs, workers RESTART IDENTITY")
            cur.execute(
                "INSERT INTO workers (location, status) VALUES (ST_MakePoint(-122.42, 37.77)::geography, 'free') RETURNING id"
            )
            wid = cur.fetchone()[0]
            cur.execute(
                "INSERT INTO jobs (location, status) VALUES (ST_MakePoint(-122.42, 37.77)::geography, 'queued') RETURNING id"
            )
            jid = cur.fetchone()[0]
            cur.execute(
                "UPDATE jobs SET status = 'assigned', assigned_worker_id = %s WHERE id = %s",
                (wid, jid),
            )
            cur.execute("UPDATE workers SET status = 'busy' WHERE id = %s", (wid,))
            cur.execute("UPDATE jobs SET status = 'done' WHERE id = %s RETURNING status", (jid,))
            assert cur.fetchone()[0] == "done"
            conn.commit()


def test_job_fk_rejects_unknown_worker():
    with _conn() as conn:
        with conn.cursor() as cur:
            with pytest.raises(Exception):
                cur.execute(
                    "INSERT INTO jobs (location, status, assigned_worker_id) VALUES (ST_MakePoint(0,0)::geography, 'assigned', 999999)"
                )
