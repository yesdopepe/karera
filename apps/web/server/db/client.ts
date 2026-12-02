import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

const parsed = new URL(connectionString);
const isLocalDatabase = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);

const configuredMax = Number.parseInt(process.env.DATABASE_MAX_CONNECTIONS ?? "1", 10);
const maxConnections = Number.isFinite(configuredMax) && configuredMax > 0 ? configuredMax : 1;

const sslCaBase64 = process.env.DATABASE_SSL_CA_BASE64?.trim();
const ssl = isLocalDatabase
  ? false
  : sslCaBase64
    ? {
        rejectUnauthorized: true,
        ca: Buffer.from(sslCaBase64, "base64").toString("utf8"),
      }
    : {
        // Encrypt the connection. Set DATABASE_SSL_CA_BASE64 to the Supabase
        // root certificate to upgrade this to full certificate verification.
        rejectUnauthorized: false,
      };

/**
 * Runtime pool for Next.js/serverless usage.
 *
 * The supplied Supabase URL uses the shared transaction pooler (port 6543).
 * We use node-postgres rather than Postgres.js to avoid transaction-mode query
 * pipelining issues. Drizzle sends ordinary unnamed parameterized queries, so
 * node-postgres does not opt into named prepared statements.
 */
export const pool = new Pool({
  connectionString,
  max: maxConnections,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 20_000,
  allowExitOnIdle: true,
  ssl,
});

export const db = drizzle({ client: pool, schema });

export type Database = typeof db;
