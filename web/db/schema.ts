import { customType, index, integer, pgTable, serial, text } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * PostGIS `geography` has no native Drizzle type. `drizzle-kit pull` therefore
 * emits `unknown("location")` with a "failed to parse database type" TODO.
 *
 * We type the column as a custom type so inserts/selects stay strongly typed,
 * and read coordinates in queries with raw expressions:
 *   ST_X(location::geometry), ST_Y(location::geometry)
 * The dashboard itself only ever reads (no inserts/updates).
 */
export const geography = customType<{ data: string; driverData: string }>({
  dataType() {
    return "geography(Point, 4326)";
  },
});

export const workers = pgTable(
  "workers",
  {
    id: serial().primaryKey().notNull(),
    location: geography("location").notNull(),
    status: text().default("free").notNull(),
  },
  (table) => [
    index("idx_workers_free_location")
      .using("gist", table.location.op("gist_geography_ops"))
      .where(sql`(status = 'free'::text)`),
    index("idx_workers_location").using("gist", table.location.op("gist_geography_ops")),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: serial().primaryKey().notNull(),
    location: geography("location").notNull(),
    status: text().default("queued").notNull(),
    assignedWorkerId: integer("assigned_worker_id").references(() => workers.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    index("idx_jobs_location").using("gist", table.location.op("gist_geography_ops")),
  ],
);
