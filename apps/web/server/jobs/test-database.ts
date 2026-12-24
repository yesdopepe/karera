import { Client } from "pg";

/**
 * Opens the disposable test database for a test file that looks at every open
 * job. The lock makes such files take turns when they run in parallel.
 */
export async function openTestDatabase() {
  const connectionString = process.env.DATABASE_URL ?? "";
  if (!process.env.CI && !/@(?:127\.0\.0\.1|localhost):\d+\/karera_test$/.test(connectionString)) {
    throw new Error("Use the disposable karera_test database");
  }
  // The pool has one connection by default, which would hide races between two requests.
  process.env.DATABASE_MAX_CONNECTIONS = "5";
  const { db, pool } = await import("../db/client");
  const lock = new Client({ connectionString });
  await lock.connect();
  await lock.query("select pg_advisory_lock(hashtext('karera-job-tests'))");
  return {
    db,
    close: async () => { await lock.end(); await pool.end(); },
  };
}
