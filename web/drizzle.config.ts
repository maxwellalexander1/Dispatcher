import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./db",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://dispatcher:dispatcher_pw@localhost:5432/dispatcher",
  },
  // Always introspect the live schema; never apply migrations from the web app.
  strict: true,
  verbose: true,
});
