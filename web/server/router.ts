import { initTRPC } from "@trpc/server";
import { desc, isNotNull, sql } from "drizzle-orm";
import { db } from "./db";
import { jobs, workers } from "@/db/schema";
import { createJobViaFastApi, FASTAPI_URL, jobInputSchema } from "./fastapi";

const t = initTRPC.create();

async function findDoubleBookings() {
  return db
    .select({
      workerId: jobs.assignedWorkerId,
      jobCount: sql<number>`count(*)::int`,
    })
    .from(jobs)
    .where(isNotNull(jobs.assignedWorkerId))
    .groupBy(jobs.assignedWorkerId)
    .having(sql`count(*) > 1`);
}

export const appRouter = t.router({
  /**
   * Read path 1: workers directly from Postgres via Drizzle.
   * PostGIS geography columns are read with raw ST_X/ST_Y expressions.
   */
  listWorkers: t.procedure.query(async () => {
    return db
      .select({
        id: workers.id,
        status: workers.status,
        lon: sql<number>`ST_X(${workers.location}::geometry)`.mapWith(Number),
        lat: sql<number>`ST_Y(${workers.location}::geometry)`.mapWith(Number),
      })
      .from(workers)
      .orderBy(workers.id);
  }),

  /** Read path 2: jobs directly from Postgres via Drizzle. */
  listJobs: t.procedure.query(async () => {
    return db
      .select({
        id: jobs.id,
        status: jobs.status,
        assignedWorkerId: jobs.assignedWorkerId,
        lon: sql<number>`ST_X(${jobs.location}::geometry)`.mapWith(Number),
        lat: sql<number>`ST_Y(${jobs.location}::geometry)`.mapWith(Number),
      })
      .from(jobs)
      .orderBy(desc(jobs.id));
  }),

  /**
   * Write path: forward to FastAPI so there is exactly one writer.
   * Never insert/update through Drizzle here.
   */
  createJob: t.procedure.input(jobInputSchema).mutation(async ({ input }) => {
    return createJobViaFastApi(input);
  }),

  /** Aggregates for the stats panel, including the double-booking check. */
  stats: t.procedure.query(async () => {
    const [workerRow, jobRow, doubles] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          free: sql<number>`(count(*) filter (where ${workers.status} = 'free'))::int`,
          busy: sql<number>`(count(*) filter (where ${workers.status} = 'busy'))::int`,
        })
        .from(workers)
        .then((rows) => rows[0]),
      db
        .select({
          total: sql<number>`count(*)::int`,
          assigned: sql<number>`(count(*) filter (where ${jobs.status} = 'assigned'))::int`,
          queued: sql<number>`(count(*) filter (where ${jobs.status} = 'queued'))::int`,
          done: sql<number>`(count(*) filter (where ${jobs.status} = 'done'))::int`,
          cancelled: sql<number>`(count(*) filter (where ${jobs.status} = 'cancelled'))::int`,
        })
        .from(jobs)
        .then((rows) => rows[0]),
      findDoubleBookings(),
    ]);

    return {
      workers: workerRow ?? { total: 0, free: 0, busy: 0 },
      jobs: jobRow ?? { total: 0, assigned: 0, queued: 0, done: 0, cancelled: 0 },
      doubleBookingCount: doubles.length,
      doubleBookings: doubles.map((d) => ({
        workerId: d.workerId,
        jobCount: d.jobCount,
      })),
      fetchedAt: new Date().toISOString(),
    };
  }),

  /**
   * Optional demo: fire 200 job creations through FastAPI with 32 concurrent
   * clients (the same shape as tests/test_fixed.py), then re-read the
   * double-booking count from Postgres. No writes happen from this app.
   */
  loadTest: t.procedure.mutation(async () => {
    const total = 200;
    const concurrency = 32;
    const startedAt = performance.now();
    const latencies: number[] = [];
    const results: Array<{ workerId: number | null; error?: string }> = [];
    let cursor = 0;

    async function client() {
      while (true) {
        const index = cursor++;
        if (index >= total) return;
        const t0 = performance.now();
        try {
          const result = await createJobViaFastApi({ lon: -122.42, lat: 37.77 });
          results.push({ workerId: result.worker_id });
        } catch (error) {
          results.push({
            workerId: null,
            error: error instanceof Error ? error.message : String(error),
          });
        } finally {
          latencies.push(performance.now() - t0);
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => client()));
    const durationMs = performance.now() - startedAt;

    const doubleBookings = await findDoubleBookings();

    latencies.sort((a, b) => a - b);
    const percentile = (p: number) =>
      latencies.length === 0
        ? 0
        : latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))];

    const assigned = results.filter((r) => r.workerId !== null).length;
    const errors = results.filter((r) => r.error);

    return {
      total,
      concurrency,
      assigned,
      queued: total - assigned - errors.length,
      errors: errors.length,
      firstError: errors[0]?.error ?? null,
      doubleBookings: doubleBookings.length,
      durationMs: Math.round(durationMs),
      jobsPerSecond: Math.round((total / durationMs) * 1000),
      p50Ms: Math.round(percentile(0.5)),
      p99Ms: Math.round(percentile(0.99)),
      fastapiUrl: FASTAPI_URL,
      finishedAt: new Date().toISOString(),
    };
  }),
});

export type AppRouter = typeof appRouter;
