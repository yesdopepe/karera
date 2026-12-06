import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

// Integration smoke only. Run against an already started local Next server
// configured for a freshly migrated throwaway PostgreSQL database.
const origin = process.env.KARERA_CAMPAIGN_TEST_ORIGIN;
const db = new URL(process.env.DATABASE_URL ?? "postgresql://invalid.invalid");
assert.ok(
  process.env.KARERA_DISPOSABLE_TEST_DB === "1" &&
  /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin ?? "") &&
  ["127.0.0.1", "localhost", "[::1]"].includes(db.hostname) &&
  ["/karera", "/karera_test"].includes(db.pathname),
  "Use a local app and disposable loopback karera or karera_test DB; set KARERA_DISPOSABLE_TEST_DB=1.",
);

const pool = new pg.Pool({ connectionString: db.href, connectionTimeoutMillis: 5_000 });
const page = "/account/outreach/campaign";
const api = page + "/review";
const users = [];
const sample = { recipients: ["sample-1", "sample-3"], tone: "concise", followUpDays: [3, 8] };

async function request(path, { body, cookie, from = origin } = {}) {
  const response = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: from, ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  return { status: response.status, location: response.headers.get("location"),
    data: response.headers.get("content-type")?.startsWith("application/json") ? await response.json() : null,
    cookies: response.headers.getSetCookie() };
}

async function identity(label) {
  const body = { name: label, email: `campaign-${randomUUID()}@example.com`, password: `Fixture-${randomUUID()}` };
  const signup = await request("/api/auth/sign-up/email", { body });
  assert.equal(signup.status, 200);
  users.push(signup.data.user.id);
  const cookie = signup.cookies.map((part) => part.split(";", 1)[0]).join("; ");
  assert.ok(cookie, "local signup should set its session cookie");
  return cookie;
}

function reviewOf(response) {
  assert.equal(response.status, 200);
  assert.ok(response.data.review);
  return response.data.review;
}

const prepare = (cookie) => request(api, { cookie, body: { operation: "prepare", input: sample } });
const decide = (cookie, review, type, extra) => request(api, { cookie, body: {
  operation: "decide", id: review.id, command: {
    type, reviewId: review.reviewId, expectedPayloadHash: review.payloadHash, ...extra,
  },
} });

try {
  const landing = await request(page);
  assert.equal(landing.status, 307);
  assert.equal(landing.location, "/sign-in");
  assert.equal((await request(api)).status, 401);
  assert.equal((await prepare()).status, 401);
  const owner = await identity("Campaign test owner");
  const peer = await identity("Campaign test peer");
  assert.equal((await request(page, { cookie: owner })).status, 200);
  assert.equal((await request(api, { cookie: owner, from: "https://example.invalid", body: { operation: "prepare", input: sample } })).status, 403);
  assert.equal((await request(api, { cookie: owner, body: { operation: "prepare", input: { ...sample, recipients: ["wrong@example.net"] } } })).status, 400);
  assert.equal((await request(api, { cookie: owner, body: { payload: "x".repeat(4096) } })).status, 413);
  const original = reviewOf(await prepare(owner));
  assert.equal(original.status, "pending");
  assert.equal(original.receipt, null);
  assert.equal((await request(api + "?id=" + original.id, { cookie: peer })).status, 404);
  assert.equal((await decide(peer, original, "approve")).status, 404);
  const edited = reviewOf(await decide(owner, original, "edit", { next: { ...sample, tone: "warm" } }));
  assert.equal(edited.version, 2);
  assert.equal((await decide(owner, original, "approve")).status, 412);
  const approvals = (await Promise.all([decide(owner, edited, "approve"), decide(owner, edited, "approve")])).map(reviewOf);
  assert.deepEqual(approvals[0].receipt, approvals[1].receipt);
  assert.equal(approvals[0].receipt.emailsSent, 0);
  assert.equal(approvals[0].receipt.scheduledJobs, 0);
  assert.deepEqual(reviewOf(await request(api, { cookie: owner })).receipt, approvals[0].receipt);
  const audit = await pool.query("select count(*)::int as n from audit_events where workflow_id=$1 and event_type=$2",
    [edited.id, "outreach.campaign.approved"]);
  assert.equal(audit.rows[0].n, 1);

  const pending = reviewOf(await prepare(owner));
  const [approved, cancelled] = await Promise.all([
    decide(owner, pending, "approve"),
    request("/api/trpc/workflow.cancel", { cookie: owner, body: { workflowId: pending.id } }),
  ]);
  assert.deepEqual([approved.status, cancelled.status].sort(), [200, 409], "approval and cancellation cannot both win");
  const final = reviewOf(await request(api + "?id=" + pending.id, { cookie: owner }));
  assert.equal(final.status, approved.status === 200 ? "approved" : "cancelled");
  console.log("Campaign HTTP smoke passed: auth, origin, fixture validation, stale review, replay, audit, and cancel race.");
} finally {
  try {
    if (users.length > 0) await pool.query('delete from "user" where id = any($1::text[])', [users]);
  } finally {
    await pool.end();
  }
}
