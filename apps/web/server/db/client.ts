import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { parseDatabaseConnection } from "./connection";
import * as schema from "./schema";

const connection = parseDatabaseConnection(process.env.DATABASE_URL, process.env.DATABASE_SSL_CA_BASE64);
const configuredMax = Number(process.env.DATABASE_MAX_CONNECTIONS ?? "1");
const maxConnections = Number.isSafeInteger(configuredMax) && configuredMax > 0 ? configuredMax : 1;

/**
 * Runtime pool for Next.js/serverless usage. The shared Supabase transaction
 * pooler (port 6543) works with node-postgres and Drizzle's ordinary unnamed
 * parameterized queries. Do not use named prepared statements on that pooler.
 */
export const pool = new Pool({
  ...connection,
  max: maxConnections,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 20_000,
  allowExitOnIdle: true,
});

export const db = drizzle({ client: pool, schema });

export type Database = typeof db;
