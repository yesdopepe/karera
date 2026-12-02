import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

const configuredMax = Number.parseInt(process.env.DATABASE_MAX_CONNECTIONS ?? "1", 10);
const maxConnections = Number.isFinite(configuredMax) && configuredMax > 0 ? configuredMax : 1;

/**
 * The production URL currently uses Supabase's shared transaction pooler (port 6543).
 * That mode does not support prepared statements, so prepare:false is mandatory.
 * Keeping max=1 is a safer serverless default; raise only after measuring contention.
 */
export const postgresClient = postgres(connectionString, {
  prepare: false,
  max: maxConnections,
  connect_timeout: 10,
  idle_timeout: 20,
  max_lifetime: 60 * 30,
});

export const db = drizzle(postgresClient, { schema });

export type Database = typeof db;
