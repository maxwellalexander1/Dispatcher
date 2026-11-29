-- Workers assigned to more than one job = double-booking bug.
SELECT assigned_worker_id AS worker_id, COUNT(*) AS job_count
FROM jobs
WHERE assigned_worker_id IS NOT NULL
GROUP BY assigned_worker_id
HAVING COUNT(*) > 1
ORDER BY job_count DESC;
