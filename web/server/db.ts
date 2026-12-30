import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher";

// Small pool: the dashboard issues a handful of read-only queries every 2s.
const queryClient = postgres(connectionString, {
  max: 4,
  idle_timeout: 20,
  connect_timeout: 10,
});

export const db = drizzle(queryClient, { schema });
