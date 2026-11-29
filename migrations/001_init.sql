-- Step 1 schema: generic workers + jobs.
CREATE EXTENSION IF NOT EXISTS postgis;

-- Workers
CREATE TABLE IF NOT EXISTS workers (
  id SERIAL PRIMARY KEY,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'busy'))
);

-- Jobs
CREATE TABLE IF NOT EXISTS jobs (
  id SERIAL PRIMARY KEY,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'assigned', 'done', 'cancelled')),
  assigned_worker_id INTEGER REFERENCES workers(id) ON DELETE SET NULL
);

-- Fast nearest search
CREATE INDEX IF NOT EXISTS idx_workers_location ON workers USING GiST (location);
CREATE INDEX IF NOT EXISTS idx_jobs_location ON jobs USING GiST (location);

-- Extra: only free workers are searched, so index just those
CREATE INDEX IF NOT EXISTS idx_workers_free_location ON workers USING GiST (location) WHERE status = 'free';
