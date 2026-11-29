-- 5 nearest free workers to a pickup point (example: -122.42, 37.77).
-- Change the two numbers to test another pickup.
SELECT
  id,
  status,
  ST_Distance(location, ST_MakePoint(-122.42, 37.77)::geography) AS dist_m
FROM workers
WHERE status = 'free'
ORDER BY location <-> ST_MakePoint(-122.42, 37.77)::geography
LIMIT 5;
