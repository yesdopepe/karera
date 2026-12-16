import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

import { expectedMigrations, inspectLedger } from "./preview-schema-evidence.mjs";

const migrationsFolder = fileURLToPath(new URL("../drizzle/", import.meta.url));
const host = "127.0.0.1";

async function freeLocalPort() {
  const reservation = createServer();
  return new Promise((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, host, () => {
      const { port } = reservation.address();
      reservation.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

// An explicit opt-in starts a new local cluster. The test never accepts an
// existing server, a connection URL, or a deploy credential.
test("verify the read-only Preview ledger query against freshly migrated PostgreSQL", {
  skip: process.env.KARERA_LOCAL_LEDGER_REHEARSAL !== "1",
  timeout: 60_000,
}, async () => {
  // Canonicalize the parent so the server's data-directory check also works
  // when the OS temporary directory is reached through a symlink.
  const root = mkdtempSync(join(realpathSync(tmpdir()), "karera-ledger-"));
  const dataDir = join(root, "data");
  const password = randomBytes(32).toString("hex");
  const user = "karera_ledger_fixture";
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH ?? "",
    HOME: root,
    LANG: "C",
  };
  function command(binary, args, timeout = 18_000) {
    const result = spawnSync(binary, args, { env, encoding: "utf8", timeout });
    assert.ifError(result.error);
    assert.equal(result.status, 0, binary + " failed: " + result.stderr);
  }
  let client;
  let clusterInitialized = false;
  try {
    // Both spawns use an allowlisted environment and this fresh cluster.
    const passwordFile = join(root, "fixture-password");
    writeFileSync(passwordFile, password + "\n", { mode: 0o600 });
    command("initdb", [
      "-D", dataDir, "-U", user, "-A", "scram-sha-256", "--pwfile=" + passwordFile,
      "--no-locale", "--encoding=UTF8",
    ]);
    unlinkSync(passwordFile);
    clusterInitialized = true;
    // If another process takes the port, pg_ctl must fail before any client
    // connection. Also positively verify the initialized cluster before writes.
    const port = await freeLocalPort();
    command("pg_ctl", [
      "-D", dataDir, "-l", join(root, "postgres.log"), "-w", "-t", "15",
      "-o", "-h " + host + " -c unix_socket_directories='' -p " + port,
      "start",
    ]);
    client = new pg.Client({
      host, port, user, database: "postgres", password, ssl: false,
      options: "-c application_name=karera_preview_ledger_fixture",
      connectionTimeoutMillis: 3_000, query_timeout: 5_000,
    });
    await client.connect();
    assert.deepEqual((await client.query(
      "SELECT current_user AS role, host(inet_server_addr()) AS host, current_setting('data_directory') AS directory",
    )).rows, [{ role: user, host, directory: dataDir }]);

    await migrate(drizzle(client), { migrationsFolder });
    const expected = expectedMigrations();
    const baseline = await client.query(
      "SELECT created_at::text AS stamp, hash FROM drizzle.__drizzle_migrations ORDER BY created_at",
    );
    assert.deepEqual(baseline.rows, expected.map(({ stamp, hash }) => ({ stamp, hash })));

    const queries = [];
    const auditingClient = {
      async query(sql, parameters) {
        queries.push(sql);
        if (sql.startsWith("SELECT")) {
          for (const [name, setting] of [
            ["transaction_read_only", "on"], ["statement_timeout", "3s"], ["search_path", "pg_catalog"],
          ]) {
            assert.deepEqual((await client.query("SHOW " + name)).rows, [{ [name]: setting }]);
          }
        }
        return client.query(sql, parameters);
      },
    };
    const first = expected[0];
    const initial = await inspectLedger(auditingClient, expected);
    assert.deepEqual(initial, {
      verified: true, exact: true, unexpected: false,
      migrations: expected.map(({ name }) => ({ name, status: "exact" })),
    });
    assert.equal(queries.at(-1), "ROLLBACK");
    assert.deepEqual((await client.query("SHOW transaction_read_only")).rows, [{ transaction_read_only: "off" }]);

    const insert = (stamp, hash) => client.query(
      "INSERT INTO drizzle.__drizzle_migrations (created_at, hash) VALUES ($1, $2)", [stamp, hash],
    );
    const remove = (stamp) => client.query(
      "DELETE FROM drizzle.__drizzle_migrations WHERE created_at = $1", [stamp],
    );
    // The harness alone mutates its own disposable ledger to test fixtures.
    await remove(first.stamp);
    assert.equal((await inspectLedger(client, expected)).migrations[0].status, "missing");
    await insert(first.stamp, "synthetic-different-hash");
    const different = await inspectLedger(client, expected);
    assert.equal(different.migrations[0].status, "different");
    assert.doesNotMatch(JSON.stringify(different), /synthetic-different-hash/);
    await remove(first.stamp);
    await insert(first.stamp, first.hash);
    await insert(first.stamp, first.hash);
    const duplicate = await inspectLedger(client, expected);
    assert.equal(duplicate.migrations[0].status, "different");
    assert.equal(duplicate.unexpected, false);
    await remove(first.stamp);
    await insert(first.stamp, first.hash);

    await insert("1", "synthetic-unexpected-hash");
    const unexpected = await inspectLedger(client, expected);
    assert.equal(unexpected.unexpected, true);
    assert.equal(unexpected.exact, false);
    assert.doesNotMatch(JSON.stringify(unexpected), /synthetic-unexpected-hash/);
    await remove("1");

    // Exercise real PostgreSQL failure recovery, not a simulated driver error.
    await client.query("ALTER TABLE drizzle.__drizzle_migrations RENAME TO temporarily_unavailable");
    await assert.rejects(inspectLedger(auditingClient, expected), { code: "42P01" });
    assert.equal(queries.at(-1), "ROLLBACK");
    await client.query("ALTER TABLE drizzle.temporarily_unavailable RENAME TO __drizzle_migrations");
    assert.deepEqual(await inspectLedger(client, expected), initial);
  } finally {
    try {
      await client?.end();
    } finally {
      try {
        if (clusterInitialized) {
          const status = spawnSync("pg_ctl", ["-D", dataDir, "status"], { env, timeout: 3_000 });
          if (status.status !== 3) command("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "-t", "15", "stop"]);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  }
});
