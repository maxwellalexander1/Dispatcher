from concurrent.futures import ThreadPoolExecutor
import db
from test_race import reset_db, find_doubles


def test_fixed_no_doubles():
    reset_db()
    with ThreadPoolExecutor(max_workers=32) as pool:
        results = list(pool.map(lambda _: db.assign_fixed(-122.42, 37.77), range(200)))

    doubles = find_doubles()
    assigned = [r for r in results if r["worker_id"] is not None]
    queued = [r for r in results if r["worker_id"] is None]

    assert doubles == [], f"double-booked: {doubles}"
    assert len(assigned) == 50, f"expected 50 assigned, got {len(assigned)}"
    assert len(set(r["worker_id"] for r in assigned)) == 50, "workers must be distinct"
    assert len(queued) == 150, f"expected 150 queued, got {len(queued)}"
