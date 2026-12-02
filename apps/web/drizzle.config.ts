import "dotenv/config";
import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;

if (!url) {
  throw new Error("DATABASE_MIGRATION_URL or DATABASE_URL must be set for Drizzle Kit");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
