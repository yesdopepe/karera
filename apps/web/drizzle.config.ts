import "dotenv/config";
import { defineConfig } from "drizzle-kit";

import { parseDatabaseConnection } from "./server/db/connection";

const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const databaseUrl = process.env.DATABASE_URL;
if (!migrationUrl && !databaseUrl) {
  throw new Error("DATABASE_MIGRATION_URL or DATABASE_URL must be set for Drizzle Kit");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: parseDatabaseConnection(
    migrationUrl || databaseUrl,
    process.env.DATABASE_SSL_CA_BASE64,
    migrationUrl ? "DATABASE_MIGRATION_URL" : "DATABASE_URL",
  ),
  strict: true,
  verbose: true,
});
