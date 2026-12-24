import { index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { user } from "./auth";
import { candidateProfiles, jobs, jobVersions } from "./core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

/**
 * Facts read from one job version by a model. Every value has a verbatim quote
 * in evidence, and a value the posting does not state is null.
 */
export const jobFeatures = pgTable(
  "job_features",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobVersionId: uuid("job_version_id")
      .notNull()
      .references(() => jobVersions.id, { onDelete: "cascade" }),
    extractionVersion: text("extraction_version").notNull(),
    model: text("model").notNull(),
    // ok or failed. A failed reading is retried a limited number of times.
    status: text("status").notNull(),
    attempts: integer("attempts").default(1).notNull(),
    workMode: text("work_mode"),
    taskFamily: text("task_family"),
    seniority: text("seniority"),
    locationMarket: text("location_market"),
    companyType: text("company_type"),
    language: text("language"),
    evidence: jsonb("evidence").$type<Record<string, string>>().default({}).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("job_features_version_extraction_unique").on(table.jobVersionId, table.extractionVersion),
  ],
).enableRLS();

/** Embedding of the profile facts the person approved. The text itself is not copied here. */
export const profileEmbeddings = pgTable("profile_embeddings", {
  candidateProfileId: uuid("candidate_profile_id")
    .primaryKey()
    .references(() => candidateProfiles.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  textHash: text("text_hash").notNull(),
  embedding: real("embedding").array().notNull(),
  ...timestamps,
}).enableRLS();

/** Similarity of each open job to the approved profile, used for the starting rank. */
export const profileMatches = pgTable(
  "profile_matches",
  {
    candidateProfileId: uuid("candidate_profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    score: real("score").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.candidateProfileId, table.jobId] }),
    index("profile_matches_job_idx").on(table.jobId),
  ],
).enableRLS();

/** A job the person saved or hid. */
export const jobMarks = pgTable(
  "job_marks",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    // saved or hidden.
    mark: text("mark").notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.jobId] }),
    index("job_marks_job_idx").on(table.jobId),
  ],
).enableRLS();
