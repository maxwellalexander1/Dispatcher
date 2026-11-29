-- 50 free workers around SF downtown (lon -122.5 to -122.35, lat 37.7 to 37.8)
INSERT INTO workers (location, status)
SELECT
  ST_MakePoint(-122.5 + random() * 0.15, 37.7 + random() * 0.1)::geography,
  'free'
FROM generate_series(1, 50);
