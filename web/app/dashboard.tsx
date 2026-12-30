"use client";

import { useState, type FormEvent } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/router";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type Worker = RouterOutputs["listWorkers"][number];
type Job = RouterOutputs["listJobs"][number];

const POLL_MS = 2_000;

function fmtCoord(value: number) {
  return value.toFixed(4);
}

function StatusPill({ status }: { status: string }) {
  return <span className={`pill pill-${status}`}>{status}</span>;
}

function StatCard({
  label,
  value,
  hint,
  testId,
  tone = "default",
}: {
  label: string;
  value: number | string;
  hint?: string;
  testId?: string;
  tone?: "default" | "good" | "bad";
}) {
  return (
    <div className={`stat-card stat-${tone}`} data-testid={testId}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

function ScatterMap({ workers, jobs }: { workers: Worker[]; jobs: Job[] }) {
  const allPoints = [
    ...workers.map((w) => ({ lon: w.lon, lat: w.lat })),
    ...jobs.map((j) => ({ lon: j.lon, lat: j.lat })),
  ];

  if (allPoints.length === 0) {
    return (
      <div className="map-empty">
        No workers or jobs yet. Start the stack with migrations applied to seed workers.
      </div>
    );
  }

  const lons = allPoints.map((p) => p.lon);
  const lats = allPoints.map((p) => p.lat);
  const rawMinLon = Math.min(...lons);
  const rawMaxLon = Math.max(...lons);
  const rawMinLat = Math.min(...lats);
  const rawMaxLat = Math.max(...lats);
  const lonSpan = Math.max(rawMaxLon - rawMinLon, 0.01);
  const latSpan = Math.max(rawMaxLat - rawMinLat, 0.01);
  const minLon = rawMinLon - lonSpan * 0.08;
  const maxLon = rawMaxLon + lonSpan * 0.08;
  const minLat = rawMinLat - latSpan * 0.08;
  const maxLat = rawMaxLat + latSpan * 0.08;

  const W = 560;
  const H = 360;
  const PAD = 30;
  const x = (lon: number) => PAD + ((lon - minLon) / (maxLon - minLon)) * (W - PAD * 2);
  const y = (lat: number) => H - PAD - ((lat - minLat) / (maxLat - minLat)) * (H - PAD * 2);

  return (
    <div className="map-wrap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Scatter map of workers and jobs"
        className="map-svg"
      >
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x="0" y="0" width={W} height={H} rx="12" fill="url(#grid)" />
        <rect
          x={PAD}
          y={PAD}
          width={W - PAD * 2}
          height={H - PAD * 2}
          fill="none"
          stroke="rgba(148,163,184,0.28)"
          strokeWidth="1"
        />

        {jobs.map((job) => (
          <circle
            key={`job-${job.id}`}
            cx={x(job.lon)}
            cy={y(job.lat)}
            r={3.2}
            fill={job.status === "queued" ? "#60a5fa" : "#a78bfa"}
            opacity={0.85}
          >
            <title>
              Job #{job.id} · {job.status} · {fmtCoord(job.lon)}, {fmtCoord(job.lat)}
            </title>
          </circle>
        ))}

        {workers.map((worker) => (
          <circle
            key={`worker-${worker.id}`}
            cx={x(worker.lon)}
            cy={y(worker.lat)}
            r={worker.status === "free" ? 5.5 : 6.5}
            fill={worker.status === "free" ? "#34d399" : "#fbbf24"}
            stroke="rgba(15,23,42,0.85)"
            strokeWidth="1.5"
          >
            <title>
              Worker #{worker.id} · {worker.status} · {fmtCoord(worker.lon)}, {fmtCoord(worker.lat)}
            </title>
          </circle>
        ))}

        <text x={PAD} y={H - 8} className="map-axis-label">
          lon {minLon.toFixed(3)} … {maxLon.toFixed(3)}
        </text>
        <text x={W - PAD} y={H - 8} textAnchor="end" className="map-axis-label">
          lat {minLat.toFixed(3)} … {maxLat.toFixed(3)}
        </text>
      </svg>
      <div className="map-legend">
        <span>
          <i className="dot dot-free" /> free worker
        </span>
        <span>
          <i className="dot dot-busy" /> busy worker
        </span>
        <span>
          <i className="dot dot-job" /> queued job
        </span>
        <span>
          <i className="dot dot-assigned" /> assigned job
        </span>
      </div>
    </div>
  );
}

export function Dashboard() {
  const utils = trpc.useUtils();
  const [lon, setLon] = useState("-122.42");
  const [lat, setLat] = useState("37.77");
  const [formError, setFormError] = useState<string | null>(null);

  const workersQuery = trpc.listWorkers.useQuery(undefined, { refetchInterval: POLL_MS });
  const jobsQuery = trpc.listJobs.useQuery(undefined, { refetchInterval: POLL_MS });
  const statsQuery = trpc.stats.useQuery(undefined, { refetchInterval: POLL_MS });

  const invalidateAll = async () => {
    await Promise.all([
      utils.listWorkers.invalidate(),
      utils.listJobs.invalidate(),
      utils.stats.invalidate(),
    ]);
  };

  const createJob = trpc.createJob.useMutation({ onSuccess: invalidateAll });
  const loadTest = trpc.loadTest.useMutation({ onSuccess: invalidateAll });

  const workers = workersQuery.data ?? [];
  const jobs = jobsQuery.data ?? [];
  const stats = statsQuery.data;

  const anyError =
    workersQuery.error?.message ?? jobsQuery.error?.message ?? statsQuery.error?.message;

  async function handleCreateJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const lonNum = Number(lon);
    const latNum = Number(lat);
    if (!Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180) {
      setFormError("Longitude must be a number between -180 and 180.");
      return;
    }
    if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      setFormError("Latitude must be a number between -90 and 90.");
      return;
    }
    try {
      await createJob.mutateAsync({ lon: lonNum, lat: latNum });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Failed to create job");
    }
  }

  return (
    <main className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">Dispatcher</p>
          <h1>Worker &amp; job control room</h1>
          <p className="subtitle">
            Reads straight from Postgres with Drizzle; writes go through FastAPI&apos;s
            <code>POST /jobs</code> transaction.
          </p>
        </div>
        <div className="live-badge" title="TanStack Query polls the tRPC procedures every 2 seconds">
          <span className={`live-dot ${statsQuery.isFetching ? "live-dot-pulse" : ""}`} />
          live · polls every 2s
        </div>
      </header>

      {anyError ? (
        <div className="error-banner" role="alert">
          <strong>Connection problem:</strong> {anyError}
        </div>
      ) : null}

      <section className="stats-grid" aria-label="Stats">
        <StatCard
          label="Assigned jobs"
          value={stats?.jobs.assigned ?? "—"}
          hint={`${stats?.jobs.total ?? 0} total jobs`}
          testId="stat-assigned"
        />
        <StatCard
          label="Busy workers"
          value={stats?.workers.busy ?? "—"}
          hint={`${stats?.workers.free ?? 0} free / ${stats?.workers.total ?? 0} workers`}
          testId="stat-busy"
        />
        <StatCard
          label="Queued jobs"
          value={stats?.jobs.queued ?? "—"}
          hint="waiting for a free worker"
          testId="stat-queued"
        />
        <StatCard
          label="Double-bookings"
          value={stats?.doubleBookingCount ?? "—"}
          hint={
            stats && stats.doubleBookingCount === 0
              ? "no worker assigned twice"
              : stats
                ? "check the assignment lock"
                : undefined
          }
          tone={stats ? (stats.doubleBookingCount === 0 ? "good" : "bad") : "default"}
          testId="stat-doubles"
        />
      </section>

      <section className="two-col">
        <div className="panel">
          <div className="panel-head">
            <h2>Worker map</h2>
            <span className="panel-meta">{workers.length} workers plotted</span>
          </div>
          <ScatterMap workers={workers} jobs={jobs} />
        </div>

        <div className="side-stack">
          <div className="panel">
            <div className="panel-head">
              <h2>Create job</h2>
              <span className="panel-meta">POST /jobs → FastAPI</span>
            </div>
            <form onSubmit={handleCreateJob} className="form" data-testid="create-job-form">
              <div className="field-row">
                <label className="field">
                  <span>Longitude</span>
                  <input
                    name="lon"
                    type="number"
                    step="any"
                    value={lon}
                    onChange={(e) => setLon(e.target.value)}
                    data-testid="lon-input"
                    required
                  />
                </label>
                <label className="field">
                  <span>Latitude</span>
                  <input
                    name="lat"
                    type="number"
                    step="any"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    data-testid="lat-input"
                    required
                  />
                </label>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={createJob.isPending}
                data-testid="create-job-button"
              >
                {createJob.isPending ? "Assigning…" : "Create job"}
              </button>
              {formError ? (
                <p className="form-message form-error" role="alert">
                  {formError}
                </p>
              ) : null}
              {createJob.data ? (
                <p className="form-message form-success" data-testid="create-job-result">
                  Job #{createJob.data.job_id}{" "}
                  {createJob.data.worker_id !== null ? (
                    <>
                      assigned to worker #{createJob.data.worker_id} (
                      {Math.round(createJob.data.dist_m ?? 0)} m away)
                    </>
                  ) : (
                    "queued — no free workers"
                  )}
                </p>
              ) : null}
            </form>
          </div>

          <div className="panel load-panel">
            <div className="panel-head">
              <h2>Race check</h2>
              <span className="panel-meta">200 jobs · 32 clients</span>
            </div>
            <p className="panel-copy">
              Fires 200 assignments at the FastAPI service and re-reads the double-booking
              check from Postgres. The fixed SKIP LOCKED path should report{" "}
              <strong>0 double-bookings</strong>.
            </p>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => loadTest.mutate()}
              disabled={loadTest.isPending}
              data-testid="load-test-button"
            >
              {loadTest.isPending ? "Firing 200 assigns…" : "Fire 200 concurrent assigns"}
            </button>
            {loadTest.error ? (
              <p className="form-message form-error" role="alert">
                {loadTest.error.message}
              </p>
            ) : null}
            {loadTest.data ? (
              <div className="load-result" data-testid="load-test-result">
                <div>
                  <strong>{loadTest.data.assigned}</strong> assigned ·{" "}
                  <strong>{loadTest.data.queued}</strong> queued
                </div>
                <div className={loadTest.data.doubleBookings === 0 ? "good-text" : "bad-text"}>
                  <strong>{loadTest.data.doubleBookings}</strong> double-bookings
                </div>
                <div className="load-meta">
                  {loadTest.data.durationMs} ms · {loadTest.data.jobsPerSecond} jobs/s · p99{" "}
                  {loadTest.data.p99Ms} ms
                  {loadTest.data.errors > 0 ? ` · ${loadTest.data.errors} errors` : ""}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Jobs</h2>
          <span className="panel-meta">{jobs.length} total · newest first</span>
        </div>
        <div className="table-wrap">
          <table className="jobs-table" data-testid="jobs-table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Status</th>
                <th>Assigned worker</th>
                <th>Longitude</th>
                <th>Latitude</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    No jobs yet. Create one above to send it through FastAPI.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id} data-testid={`job-row-${job.id}`}>
                    <td className="mono">#{job.id}</td>
                    <td>
                      <StatusPill status={job.status} />
                    </td>
                    <td className="mono">
                      {job.assignedWorkerId !== null ? `#${job.assignedWorkerId}` : "—"}
                    </td>
                    <td className="mono">{fmtCoord(job.lon)}</td>
                    <td className="mono">{fmtCoord(job.lat)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="footer">
        Next.js + tRPC + Drizzle + TanStack Query on top of FastAPI / PostGIS. Reads: Drizzle
        (read-only) · Writes: FastAPI.
      </footer>
    </main>
  );
}
