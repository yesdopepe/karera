import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

import { evidence, expectedMigrations, inspectLedger, previewConnection } from "./preview-schema-evidence.mjs";

const ref = "a".repeat(20);
const testURL = (host, user) => {
  const url = new URL("postgresql://" + host + "/postgres");
  url.username = user;
  url.password = "fixture";
  return url.href;
};
const env = {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_TARGET_ENV: "preview",
  KARERA_EXPECTED_PREVIEW_VERCEL_PROJECT_ID: "prj_SyntheticA",
  VERCEL_PROJECT_ID: "prj_SyntheticA",
  KARERA_EXPECTED_PREVIEW_DEPLOYMENT_ID: "dpl_SyntheticA",
  VERCEL_DEPLOYMENT_ID: "dpl_SyntheticA",
  KARERA_EXPECTED_PREVIEW_DEPLOYMENT_HOST: "current.vercel.app",
  VERCEL_URL: "current.vercel.app",
  KARERA_EXPECTED_PREVIEW_BRANCH_HOST: "karera-git-feat-evidence.vercel.app",
  VERCEL_BRANCH_URL: "karera-git-feat-evidence.vercel.app",
  KARERA_EXPECTED_PREVIEW_BRANCH: "feat/evidence",
  VERCEL_GIT_COMMIT_REF: "feat/evidence",
  KARERA_EXPECTED_PREVIEW_SHA: "c".repeat(40),
  VERCEL_GIT_COMMIT_SHA: "c".repeat(40),
  KARERA_EXPECTED_PREVIEW_PROJECT_REF: ref,
  DATABASE_URL: testURL("aws-0-test-1.pooler.supabase.com:6543", "postgres." + ref),
};

test("only pinned Preview with a matching direct or pooled TLS connection", async () => {
  const pooled = await previewConnection(env);
  assert.equal(pooled.ssl.rejectUnauthorized, true);
  const direct = await previewConnection({
    ...env, DATABASE_URL: testURL("db." + ref + ".supabase.co", "postgres"),
  });
  assert.equal(direct.ssl.rejectUnauthorized, true);
  for (const changes of [
    { VERCEL: undefined }, { VERCEL_ENV: "production" }, { VERCEL_ENV: undefined },
    { VERCEL_TARGET_ENV: undefined }, { VERCEL_TARGET_ENV: "production" }, { VERCEL_TARGET_ENV: "custom-staging" },
    { VERCEL_PROJECT_ID: undefined }, { VERCEL_PROJECT_ID: "prj_Other" },
    { VERCEL_DEPLOYMENT_ID: undefined }, { VERCEL_DEPLOYMENT_ID: "dpl_Other" },
    { KARERA_EXPECTED_PREVIEW_VERCEL_PROJECT_ID: undefined }, { KARERA_EXPECTED_PREVIEW_DEPLOYMENT_ID: undefined },
    { VERCEL_PROJECT_ID: "bad", KARERA_EXPECTED_PREVIEW_VERCEL_PROJECT_ID: "bad" },
    { VERCEL_DEPLOYMENT_ID: "bad", KARERA_EXPECTED_PREVIEW_DEPLOYMENT_ID: "bad" },
    { VERCEL_URL: undefined }, { VERCEL_URL: "different.vercel.app" },
    { KARERA_EXPECTED_PREVIEW_DEPLOYMENT_HOST: undefined },
    { VERCEL_BRANCH_URL: undefined }, { VERCEL_BRANCH_URL: "different-git-branch.vercel.app" },
    { KARERA_EXPECTED_PREVIEW_BRANCH_HOST: undefined },
    { VERCEL_BRANCH_URL: "current.vercel.app", KARERA_EXPECTED_PREVIEW_BRANCH_HOST: "current.vercel.app" },
    { VERCEL_URL: env.VERCEL_BRANCH_URL, KARERA_EXPECTED_PREVIEW_DEPLOYMENT_HOST: env.VERCEL_BRANCH_URL },
    { VERCEL_GIT_COMMIT_REF: "main" }, { KARERA_EXPECTED_PREVIEW_BRANCH: undefined },
    { VERCEL_GIT_COMMIT_SHA: "d".repeat(40) }, { KARERA_EXPECTED_PREVIEW_SHA: undefined },
    { KARERA_EXPECTED_PREVIEW_SHA: "abc", VERCEL_GIT_COMMIT_SHA: "abc" },
    { KARERA_EXPECTED_PREVIEW_PROJECT_REF: undefined },
    { KARERA_EXPECTED_PREVIEW_PROJECT_REF: "b".repeat(20) },
    { DATABASE_URL: undefined, DATABASE_MIGRATION_URL: env.DATABASE_URL },
    { DATABASE_URL: env.DATABASE_URL + "?sslmode=disable" },
    { DATABASE_URL: env.DATABASE_URL.replace(".com:", ".com.invalid:") },
    { DATABASE_URL: env.DATABASE_URL.replace(":6543", ":3333") },
    { DATABASE_URL: env.DATABASE_URL.replace(/postgres$/, "other") },
    { DATABASE_URL: env.DATABASE_URL.replace(":fixture", "") },
    { DATABASE_URL: "postgresql://postgres:fixture@localhost/postgres" },
  ]) await assert.rejects(previewConnection({ ...env, ...changes }));

  for (const host of [
    "https://karera-git-feat-evidence.vercel.app",
    "karera-git-feat-evidence.vercel.app/sign-in",
    "karera-git-feat-evidence.vercel.app?x=1",
    "karera-git-feat-evidence.vercel.app:443",
    "karera-git-feat-evidence.vercel.app.example.invalid",
    "karera-git-feat-evidence.vercel.app.",
    "KARERA-git-feat-evidence.vercel.app",
    "karera-evidence.vercel.app",
  ]) await assert.rejects(previewConnection({
    ...env, VERCEL_BRANCH_URL: host, KARERA_EXPECTED_PREVIEW_BRANCH_HOST: host,
  }));
});

test("compare journal bytes by timestamp, exposing only name and status", () => {
  const expected = expectedMigrations();
  const rows = expected.map(({ stamp, hash }) => ({ stamp, hash }));
  const result = evidence(expected, [...rows].reverse());
  assert.deepEqual(result, {
    verified: true, exact: true, unexpected: false,
    migrations: expected.map(({ name }) => ({ name, status: "exact" })),
  });
  assert.equal(evidence(expected, rows.slice(1)).migrations[0].status, "missing");
  assert.equal(evidence(expected, [...rows, rows[0]]).migrations[0].status, "different");
  assert.equal(evidence(expected, [{ stamp: rows[0].stamp, hash: null }]).migrations[0].status, "different");
  const extra = evidence(expected, [...rows, { stamp: null, hash: "private" }]);
  assert.equal(extra.unexpected, true);
  assert.equal(extra.exact, false);
  assert.ok(!JSON.stringify(extra).includes("private"));
  rows[0].hash = "legacy";
  const changed = evidence(expected, rows);
  assert.equal(changed.exact, false);
  assert.equal(changed.migrations[0].status, "different");
  assert.ok(!JSON.stringify(changed).includes("legacy"));
});

test("read-only transaction, bounded ledger read, rollback even on failure", async () => {
  const expected = expectedMigrations();
  for (const fail of [true, false]) {
    const queries = [];
    const client = {
      async query(sql, params) {
        queries.push(sql);
        if (sql.startsWith("SELECT")) {
          assert.deepEqual(params, [expected.map(item => item.stamp)]);
          if (fail) throw new Error("unavailable");
          return { rows: expected };
        }
      },
    };
    if (fail) await assert.rejects(inspectLedger(client, expected), /unavailable/);
    else assert.equal((await inspectLedger(client, expected)).exact, true);
    assert.deepEqual(queries.slice(0, 3), [
      "BEGIN READ ONLY", "SET LOCAL statement_timeout = '3s'", "SET LOCAL search_path = pg_catalog",
    ]);
    assert.match(queries[3], /FROM drizzle\.__drizzle_migrations GROUP BY 1$/);
    assert.deepEqual(queries.slice(4), ["ROLLBACK"]);
  }
});

test("unsafe invocation exits nonzero with redacted output only", () => {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/preview-schema-evidence.mjs"], {
    cwd: new URL("../", import.meta.url), encoding: "utf8", env: { ...env, DATABASE_URL: "private-invalid-input" },
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { verified: false, exact: false });
});

// Keep even regression paths offline: fail the child if pg attempts a socket.
function runOffline(args, changes) {
  const guard = 'import { Socket } from "node:net"; Socket.prototype.connect = () => process.exit(99);';
  const result = spawnSync(process.execPath, [
    "--import", "tsx", // Initialize the loader's local IPC before blocking connections.
    "--import", "data:text/javascript," + encodeURIComponent(guard),
    "scripts/preview-schema-evidence.mjs", ...args,
  ], {
    cwd: new URL("../", import.meta.url), encoding: "utf8",
    env: { ...env, BETTER_AUTH_SECRET: "x".repeat(32), ...changes },
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 99, "unexpected network connection");
  assert.equal(result.stderr, "");
  return { status: result.status, output: JSON.parse(result.stdout) };
}

test("offline preflight checks both pinned origins and the callback base without opening a socket", () => {
  for (const [changes, valid, pinned, acceptsDeployment, acceptsBranch] of [
    [{}, true, true, true, true],
    [{ BETTER_AUTH_URL: "https://previous.vercel.app" }, true, false, false, true],
    [{ BETTER_AUTH_URL: "https://" + env.VERCEL_BRANCH_URL }, true, true, false, true],
    [{ BETTER_AUTH_URL: "https://" + env.VERCEL_BRANCH_URL, AUTH_TRUSTED_ORIGINS: "https://current.vercel.app" }, true, true, true, true],
    [{ NEXT_PUBLIC_APP_URL: "https://previous.vercel.app", AUTH_TRUSTED_ORIGINS: "https://current.vercel.app" }, true, false, true, true],
    [{ BETTER_AUTH_SECRET: "" }, false, false, false, false],
    [{ BETTER_AUTH_URL: "not-an-origin" }, false, false, false, false],
  ]) {
    const { status, output } = runOffline(["--preflight"], changes);
    const preflight = pinned && acceptsDeployment && acceptsBranch;
    assert.equal(status, preflight ? 0 : 1);
    assert.deepEqual(output, {
      preflight, ledgerChecked: false, authConfigValid: valid, authBaseUrlPinned: pinned,
      authAcceptsDeploymentOrigin: acceptsDeployment, authAcceptsBranchOrigin: acceptsBranch,
    });
  }
});

test("reject a mismatched target, invalid flags or stale auth before opening the ledger", () => {
  for (const changes of [
    { VERCEL_TARGET_ENV: "production" }, { VERCEL_GIT_COMMIT_SHA: "d".repeat(40) },
    { VERCEL_DEPLOYMENT_ID: "dpl_Other" }, { VERCEL_URL: "" },
    { VERCEL_BRANCH_URL: "", AUTH_TRUSTED_ORIGINS: "https://" + env.VERCEL_BRANCH_URL },
    { DATABASE_URL: "private-invalid-input" },
  ]) {
    assert.deepEqual(runOffline(["--preflight"], changes), {
      status: 1, output: { preflight: false, ledgerChecked: false },
    });
  }
  for (const args of [["--prefligt"], ["--preflight", "--extra"]]) {
    assert.deepEqual(runOffline(args, {}), { status: 1, output: { verified: false, exact: false } });
  }
  const stale = runOffline([], {
    BETTER_AUTH_URL: "https://previous.vercel.app", AUTH_TRUSTED_ORIGINS: "https://current.vercel.app",
  });
  assert.equal(stale.status, 1);
  assert.equal(stale.output.authBaseUrlPinned, false);
  assert.equal(stale.output.verified, false);
});
