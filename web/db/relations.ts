import { relations } from "drizzle-orm/relations";
import { jobs, workers } from "./schema";

export const jobsRelations = relations(jobs, ({ one }) => ({
  worker: one(workers, {
    fields: [jobs.assignedWorkerId],
    references: [workers.id],
  }),
}));

export const workersRelations = relations(workers, ({ many }) => ({
  jobs: many(jobs),
}));
