import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const directory = new URL("../drizzle/", import.meta.url);

export function expectedMigrations() {
  const { dialect, entries } = JSON.parse(readFileSync(new URL("meta/_journal.json", directory), "utf8"));
  const files = new Set(readdirSync(directory).filter(name => name.endsWith(".sql")));
  if (dialect !== "postgresql" || !entries.length || entries.length !== files.size) throw new Error();
  return entries.map(({ idx, when, tag }, i) => {
    if (idx !== i || !Number.isSafeInteger(when) || when <= (entries[i - 1]?.when ?? 0)
      || !/^\d{4}_[a-z0-9_]+$/.test(tag) || !files.delete(tag + ".sql")) throw new Error();
    const sql = readFileSync(new URL(tag + ".sql", directory));
    return { name: tag, stamp: String(when), hash: createHash("sha256").update(sql).digest("hex") };
  });
}

// Independent pins are required. Never infer them from the deployment being audited.
const vercelHostname = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/;

function previewHosts(env) {
  const deploymentHost = env.KARERA_EXPECTED_PREVIEW_DEPLOYMENT_HOST;
  const branchHost = env.KARERA_EXPECTED_PREVIEW_BRANCH_HOST;
  if (env.VERCEL !== "1" || env.VERCEL_ENV !== "preview" || env.VERCEL_TARGET_ENV !== "preview"
    || !vercelHostname.test(deploymentHost ?? "") || deploymentHost !== env.VERCEL_URL
    || !vercelHostname.test(branchHost ?? "") || branchHost !== env.VERCEL_BRANCH_URL
    || !branchHost.includes("-git-") || branchHost === deploymentHost) throw new Error();
  return { deploymentHost, branchHost };
}

export async function previewConnection(env) {
  previewHosts(env);
  const branch = env.KARERA_EXPECTED_PREVIEW_BRANCH;
  const sha = env.KARERA_EXPECTED_PREVIEW_SHA;
  const project = env.KARERA_EXPECTED_PREVIEW_VERCEL_PROJECT_ID;
  const deployment = env.KARERA_EXPECTED_PREVIEW_DEPLOYMENT_ID;
  const ref = env.KARERA_EXPECTED_PREVIEW_PROJECT_REF;
  if (!branch?.trim() || branch !== env.VERCEL_GIT_COMMIT_REF
    || !/^[0-9a-f]{40}$/.test(sha ?? "") || sha !== env.VERCEL_GIT_COMMIT_SHA
    || !/^prj_[A-Za-z0-9]+$/.test(project ?? "") || project !== env.VERCEL_PROJECT_ID
    || !/^dpl_[A-Za-z0-9]+$/.test(deployment ?? "") || deployment !== env.VERCEL_DEPLOYMENT_ID
    || !/^[a-z0-9]{20}$/.test(ref ?? "")) throw new Error();

  // Share the runtime parser: reject connection-string TLS overrides, verify CA.
  const { parseDatabaseConnection } = await import("../server/db/connection.ts");
  const config = parseDatabaseConnection(env.DATABASE_URL, env.DATABASE_SSL_CA_BASE64);
  const { host, user, port, database, password, ssl } = config;
  const direct = host === "db." + ref + ".supabase.co" && user === "postgres" && port === 5432;
  const pooled = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)
    && user === "postgres." + ref && [5432, 6543].includes(port);
  if (!ssl?.rejectUnauthorized || !password || database !== "postgres" || !(direct || pooled)) throw new Error();
  return config;
}

export function evidence(expected, rows) {
  const migrations = expected.map(({ name, stamp, hash }) => {
    const matches = rows.filter(row => row.stamp === stamp);
    const status = !matches.length ? "missing"
      : matches.length === 1 && matches[0].hash === hash ? "exact" : "different";
    return { name, status };
  });
  const unexpected = rows.some(row => !expected.some(item => item.stamp === row.stamp));
  const exact = !unexpected && migrations.every(item => item.status === "exact");
  return { verified: true, exact, unexpected, migrations };
}

export async function inspectLedger(client, expected) {
  await client.query("BEGIN READ ONLY");
  try {
    await client.query("SET LOCAL statement_timeout = '3s'");
    await client.query("SET LOCAL search_path = pg_catalog");
    const { rows } = await client.query(
      // Collapse unknown timestamps into one bucket; duplicates never match.
      `SELECT CASE WHEN created_at = ANY($1::bigint[]) THEN created_at::text END AS stamp,
              CASE WHEN count(*) = 1 THEN min(hash) END AS hash
         FROM drizzle.__drizzle_migrations GROUP BY 1`,
      [expected.map(item => item.stamp)],
    );
    return evidence(expected, rows);
  } finally {
    await client.query("ROLLBACK");
  }
}

export async function authEvidence() {
  try {
    const { deploymentHost, branchHost } = previewHosts(process.env);
    const { getAuthRuntimeConfig } = await import("../server/auth/config.ts");
    const { baseURL, trustedOrigins } = getAuthRuntimeConfig();
    return {
      authConfigValid: true,
      // Additional trusted origins must not mask a stale callback destination.
      authBaseUrlPinned: baseURL === "https://" + deploymentHost || baseURL === "https://" + branchHost,
      authAcceptsDeploymentOrigin: trustedOrigins.includes("https://" + deploymentHost),
      authAcceptsBranchOrigin: trustedOrigins.includes("https://" + branchHost),
    };
  } catch {
    return { authConfigValid: false, authBaseUrlPinned: false, authAcceptsDeploymentOrigin: false, authAcceptsBranchOrigin: false };
  }
}

async function audit(config) {
  const expected = expectedMigrations();
  const { Client } = await import("pg");
  const client = new Client({ ...config, connectionTimeoutMillis: 5000, query_timeout: 5000 });
  let disconnected = false;
  client.on("error", () => { disconnected = true; });
  try {
    await client.connect();
    const result = await inspectLedger(client, expected);
    if (disconnected) throw new Error();
    return result;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  // Reject typos rather than falling through to a networked ledger read.
  const args = process.argv.slice(2);
  const preflight = args.length === 1 && args[0] === "--preflight";
  const validArgs = preflight || args.length === 0;
  const config = validArgs ? await previewConnection(process.env).catch(() => null) : null;
  const auth = config ? await authEvidence() : {};
  const ready = Boolean(auth.authConfigValid && auth.authBaseUrlPinned
    && auth.authAcceptsDeploymentOrigin && auth.authAcceptsBranchOrigin);

  if (preflight) {
    console.log(JSON.stringify({ preflight: ready, ledgerChecked: false, ...auth }));
    if (!ready) process.exitCode = 1;
  } else {
    // Never emit driver errors: they can contain credentials or infrastructure details.
    const result = ready ? await audit(config).catch(() => null) : null;
    console.log(JSON.stringify({ ...auth, ...(result ?? { verified: false, exact: false }) }));
    if (!result?.exact) process.exitCode = 1;
  }
}
