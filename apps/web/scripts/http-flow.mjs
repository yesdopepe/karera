import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";

// The only direct DB operations seed/inspect fixtures; assertions exercise the HTTP routes.
const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid.invalid");
if (
  process.env.KARERA_DISPOSABLE_TEST_DB !== "1" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
  !["/karera", "/karera_test"].includes(database.pathname)
) {
  throw new Error("Use a migrated, disposable loopback database, with KARERA_DISPOSABLE_TEST_DB=1.");
}
const port = Number(process.env.KARERA_HTTP_TEST_PORT ?? 3087);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, "invalid HTTP test port");
const origin = `http://127.0.0.1:${port}`;
const require = createRequire(import.meta.url);
const server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: new URL("../", import.meta.url),
  env: {
    ...process.env,
    BETTER_AUTH_URL: origin,
    NEXT_PUBLIC_APP_URL: origin,
    BETTER_AUTH_SECRET: createHash("sha256").update(randomUUID()).digest("hex"),
    DATABASE_MAX_CONNECTIONS: "4",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    GMAIL_REFRESH_TOKEN: "",
  },
  stdio: "inherit",
});

const exit = once(server, "exit");
const pool = new pg.Pool({ connectionString: database.href, connectionTimeoutMillis: 5_000 });
const emails = [];
const userIds = [];

async function request(path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      Origin: origin,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  });
  return { status: response.status, data: await response.json(), cookies: response.headers.getSetCookie() };
}

async function ready() {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null || server.signalCode !== null) throw new Error("Next.js exited before readiness");
    try {
      const result = await request("/api/ready");
      if (result.status === 200 && result.data.database === "ready") return;
    } catch {
      // The loopback server may not have bound yet.
    }
    await wait(500);
  }
  throw new Error("Next.js and its test database did not become ready");
}

async function identity(label) {
  const email = `flow-${label}-${randomUUID()}@example.invalid`;
  const password = `Karera-CI-${randomUUID()}`;
  emails.push(email);
  const signup = await request("/api/auth/sign-up/email", { method: "POST", body: { email, password, name: label } });
  assert.equal(signup.status, 200, "test registration");
  userIds.push(signup.data.user.id);
  const login = await request("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(login.status, 200, "test sign in");
  // A production build sets Secure cookies. Pass the localhost-only test cookie explicitly.
  const cookie = login.cookies.map((part) => part.split(";", 1)[0]).join("; ");
  assert.ok(cookie, "sign in must return a session cookie");
  return { cookie, id: signup.data.user.id };
}

async function rpc(name, input, cookie, mutation = false) {
  return mutation
    ? request(`/api/trpc/${name}`, { method: "POST", body: input, cookie })
    : request(`/api/trpc/${name}?input=${encodeURIComponent(JSON.stringify(input))}`, { cookie });
}

function success(response, label) {
  assert.equal(response.status, 200, label);
  assert.ok(response.data.result && Object.hasOwn(response.data.result, "data"), label);
  return response.data.result.data;
}

function denied(response, status, code, label) {
  assert.equal(response.status, status, label);
  assert.equal(response.data.error?.data?.code, code, label);
}

async function seed(workflowId, userId, payload, expiresAt = null) {
  // Test fixtures are flat, with sorted keys, matching production's canonical JSON representation.
  const canonical = JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([left], [right]) => left.localeCompare(right))));
  const hash = createHash("sha256").update(canonical).digest("hex");
  const { rows } = await pool.query(
    "insert into approvals (workflow_id, user_id, action_type, payload_hash, payload, expires_at) values ($1,$2,$3,$4,$5,$6) returning id",
    [workflowId, userId, "test.dry_run", hash, payload, expiresAt],
  );
  return { approvalId: rows[0].id, expectedPayloadHash: hash };
}

try {
  await ready();
  denied(await rpc("workflow.list", { limit: 10 }), 401, "UNAUTHORIZED", "anonymous list");
  const owner = await identity("owner");
  const other = await identity("other");
  assert.notEqual(owner.id, other.id);

  const workflow = success(await rpc("workflow.create", { type: "outreach", initialState: { fixture: true } }, owner.cookie, true), "create outreach workflow");
  const lookup = { workflowId: workflow.id };
  assert.equal(success(await rpc("workflow.get", lookup, owner.cookie), "owner can read").id, workflow.id);
  denied(await rpc("workflow.get", lookup, other.cookie), 404, "NOT_FOUND", "another user cannot read");
  denied(await rpc("workflow.cancel", lookup, other.cookie, true), 404, "NOT_FOUND", "another user cannot cancel");
  assert.deepEqual(success(await rpc("workflow.list", { limit: 10 }, other.cookie), "other user's workflows"), []);
  console.log("PASS sign-in, anonymous gating, and cross-account workflow isolation");

  // No pending-approval creation or send endpoint exists; seed the review record directly.
  const payload = { body: "First synthetic draft.", recipient: "test@example.com", subject: "Demo" };
  const original = await seed(workflow.id, owner.id, payload);
  assert.ok(success(await rpc("approval.pending", { limit: 10 }, owner.cookie), "owner pending list").some((row) => row.id === original.approvalId));
  assert.deepEqual(success(await rpc("approval.pending", { limit: 10 }, other.cookie), "other pending list"), []);
  denied(await rpc("approval.decide", { ...original, decision: "approve" }, other.cookie, true), 404, "NOT_FOUND", "another user cannot approve");

  const editedPayload = { ...payload, body: "Edited synthetic draft." };
  const edited = success(await rpc("approval.decide", { ...original, decision: "edit", editedPayload }, owner.cookie, true), "edit with fresh review");
  assert.equal(edited.status, "edited");
  assert.equal(edited.approval.status, "pending");
  assert.deepEqual(edited.approval.payload, editedPayload);
  assert.notEqual(edited.approval.id, original.approvalId);
  denied(await rpc("approval.decide", { ...original, decision: "approve" }, owner.cookie, true), 409, "CONFLICT", "superseded approval no longer counts");
  denied(await rpc("approval.decide", { ...original, approvalId: edited.approval.id, decision: "approve" }, owner.cookie, true), 412, "PRECONDITION_FAILED", "stale payload fingerprint");
  console.log("PASS release requires fresh review after editing; stale hash and superseded record are rejected");

  const approve = { approvalId: edited.approval.id, expectedPayloadHash: edited.approval.payloadHash, decision: "approve" };
  const concurrent = await Promise.all([
    rpc("approval.decide", approve, owner.cookie, true),
    rpc("approval.decide", approve, owner.cookie, true),
  ]);
  const approved = concurrent.find((result) => result.status === 200);
  const duplicate = concurrent.find((result) => result.status === 409);
  assert.ok(approved && duplicate, `expected one approval and one conflict; got ${concurrent.map((result) => result.status)}`);
  assert.equal(success(approved, "one approval").status, "approved");
  denied(duplicate, 409, "CONFLICT", "retry must not approve twice");
  const audit = await pool.query("select event_type from audit_events where workflow_id = $1", [workflow.id]);
  assert.equal(audit.rows.filter((row) => row.event_type === "approval.approved").length, 1);
  console.log("PASS concurrent approval produces one committed decision and one audit record (not email dispatch)");

  const expired = await seed(workflow.id, owner.id, payload, new Date(Date.now() - 60_000));
  denied(await rpc("approval.decide", { ...expired, decision: "approve" }, owner.cookie, true), 412, "PRECONDITION_FAILED", "expired approval cannot be approved");
  const { rows } = await pool.query("select status from approvals where id = $1", [expired.approvalId]);
  assert.equal(rows[0]?.status, "expired", "expiration must persist despite HTTP precondition error");
  const rejected = await seed(workflow.id, owner.id, payload);
  assert.equal(success(await rpc("approval.decide", { ...rejected, decision: "reject" }, owner.cookie, true), "reject approval").status, "rejected");
  denied(await rpc("approval.decide", { ...rejected, decision: "approve" }, owner.cookie, true), 409, "CONFLICT", "rejected approval cannot be reused");
  console.log("PASS expiry persists and rejection cannot be turned into approval");

  const cancelled = await seed(workflow.id, owner.id, payload);
  assert.ok(success(await rpc("approval.pending", { limit: 10 }, owner.cookie), "pending before cancellation").some((row) => row.id === cancelled.approvalId));
  assert.equal(success(await rpc("workflow.cancel", lookup, owner.cookie, true), "owner cancels workflow").status, "cancelled");
  assert.ok(!success(await rpc("approval.pending", { limit: 10 }, owner.cookie), "pending after cancellation").some((row) => row.id === cancelled.approvalId));
  denied(await rpc("approval.decide", { ...cancelled, decision: "approve" }, owner.cookie, true), 409, "CONFLICT", "cancelled workflow cannot be approved");
  console.log("PASS workflow cancellation hides and blocks pending approvals");
} finally {
  try {
    if (userIds.length) await pool.query("delete from audit_events where user_id = any($1::text[])", [userIds]);
    if (emails.length) await pool.query('delete from "user" where email = any($1::text[])', [emails]);
  } finally {
    await pool.end();
    server.kill("SIGTERM");
    await exit;
  }
}

