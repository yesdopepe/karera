import { sql } from "drizzle-orm";
import { check, customType, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

// Keep original bytes outside candidate_profiles.profile_data and any
// generic profile endpoints, saved conversations, or model context.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const candidateResumes = pgTable("candidate_resumes", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  revision: uuid("revision").defaultRandom().notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  bytes: bytea("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (row) => [
  check("candidate_resumes_allowed_media", sql`${row.mimeType} IN ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')`),
  check("candidate_resumes_file_size", sql`octet_length(${row.bytes}) BETWEEN 1 AND 3145728`),
  check("candidate_resumes_name_size", sql`char_length(${row.filename}) BETWEEN 1 AND 120`),
]).enableRLS();
