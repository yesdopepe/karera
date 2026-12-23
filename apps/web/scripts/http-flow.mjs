import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import pg from "pg";

// The only direct DB operations seed/inspect fixtures; assertions exercise the HTTP routes.
const dsn = process.env.DATABASE_URL;
const match = dsn?.match(/^postgres(?:ql)?:\/\/([A-Za-z0-9._~-]+):([A-Za-z0-9._~-]+)@(127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})\/(karera_test|karera)$/);
const ci = process.env.CI === "true";
const fixturePort = ci ? "5432" : process.env.KARERA_HTTP_TEST_DB_PORT;
if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1" || !match || match[0] !== dsn ||
    match[4] !== fixturePort || Number(match[4]) > 65_535 || match[5] !== (ci ? "karera" : "karera_test")) {
  throw new Error("HTTP smoke requires a migrated disposable PostgreSQL database on literal loopback, " +
    "with KARERA_DISPOSABLE_TEST_DB=1 and an explicit matching KARERA_HTTP_TEST_DB_PORT locally.");
}
const [, user, password, host, dbPort, database] = match;
const pool = new pg.Pool({ user, password, host: host === "[::1]" ? "::1" : host, port: Number(dbPort),
  database, ssl: false, connectionTimeoutMillis: 5_000, statement_timeout: 5_000, query_timeout: 6_000,
  allowExitOnIdle: true });
const port = Number(process.env.KARERA_HTTP_TEST_PORT ?? 3087);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, "invalid HTTP test port");
const origin = `http://127.0.0.1:${port}`;
const require = createRequire(import.meta.url);
// Keep the synthetic session valid across child processes, as on a deployment
// restart. Never borrow the developer's local auth secret.
const testAuthSecret = createHash("sha256").update(randomUUID()).digest("hex");
function startServer() {
  const server = spawn(process.execPath, [
    "--require", fileURLToPath(new URL("./career-agent-http-fixtures.cjs", import.meta.url)),
    require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: new URL("../", import.meta.url),
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG"))),
      DATABASE_URL: dsn,
      NEXT_TELEMETRY_DISABLED: "1",
      BETTER_AUTH_URL: origin,
      NEXT_PUBLIC_APP_URL: origin,
      BETTER_AUTH_SECRET: testAuthSecret,
      DATABASE_MAX_CONNECTIONS: "4",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      GMAIL_REFRESH_TOKEN: "",
      KARERA_HTTP_TOGETHER_FIXTURE: "1",
      KARERA_ASSISTANT_MODE: "openai",
      KARERA_ASSISTANT_OPENAI_MODEL: "fixture/karera",
      KARERA_ASSISTANT_ENDPOINT: "https://api.together.ai/v1/chat/completions",
      KARERA_ASSISTANT_TOGETHER_API_KEY: "karera-http-fixture-key",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let listening = false;
  let spawnFailed = false;
  let output = "";
  server.stdout.setEncoding("utf8");
  server.stdout.pipe(process.stdout, { end: false });
  server.stdout.on("data", (chunk) => {
    if (!listening) {
      output = (output + chunk).slice(-8192);
      listening = /^\s*✓ Ready in /m.test(stripVTControlCharacters(output));
    }
  });
  server.on("error", () => { spawnFailed = true; });
  const closed = new Promise((resolve) => server.once("close", resolve));
  return {
    server, closed,
    get listening() { return listening; },
    get alive() { return !spawnFailed && !!server.pid && server.exitCode === null && server.signalCode === null; },
  };
}

async function settlesWithin(pending, timeout) {
  let timer;
  try {
    return await Promise.race([
      pending.then(() => true),
      new Promise((resolve) => { timer = setTimeout(resolve, timeout, false); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function stopServer(app) {
  if (app.alive) app.server.kill("SIGTERM");
  if (await settlesWithin(app.closed, 5_000)) return;
  if (app.alive) app.server.kill("SIGKILL");
  if (await settlesWithin(app.closed, 2_000)) return;
  app.server.stdout.destroy();
  app.server.unref();
  throw new Error("The owned Next.js test process did not stop.");
}

let app = startServer();
const emails = [];
const userIds = [];
const failures = [];

async function request(path, { method = "GET", body, cookie, timeout = 10_000 } = {}) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      Origin: origin,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  return { status: response.status, data: await response.json(), cookies: response.headers.getSetCookie() };
}

async function browserPage(path, cookie) {
  const response = await fetch(origin + path, {
    headers: { Accept: "text/html", ...(cookie ? { Cookie: cookie } : {}) },
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  const location = response.headers.get("location");
  return {
    status: response.status,
    location: location ? new URL(location, origin).pathname : null,
    html: await response.text(),
  };
}

async function ready(app) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (!app.alive) throw new Error("The owned Next.js test process exited before readiness.");
    // Wait for this child's own successful bind, not just some listener on the test port.
    if (app.listening) {
      try {
        const timeout = Math.max(1, Math.min(1_000, deadline - Date.now()));
        const result = await request("/api/ready", { timeout });
        if (app.alive && result.status === 200 && result.data.database === "ready") return;
      } catch {
        // The database may not be ready, or this child may have just exited.
      }
    }
    await wait(200);
  }
  throw new Error("The owned Next.js test process and its database did not become ready.");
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
  return { cookie, id: signup.data.user.id, email };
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
  await ready(app);
  const landing = await browserPage("/");
  assert.equal(landing.status, 200, "product landing is reachable");
  assert.match(landing.html, /href="\/sign-up"/, "the landing page leads to sign-up");
  assert.match(landing.html, /href="\/sign-in"/);
  assert.doesNotMatch(landing.html, /href="\/demo"|classroom demo/i);
  assert.equal((await browserPage("/demo")).status, 404, "public fixture route is absent");

  const signedOutAccount = await browserPage("/account");
  assert.equal(signedOutAccount.status, 307, "protected account redirects without a session");
  assert.equal(signedOutAccount.location, "/sign-in");
  const form = await browserPage("/sign-in");
  assert.equal(form.status, 200, "real sign-in form is reachable");
  assert.match(form.html, /Sign in to Karera/);
  assert.doesNotMatch(form.html, /Continue with Google/, "Google is offered only when it is configured");
  const signUpForm = await browserPage("/sign-up");
  assert.equal(signUpForm.status, 200, "sign-up form is reachable");
  assert.match(signUpForm.html, /autoComplete="new-password"/i);
  assert.doesNotMatch(form.html, /href="\/demo"|classroom demo/i);
  denied(await rpc("workflow.list", { limit: 10 }), 401, "UNAUTHORIZED", "anonymous list");
  const owner = await identity("owner");
  const other = await identity("other");
  assert.notEqual(owner.id, other.id);

  const accountEntry = await browserPage("/account", owner.cookie);
  assert.equal(accountEntry.status, 307, "the account root opens the assistant");
  assert.equal(accountEntry.location, "/account/assistant");
  const account = await browserPage("/account/settings", owner.cookie);
  assert.equal(account.status, 200, "signed-in account page");
  for (const page of ["assistant", "jobs", "applications", "outreach", "campaigns", "activity", "settings"]) {
    assert.ok(account.html.includes(`href="/account/${page}"`), `navigation leads to ${page}`);
  }
  assert.doesNotMatch(account.html, /href="\/demo"|classroom demo/i);
  assert.ok(account.html.includes(owner.email) && !account.html.includes(other.email), "show only the current account");
  const secondAccount = await browserPage("/account/settings", other.cookie);
  assert.equal(secondAccount.status, 200, "second user account page");
  assert.ok(secondAccount.html.includes(other.email) && !secondAccount.html.includes(owner.email), "second user's account stays isolated");
  const signedInForm = await browserPage("/sign-in", owner.cookie);
  assert.equal(signedInForm.status, 307, "existing session skips the sign-in screen");
  assert.equal(signedInForm.location, "/account/assistant", "an existing session opens chat directly");
  const reloadedAccount = await browserPage("/account/settings", owner.cookie);
  assert.equal(reloadedAccount.status, 200, "account remains available on reload");
  assert.ok(reloadedAccount.html.includes(owner.email));
  console.log("PASS signed-in pages, reload, and account separation");
  const planPath = "/api/assistant/campaign-plans";
  const planInput = { id: randomUUID(), revision: null, plan: {
    name: "Fixture outreach", audience: "ML recruiting teams", days: [3, 7],
  } };
  const createPlan = (cookie, body = planInput) => request(planPath, { method: "PUT", cookie, body });
  assert.equal((await request(planPath)).status, 401);
  assert.equal((await createPlan(undefined)).status, 401);
  const planned = await createPlan(owner.cookie);
  assert.equal(planned.status, 200);
  assert.deepEqual((await createPlan(owner.cookie)).data, planned.data);
  assert.deepEqual((await request(planPath, { cookie: other.cookie })).data, { drafts: [] });
  assert.equal((await createPlan(other.cookie)).status, 409, "peer cannot reuse another user's draft");
  const updated = await createPlan(owner.cookie, {
    ...planInput, revision: planned.data.draft.revision, plan: { ...planInput.plan, days: [] },
  });
  assert.equal(updated.status, 200);
  assert.deepEqual((await request(planPath, { cookie: owner.cookie })).data.drafts, [updated.data.draft]);
  const planRow = await pool.query("select status, follow_up_enabled from campaigns where id = $1", [planInput.id]);
  assert.deepEqual(planRow.rows, [{ status: "draft", follow_up_enabled: false }]);
  console.log("PASS authenticated campaign planning: private persistence, idempotent save, and no active follow-ups");

  const guestLeads = await browserPage("/account/leads?search=1&keyword=engineer", undefined);
  assert.equal(guestLeads.status, 307, "job search requires signed-in session before provider reads");
  assert.equal(guestLeads.location, "/sign-in");
  const leads = await browserPage("/account/leads", owner.cookie);
  assert.equal(leads.status, 200);
  assert.match(leads.html, /Find job leads/);
  assert.match(leads.html, /Search openings/);
  assert.doesNotMatch(leads.html, /Showing \d+ matching/);
  const guestLiveFiller = await browserPage("/account/application-preview/greenhouse/123");
  assert.equal(guestLiveFiller.status, 307, "live application preview is protected before data retrieval");
  assert.equal(guestLiveFiller.location, "/sign-in");
  const invalidLiveFiller = await browserPage("/account/application-preview/greenhouse/not-a-job", owner.cookie);
  assert.equal(invalidLiveFiller.status, 200, "invalid job shows a recoverable view without a provider request");
  assert.doesNotMatch(invalidLiveFiller.html, /<button[^>]+type="submit"/);
  console.log("PASS signed-in job finder and live filler entry; CI does not call public feeds");
  const guestFiller = await browserPage("/account/application-preview");
  assert.equal(guestFiller.status, 307, "application filler is protected");
  assert.equal(guestFiller.location, "/sign-in");
  const filler = await browserPage("/account/application-preview", owner.cookie);
  assert.equal(filler.status, 307, "old sample route leads to real applications");
  assert.equal(filler.location, "/account/assistant");
  const realEntry = await browserPage("/account/assistant?review=application", owner.cookie);
  assert.equal(realEntry.status, 200);
  assert.match(realEntry.html, /Choose an opening from the job results/);
  assert.doesNotMatch(realEntry.html, /Review sample answers|ada\.sample@example\.com/);
  console.log("PASS signed-in application entry has no example profile");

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

  // The typed pilot must create its own first approval; seed() is not used here.
  const anonymousPilot = await browserPage("/account/outreach");
  assert.equal(anonymousPilot.status, 307);
  assert.equal(anonymousPilot.location, "/sign-in");
  denied(await rpc("outreach.create", null, owner.cookie, true), 404, "NOT_FOUND", "sample draft API is absent");
  const topic = { tone: "concise", claim: "documented-api" };
  denied(await rpc("outreach.research", topic, undefined, true), 401, "UNAUTHORIZED", "anonymous research");
  const sources = success(await rpc("outreach.research", topic, owner.cookie, true), "check official-source fixture");
  assert.equal(sources.state, "available");
  assert.equal(sources.channel.canSend, false);
  const sourceRequest = { ...topic, snapshotId: sources.evidence.snapshotId };
  const createOutreachReview = () => rpc("outreach.createFromResearch", sourceRequest, owner.cookie, true);
  assert.equal(success(await rpc("outreach.latest", null, owner.cookie), "no prior pilot"), null);
  const preparations = await Promise.all([createOutreachReview(), createOutreachReview()]);
  const draft = success(preparations[0], "create evidence-linked draft without seeding");
  assert.deepEqual(success(preparations[1], "concurrent retry returns the same pending review"), draft);
  assert.equal(draft.status, "waiting_approval");
  assert.equal(draft.receipt, null);
  assert.equal(draft.review.capture.snapshotId, sources.evidence.snapshotId);
  assert.equal(draft.review.draft.recipient, "outreach-pilot@example.com");
  denied(await rpc("outreach.pending", null, undefined), 401, "UNAUTHORIZED", "pending review requires sign-in");
  const pendingReviews = success(await rpc("outreach.pending", null, owner.cookie), "owner pending reviews");
  assert.deepEqual(pendingReviews, { items: [{ workflowId: draft.workflowId, title: draft.review.draft.subject }], hasMore: false });
  assert.deepEqual(success(await rpc("outreach.pending", null, other.cookie), "peer pending reviews"), { items: [], hasMore: false });
  const inlineOutreach = await browserPage("/account/assistant?review=outreach&inline=1&draft=" + draft.workflowId, owner.cookie);
  assert.equal(inlineOutreach.status, 200);
  assert.doesNotMatch(inlineOutreach.html, /<section[^>]+aria-label="Career review"/);
  const pilotKey = ({ workflowId, approvalId, payloadHash }) => ({ workflowId, approvalId, expectedPayloadHash: payloadHash });
  const key = pilotKey(draft);
  denied(await rpc("outreach.get", { workflowId: draft.workflowId }, other.cookie), 404, "NOT_FOUND", "peer cannot read pilot");
  denied(await rpc("outreach.approve", key, other.cookie, true), 404, "NOT_FOUND", "peer cannot approve pilot");
  denied(await rpc("outreach.edit", { ...key, draft: { tone: "concise", claim: "documented-api" } }, other.cookie, true), 404, "NOT_FOUND", "peer cannot edit pilot");
  denied(await rpc("approval.decide", { approvalId: key.approvalId, expectedPayloadHash: key.expectedPayloadHash, decision: "approve" }, owner.cookie, true), 409, "CONFLICT", "generic approval cannot decide a pilot");
  const unsupported = await rpc("outreach.edit", { ...key, draft: { tone: "warm", claim: "hiring-claim" } }, owner.cookie, true);
  denied(unsupported, 400, "BAD_REQUEST", "real citation cannot support hiring claim");
  assert.match(unsupported.data.error.message, /Check official sources again/);
  assert.deepEqual(success(await rpc("outreach.get", { workflowId: draft.workflowId }, owner.cookie), "failed edit did not mutate the draft"), draft);
  const revision = success(await rpc("outreach.edit", { ...key, draft: { tone: "warm", claim: "documented-api" } }, owner.cookie, true), "edit creates fresh review");
  assert.equal(revision.version, 2);
  assert.notEqual(revision.approvalId, draft.approvalId);
  assert.notEqual(revision.payloadHash, draft.payloadHash);
  assert.equal(revision.receipt, null);
  denied(await rpc("outreach.approve", key, owner.cookie, true), 412, "PRECONDITION_FAILED", "cannot approve old version");
  const results = await Promise.all(Array.from({ length: 2 }, () => rpc("outreach.approve", pilotKey(revision), owner.cookie, true)));
  const first = success(results[0], "approve pilot");
  const retry = success(results[1], "retry same approval");
  assert.deepEqual(retry.receipt, first.receipt);
  assert.equal(first.receipt.id, revision.approvalId);
  assert.equal(first.receipt.emailsSent, 0);
  assert.equal(first.status, "completed");
  assert.deepEqual(success(await rpc("outreach.get", { workflowId: draft.workflowId }, owner.cookie), "recover receipt after reload"), first);
  assert.deepEqual(success(await rpc("outreach.latest", null, owner.cookie), "recover newest receipt from account"), first);
  assert.equal(success(await rpc("outreach.latest", null, other.cookie), "peer has no outreach history"), null);
  denied(await rpc("workflow.cancel", { workflowId: draft.workflowId }, owner.cookie, true), 409, "CONFLICT", "cannot cancel completed pilot");
  const receiptCount = await pool.query("select count(*)::int as n from approvals where workflow_id = $1 and decision_payload->>'receipt' is not null", [draft.workflowId]);
  assert.equal(receiptCount.rows[0].n, 1, "exactly one saved receipt");
  const auditCount = await pool.query("select count(*)::int as n from audit_events where workflow_id = $1 and event_type = 'outreach.dry_run.recorded'", [draft.workflowId]);
  assert.equal(auditCount.rows[0].n, 1, "exactly one receipt audit entry");
  const { summarizeHttpFixture } = require("tsx/cjs/api").require(
    "../../../evaluation/outreach/http-fixture.ts", import.meta.url);
  const fixture = summarizeHttpFixture({ sources, draft, revision, first, retry,
    savedReceipts: receiptCount.rows[0].n, auditEntries: auditCount.rows[0].n });
  assert.deepEqual(fixture, require("../../../evaluation/outreach/http-fixture.v1.json"),
    "The signed-in ikas fixture must match the redacted Q2 regression record");
  console.log("PASS signed-in outreach: source check, duplicate preparation, isolation, edit/reapproval, one saved receipt, and zero emails");

  const cancelledPilot = success(await createOutreachReview(), "create cancellable pilot");
  // A second tab saves the same wording again. Even if the content hash is
  // identical, Cancel draft in the original tab must not cancel the new review.
  const cancelKey = ({ workflowId, version }) => ({ workflowId, expectedVersion: version });
  const latestPilot = success(await rpc("outreach.edit", { ...pilotKey(cancelledPilot), draft: topic },
    owner.cookie, true), "save another version of the draft");
  assert.equal(latestPilot.payloadHash, cancelledPilot.payloadHash);
  assert.notEqual(latestPilot.approvalId, cancelledPilot.approvalId);
  denied(await rpc("workflow.cancel", cancelKey(cancelledPilot), owner.cookie, true),
    412, "PRECONDITION_FAILED", "a stale tab cannot cancel a later review");
  const draftLookup = { workflowId: latestPilot.workflowId };
  assert.deepEqual(success(await rpc("outreach.get", draftLookup, owner.cookie), "reload after stale cancellation"), latestPilot);
  success(await rpc("workflow.cancel", cancelKey(latestPilot), owner.cookie, true), "cancel the reviewed version");
  const cancelAudit = await pool.query("select count(*)::int as n from audit_events where workflow_id = $1 and event_type = 'workflow.cancelled'", [latestPilot.workflowId]);
  assert.equal(cancelAudit.rows[0].n, 1, "only the current review was cancelled");
  denied(await rpc("outreach.approve", pilotKey(latestPilot), owner.cookie, true), 409, "CONFLICT", "cancelled pilot cannot get a receipt");
  assert.equal(success(await rpc("outreach.get", { workflowId: cancelledPilot.workflowId }, owner.cookie), "cancelled view").receipt, null);

  const racing = success(await createOutreachReview(), "create race pilot");
  const raceLookup = { workflowId: racing.workflowId };
  const race = await Promise.all([
    rpc("outreach.approve", pilotKey(racing), owner.cookie, true),
    rpc("workflow.cancel", cancelKey(racing), owner.cookie, true),
  ]);
  assert.deepEqual(race.map((response) => response.status).sort(), [200, 409], "only one terminal action commits");
  const raced = success(await rpc("outreach.get", raceLookup, owner.cookie), "recover terminal result");
  assert.ok((raced.status === "completed" && raced.receipt) || (raced.status === "cancelled" && !raced.receipt));
  console.log("PASS outreach cancellation and approval are mutually exclusive");

  assert.equal((await request("/api/assistant", { method: "POST", body: { turns: ["Find job leads"] } })).status, 401);
  const assistantUi = await browserPage("/account/assistant", owner.cookie);
  assert.equal(assistantUi.status, 200);
  assert.match(assistantUi.html, /Together AI automatically interprets supported job filters/);
  assert.doesNotMatch(assistantUi.html, /type="checkbox"|Use Together AI to interpret job filters/,
    "the configured chat exposes AI by default without a checkbox");
  const ask = (turns) => request("/api/assistant", { method: "POST", body: { turns }, cookie: owner.cookie });
  const rolePrompt = await ask(["Find job leads"]);
  assert.equal(rolePrompt.status, 200);
  assert.match(rolePrompt.data.text, /kind of role/);
  const locationPrompt = await ask(["Find job leads", "Data engineer"]);
  assert.equal(locationPrompt.status, 200);
  assert.match(locationPrompt.data.text, /remote work/);
  const leadHandoff = await ask(["Find job leads", "Data engineer", "Remote"]);
  assert.equal(leadHandoff.data.handoff?.href, "/account/leads?search=1&keyword=Data+engineer&location=remote");
  assert.match(leadHandoff.data.text, /Data Engineer \(HTTP fixture\) at GitLab/);
  assert.match(leadHandoff.data.text, /Some boards were unavailable/);
  const prepare = "Prepare application for Greenhouse job 6543219870";
  assert.ok(leadHandoff.data.suggestions.includes(prepare));
  const politeSearch = await ask(["Could you help me find a remote data engineer job?"]);
  assert.equal(politeSearch.status, 200);
  assert.deepEqual(politeSearch.data.leadInterpretation, { intent: "search_leads", role: "data_engineer", location: "remote" },
    "authenticated chat uses the configured model without a request toggle");
  assert.equal(politeSearch.data.handoff?.href, "/account/leads?search=1&keyword=data+engineer&location=remote");
  assert.match(politeSearch.data.text, /Data Engineer \(HTTP fixture\) at GitLab/);
  assert.ok(politeSearch.data.suggestions.includes(prepare));
  const politeLeadsPage = await browserPage(politeSearch.data.handoff.href, owner.cookie);
  assert.equal(politeLeadsPage.status, 200);
  assert.ok(politeLeadsPage.html.includes("Data Engineer (HTTP fixture)"), "Job Leads page uses the same clean filters");
  const legacyLocal = await request("/api/assistant", { method: "POST", cookie: owner.cookie,
    body: { turns: ["Could you help me find a remote data engineer job?"], allowExternalInterpretation: false } });
  assert.equal(legacyLocal.data.leadInterpretation, undefined);
  assert.equal(legacyLocal.data.handoff?.href, politeSearch.data.handoff.href, "legacy local callers retain the same clean search");
  console.log("PASS default-on hosted-route model fixture and legacy local fallback, no network");
  const roleChoice = "Find remote data engineer or data analyst jobs";
  const clarification = await ask([roleChoice]);
  assert.equal(clarification.status, 200);
  assert.deepEqual(clarification.data.leadInterpretation, { intent: "clarify_roles", role: "unspecified", location: "remote" });
  assert.equal(clarification.data.handoff, undefined);
  assert.deepEqual(clarification.data.suggestions, ["Data engineer", "Data analyst"]);
  const selectedRole = await request("/api/assistant", { method: "POST", cookie: owner.cookie, body: {
    turns: [roleChoice, clarification.data.suggestions[0]],
    priorLeadInterpretations: [{ turn: 0, intent: clarification.data.leadInterpretation }],
  } });
  assert.equal(selectedRole.status, 200);
  assert.equal(selectedRole.data.handoff?.href, politeSearch.data.handoff.href);
  assert.match(selectedRole.data.text, /Data Engineer \(HTTP fixture\) at GitLab/);
  assert.ok(selectedRole.data.suggestions.includes(prepare));
  console.log("PASS model-driven role clarification → selected role → matching board result");
  const approvedEmail = "approved-flow@example.invalid";
  const approvedDetails = { portfolioUrl: "https://portfolio.example.invalid/karera-http",
    linkedinUrl: "https://www.linkedin.com/in/karera-http-example", earliestStartDate: "2031-04-15", residenceCountry: "Türkiye" };
  const approvedLeverDetails = { currentEmployer: "Karera Synthetic Workplace", bachelorUniversity: "Mock College",
    bachelorMajor: "Sample Science", bachelorGraduationYear: "2001" };
  await pool.query(`insert into candidate_profiles (user_id, profile_data) values ($1, $2::jsonb)
    on conflict (user_id) do update set profile_data = candidate_profiles.profile_data || excluded.profile_data`,
    [owner.id, JSON.stringify({ kareraApplicationContactV1: {
      v: 1, approvedAt: new Date().toISOString(),
      contact: { firstName: "", lastName: "", phone: "", email: approvedEmail, ...approvedDetails, ...approvedLeverDetails },
    } })]);
  const prepared = await ask(["Find job leads", "Data engineer", "Remote", prepare]);
  assert.equal(prepared.status, 200);
  assert.match(prepared.data.text, /5 of 6 answers ready; 1 confirmed required question still needs review/);
  assert.match(prepared.data.text, /Nothing was submitted/);
  assert.ok(!JSON.stringify(prepared.data).includes("Turkey"), "chat omits the matched option");
  assert.ok(!JSON.stringify(prepared.data).includes(approvedEmail), "chat must omit approved contact values");
  const chained = await ask(["Find remote data engineer jobs and prepare the first supported application."]);
  assert.match(chained.data.text, /selected the first supported match/);
  assert.match(chained.data.text, /5 of 6 answers ready/);
  const previewPath = "/account/application-preview/greenhouse/6543219870";
  assert.equal(prepared.data.handoff?.href, previewPath);
  assert.equal(chained.data.handoff?.href, previewPath);
  const ownReview = await browserPage(previewPath, owner.cookie);
  assert.equal(ownReview.status, 200);
  assert.ok(ownReview.html.includes(approvedEmail), "owner’s review can include the approved email");
  assert.match(ownReview.html, /single choice \(2 options\)/);
  assert.match(ownReview.html.replaceAll("<!-- -->", ""), /5 auto-filled from your approved profile · 0 confirmed by you for this review · 1 required question still needs your answer/);
  assert.match(ownReview.html, /<input[^>]*type="email"[^>]*readOnly=""[^>]*value="[^"]+"/i);
  assert.match(ownReview.html, /<select[^>]*disabled=""[^>]*><option[^>]*selected=""[^>]*>Turkey<\/option>/i);
  assert.match(ownReview.html, /Recheck published questions/);
  assert.doesNotMatch(ownReview.html, /<form\b|<input[^>]*type="file"|<button[^>]*type="submit"/i);
  assert.match(ownReview.html, />Turkey</, "the review uses the exact published option label");
  for (const [key, value] of Object.entries(approvedDetails)) {
    if (key !== "residenceCountry") assert.ok(ownReview.html.includes(value), "owner’s review includes approved " + key);
    assert.ok(!JSON.stringify(prepared.data).includes(value), "chat excludes approved " + key);
  }
  const supplementalPath = "/account/application-preview/greenhouse/6543219873";
  const supplemental = await ask(["Prepare application for Greenhouse job 6543219873"]);
  assert.equal(supplemental.status, 200);
  assert.equal(supplemental.data.handoff?.href, supplementalPath);
  assert.match(supplemental.data.text, /2 confirmed required questions still need review/);
  assert.match(supplemental.data.text, /didn’t provide the main question list/);
  assert.match(supplemental.data.text, /Nothing was submitted/);
  const supplementalReview = await browserPage(supplementalPath, owner.cookie);
  assert.equal(supplementalReview.status, 200);
  assert.match(supplementalReview.html.replaceAll("<!-- -->", ""),
    /0 auto-filled from your approved profile · 0 confirmed by you for this review · 2 required questions still need your answer/);
  assert.match(supplementalReview.html, /Privacy and consent/);
  assert.match(supplementalReview.html, /didn’t provide the main question list/);
  assert.doesNotMatch(supplementalReview.html, /Private fixture label|<form\b|<input[^>]*type="file"/i);
  assert.doesNotMatch(supplemental.data.text, /confirm the remaining supported answers/);
  const confirmationPath = "/account/application-preview/greenhouse/6543219874";
  const confirmation = await ask(["Prepare application for Greenhouse job 6543219874"]);
  assert.equal(confirmation.status, 200);
  assert.match(confirmation.data.text, /Can you confirm the remaining supported answers/);
  assert.match(confirmation.data.text, /Nothing was submitted/);
  assert.doesNotMatch(confirmation.data.text, /sponsorship for a visa|primary programming language|previously worked at or consulted for/i);
  assert.equal(confirmation.data.handoff?.href, confirmationPath);
  const confirmationReview = await browserPage(confirmationPath, owner.cookie);
  assert.equal(confirmationReview.status, 200);
  assert.match(confirmationReview.html, /id="greenhouse-required-guidance"/);
  assert.match(confirmationReview.html.replaceAll("<!-- -->", ""),
    /0 auto-filled from your approved profile · 0 confirmed by you for this review · 4 required questions still need your answer/);
  assert.equal((confirmationReview.html.match(/>See guided review above</g) ?? []).length, 3);
  assert.match(confirmationReview.html, /Have you previously worked at or consulted for GitLab\?/);
  assert.match(confirmationReview.html, />Answer on Greenhouse</, "unhandled question retains the Greenhouse fallback");
  assert.doesNotMatch(confirmationReview.html, /<form\b|<input[^>]*type="file"|<button[^>]*type="submit"/i);
  const changingPath = "/account/application-preview/greenhouse/6543219871";
  const firstView = await browserPage(changingPath, owner.cookie);
  assert.match(firstView.html.replaceAll("<!-- -->", ""), /1 auto-filled from your approved profile · 0 confirmed by you for this review · 0 required questions still need your answer/);
  assert.ok(firstView.html.includes(approvedEmail));
  const recheckedView = await browserPage(changingPath, owner.cookie);
  assert.equal(recheckedView.status, 200);
  assert.match(recheckedView.html.replaceAll("<!-- -->", ""), /0 auto-filled from your approved profile · 0 confirmed by you for this review · 1 required question still needs your answer/);
  assert.match(recheckedView.html, /Preferred contact address/);
  assert.ok(!recheckedView.html.includes(approvedEmail), "changed metadata must discard the prior suggestion");
  const peerReview = await browserPage(previewPath, other.cookie);
  assert.equal(peerReview.status, 200);
  assert.doesNotMatch(peerReview.html, />Turkey</, "the peer has no suggested residence");
  assert.ok(!peerReview.html.includes(approvedEmail), "peer’s review cannot include the owner’s email");
  for (const [key, value] of Object.entries(approvedDetails)) assert.ok(!peerReview.html.includes(value), "peer cannot see " + key);
  const peerPrepared = await request("/api/assistant", { method: "POST", body: { turns: [prepare] }, cookie: other.cookie });
  assert.match(peerPrepared.data.text, /0 of 6 answers ready/);
  console.log("PASS real HTTP agent search and application review, partial provider results and account isolation");
  const leverPreviewPath = "/account/application-preview/lever/getmidas/5934d4a2-14d7-4056-a336-b470b60df581";
  const leverFind = await browserPage("/account/leads?search=1&keyword=product&location=istanbul", owner.cookie);
  assert.equal(leverFind.status, 200);
  assert.ok(leverFind.html.includes(leverPreviewPath), "the checked Lever result links to its hosted form review");
  assert.equal((await browserPage(leverPreviewPath)).location, "/sign-in");
  const leverOwn = await browserPage(leverPreviewPath, owner.cookie);
  assert.equal(leverOwn.status, 200);
  assert.match(leverOwn.html, /Employer questions from Lever/);
  assert.match(leverOwn.html.replaceAll("<!-- -->", ""), /6 ready to copy/);
  assert.match(leverOwn.html, /Requirement unverified/);
  assert.match(leverOwn.html, /Resume\/CV/);
  assert.ok(leverOwn.html.includes(approvedDetails.linkedinUrl));
  for (const shown of ["Karera Synthetic Workplace", "MOCK COLLEGE", "Sample Science", "2001"]) {
    assert.ok(leverOwn.html.includes(`<p>${shown}</p>`), "owner’s exact approved answer");
  }
  assert.doesNotMatch(leverOwn.html, /<input[^>]*type="file"/);
  assert.doesNotMatch(leverOwn.html, /Generic contact checklist/);
  assert.ok(leverOwn.html.includes(approvedEmail));
  assert.ok(!leverOwn.html.includes("Ignore this custom field"));
  assert.ok(!leverOwn.html.includes("https://example.invalid/untrusted-apply"));
  const leverPeer = await browserPage(leverPreviewPath, other.cookie);
  assert.equal(leverPeer.status, 200);
  assert.ok(!leverPeer.html.includes(approvedEmail));
  assert.ok(!leverPeer.html.includes(approvedDetails.linkedinUrl));
  for (const notShown of ["Karera Synthetic Workplace", "MOCK COLLEGE", "Sample Science", "2001"]) {
    assert.ok(!leverPeer.html.includes(`<p>${notShown}</p>`), "peer cannot see owner’s matched values");
  }
  console.log("PASS authenticated Lever contact preview, provider limits and account isolation");

  // Two real prompt shapes on one synthetic posting. An approval for one
  // question must not fill the other, or an unrelated eligibility question.
  const projectPath = "/account/application-preview/greenhouse/6543219872";
  const projectCommand = "Prepare application for Greenhouse job 6543219872";
  const aiProject = "I built an AI-assisted code review and testing tool to prevent regressions. It reduced flaky test failures.";
  const releaseProject = "I built a CI/CD release tool in Go to reduce rollback delays. It cut rollback time from 20 to 8 minutes.";
  const projectCanary = /flaky test failures|rollback delays|20 to 8 minutes|CI\/CD release tool in Go|I built an AI-assisted/i;
  const seedProject = async (project) => {
    const facts = { role: "", skills: "", project };
    const patch = { kareraApplicationCvFactsV1: { v: 1, approvedAt: new Date().toISOString(), facts } };
    const updated = await pool.query("update candidate_profiles set profile_data = profile_data || $2::jsonb where user_id = $1",
      [owner.id, JSON.stringify(patch)]);
    assert.equal(updated.rowCount, 1);
  };
  const copyDraft = /aria-label="Copy employer question draft"/g;
  const checkNoProject = async (cookie) => {
    const page = await browserPage(projectPath, cookie);
    assert.equal(page.status, 200);
    assert.match(page.html, /No matching approved project fact/);
    assert.doesNotMatch(page.html, projectCanary);
    assert.equal(page.html.match(copyDraft)?.length ?? 0, 0);
  };
  await checkNoProject(owner.cookie);
  for (const project of [aiProject, releaseProject]) {
    await seedProject(project);
    const preparation = await ask([projectCommand]);
    assert.equal(preparation.status, 200);
    assert.equal(preparation.data.handoff?.href, projectPath);
    assert.match(preparation.data.text, /1 project draft from approved work facts/);
    assert.match(preparation.data.text, /0 of 3 answers ready; 3 confirmed required questions still need review/);
    assert.doesNotMatch(JSON.stringify(preparation.data), projectCanary);
    const page = await browserPage(projectPath, owner.cookie);
    assert.equal(page.status, 200);
    assert.ok(page.html.includes(project), "the owner's approved fact is available on the review page");
    assert.ok(!page.html.includes(project === aiProject ? releaseProject : aiProject), "old approval is not reused");
    const supportedIndex = project === aiProject ? 2 : 1;
    assert.ok(page.html.includes(`href="#greenhouse-review-question-${supportedIndex}"`), "draft link targets the matching prompt");
    assert.match(page.html, /Describe your work authorization\.<\/h3><span[^>]*>Answer on Greenhouse<\/span>/);
    assert.match(page.html, /Show supporting evidence/);
    assert.equal(page.html.match(copyDraft)?.length, 1, "only the supported question with matching evidence gets a draft");
    assert.doesNotMatch(page.html, /<form\b|<input[^>]*type="file"|<button[^>]*type="submit"/i);
  }
  await checkNoProject(other.cookie);
  const peerDraft = await request("/api/assistant", { method: "POST", body: { turns: [projectCommand] }, cookie: other.cookie });
  assert.equal(peerDraft.status, 200);
  assert.equal(peerDraft.data.handoff?.href, projectPath);
  assert.doesNotMatch(peerDraft.data.text, /1 project draft/);
  assert.doesNotMatch(JSON.stringify(peerDraft.data), projectCanary);
  console.log("PASS project evidence is owner-only; unsupported prompts stay blank and drafts are not ready fields");

  if (process.env.KARERA_APPLICATION_RUNS === "1") {
    const path = "/api/assistant/application-task";
    const id = randomUUID();
    const start = { action: "start", runId: id, goal: { role: "data engineer", location: null } };
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, { cookie: other.cookie })).data.task, null);
    const cross = await fetch(origin + path, { method: "POST", body: JSON.stringify(start),
      headers: { Origin: "https://untrusted.example.invalid", "Content-Type": "application/json", Cookie: owner.cookie },
      redirect: "error", signal: AbortSignal.timeout(10_000) });
    await cross.body?.cancel();
    assert.equal(cross.status, 403);
    const started = await request(path, { method: "POST", cookie: owner.cookie, body: start });
    assert.equal(started.status, 200);
    assert.equal(started.data.task.state, "awaiting_location");
    assert.deepEqual(started.data.task.trace, []);
    const submit = { action: "submit", runId: id };
    assert.equal((await request(path, { method: "POST", cookie: owner.cookie, body: submit })).status, 400,
      "application task exposes no submission action before review");
    // Start a different Next process against the same database before the
    // owner replies. A repeated request to the same process isn't a restart.
    const previousPid = app.server.pid;
    assert.ok(previousPid);
    await stopServer(app);
    app = startServer();
    await ready(app);
    assert.notEqual(app.server.pid, previousPid);
    // Recover with only the session cookie; the client need not retain the run ID.
    const recovered = await request(path, { cookie: owner.cookie });
    assert.equal(recovered.data.task.runId, id);
    assert.equal(recovered.data.task.state, "awaiting_location");
    assert.deepEqual(recovered.data.task, started.data.task, "new process recovers the exact pending task");
    assert.equal((await request(path, { cookie: other.cookie })).data.task, null);
    const duplicate = await request(path, { method: "POST", cookie: owner.cookie, body: { ...start, runId: randomUUID() } });
    assert.equal(duplicate.status, 409);
    const continueBody = { action: "advance", runId: id, location: "Remote" };
    assert.equal((await request(path, { method: "POST", cookie: other.cookie, body: continueBody })).status, 404);
    const match = await request(path, { method: "POST", cookie: owner.cookie, body: continueBody });
    assert.equal(match.data.task.state, "review_ready");
    assert.equal(match.data.task.review.id, id);
    assert.deepEqual(match.data.task.goal, { role: "data engineer", location: "Remote" });
    assert.deepEqual(match.data.task.trace, [
      { tool: "job_search", status: "match", sources: [
        { company: "GitLab", provider: "Greenhouse", url: "https://job-boards.greenhouse.io/gitlab", status: "ok" },
        { company: "Midas", provider: "Lever", url: "https://jobs.lever.co/getmidas", status: "ok" },
        { company: "Commencis", provider: "Lever", url: "https://jobs.lever.co/commencis", status: "unavailable" },
      ] },
      { tool: "application_questions", status: "review_ready",
        source: "https://job-boards.greenhouse.io/gitlab/jobs/6543219870" },
    ]);
    assert.equal((await request(path, { method: "POST", cookie: owner.cookie, body: submit })).status, 400,
      "a review is not application-submission approval");
    assert.equal(match.data.task.review.preparedCount, 5);
    assert.deepEqual(match.data.task.review.outstandingRequired, ["Work authorization"]);
    assert.ok(!JSON.stringify(match.data.task).includes(approvedEmail));
    assert.ok(!JSON.stringify(match.data.task).includes("Turkey"), "checkpoint omits the matched option");
    for (const value of Object.values(approvedDetails)) assert.ok(!JSON.stringify(match.data.task).includes(value));
    assert.deepEqual((await request(path, { cookie: owner.cookie })).data.task, match.data.task);
    assert.deepEqual((await request(path, { method: "POST", cookie: owner.cookie, body: continueBody })).data.task,
      match.data.task, "repeated advance returns the completed review");
    assert.equal((await request(path, { method: "POST", cookie: owner.cookie, body: { action: "remove", runId: id } })).data.task, null);
    assert.equal((await request(path, { cookie: owner.cookie })).data.task, null);
    console.log("PASS application interrupt survives a Next process restart, resumes over HTTP, and stays review-only");

    const projectRunId = randomUUID();
    const projectTask = await request(path, { method: "POST", cookie: owner.cookie, body: {
      action: "start", runId: projectRunId, goal: { role: "release engineer", location: "Remote" },
    } });
    assert.equal(projectTask.status, 200);
    const summary = projectTask.data.task.review;
    assert.equal(summary.jobId, "6543219872");
    assert.equal(summary.projectDraftCountAtPreparation, 1);
    assert.equal(summary.preparedCount, 0);
    assert.equal(summary.outstandingRequired.length, 3);
    assert.ok(summary.outstandingRequired.includes("Describe your work authorization."));
    assert.doesNotMatch(JSON.stringify(projectTask.data), projectCanary);
    assert.equal((await request(path, { cookie: other.cookie })).data.task, null);
    const blobs = await pool.query("select encode(blob, 'escape') as bytes from karera_agent.checkpoint_blobs where thread_id = $1",
      [projectRunId]);
    assert.ok(blobs.rowCount > 0);
    assert.doesNotMatch(JSON.stringify(blobs.rows), projectCanary);
    assert.equal((await request(path, { method: "POST", cookie: owner.cookie, body: { action: "remove", runId: projectRunId } })).data.task, null);
    console.log("PASS application task reports draft count without persisting the project answer");

    const noMatchId = randomUUID();
    const noMatchRole = "Fixture role with no supported listing";
    const noMatchStart = await request(path, { method: "POST", cookie: owner.cookie, body: {
      action: "start", runId: noMatchId, goal: { role: noMatchRole, location: null },
    } });
    assert.equal(noMatchStart.status, 200);
    assert.deepEqual(noMatchStart.data.task.goal, { role: noMatchRole, location: null });
    const noMatch = await request(path, { method: "POST", cookie: owner.cookie, body: {
      action: "advance", runId: noMatchId, location: "",
    } });
    assert.equal(noMatch.status, 200);
    assert.equal(noMatch.data.task.state, "blocked");
    assert.equal(noMatch.data.task.reason, "no_supported_match");
    assert.deepEqual(noMatch.data.task.goal, { role: noMatchRole, location: "" });
    assert.deepEqual(noMatch.data.task.trace.map(({ tool, status }) => [tool, status]), [["job_search", "no_supported_match"]]);
    assert.deepEqual((await request(path, { cookie: owner.cookie })).data.task, noMatch.data.task);
    assert.equal((await request(path, { cookie: other.cookie })).data.task, null);
    assert.equal((await request(path, { method: "POST", cookie: owner.cookie, body: { action: "remove", runId: noMatchId } })).data.task, null);
    console.log("PASS recovered task retains the exact role and explicit any-location after a terminal no-match");
  }
  await pool.query("update candidate_profiles set profile_data = profile_data - 'kareraApplicationCvFactsV1' where user_id = $1", [owner.id]);
  await checkNoProject(owner.cookie);
  assert.doesNotMatch((await ask([projectCommand])).data.text, /1 project draft/);

  const campaign = await ask(["Plan a campaign"]);
  assert.equal(campaign.data.handoff?.href, "/account/outreach");
  assert.match(campaign.data.text, /Live campaigns and follow-ups aren’t connected/);
  const campaignWorkspace = await browserPage("/account/assistant?review=campaign", owner.cookie);
  assert.equal(campaignWorkspace.status, 200);
  // The direct route renders a single, initially closed planner. The signed-in
  // browser fixture verifies hydration opens it and a save makes no outbound requests.
  assert.equal((campaignWorkspace.html.match(/aria-label="Campaign planner"/g) ?? []).length, 1);
  assert.match(campaignWorkspace.html, /Start a campaign/);
  assert.doesNotMatch(campaignWorkspace.html, /Prepare drafts|Approve dry run/);
  assert.equal((await browserPage("/account/outreach/campaign", owner.cookie)).status, 404);
  const retiredRoute = await fetch(origin + "/account/outreach/campaign/review", {
    method: "POST",
    headers: { Origin: origin, Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ operation: "prepare" }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  await retiredRoute.body?.cancel();
  assert.equal(retiredRoute.status, 404, "signed-in requests cannot reach the retired campaign test API");
  console.log("PASS signed-in chat and outreach fallback; campaign fixture page and API are absent");
  const workspacePanes = [
    ["leads&search=1&keyword=data+engineer&location=remote", /Data Engineer \(HTTP fixture\)/],
    ["application&job=6543219870", /Application questions/],
    ["application&board=getmidas&job=5934d4a2-14d7-4056-a336-b470b60df581", /Product Analyst \(Lever HTTP fixture\)/],
    ["profile", /Choose what Karera can reuse/],
    ["outreach", /Check official company evidence/],
  ];
  for (const [view, heading] of workspacePanes) {
    const path = `/account/assistant?review=${view}`;
    const guest = await browserPage(path);
    assert.equal(guest.status, 307, "embedded review requires sign-in");
    assert.equal(guest.location, "/sign-in");
    const signedIn = await browserPage(path, owner.cookie);
    assert.equal(signedIn.status, 200);
    assert.match(signedIn.html, heading);
    assert.match(signedIn.html, /aria-label="Career conversation"/);
    assert.equal((signedIn.html.match(/<main\b/g) ?? []).length, 1, "embedded review shares the workspace landmark");
  }
  const profileReturn = await browserPage("/account/assistant?review=profile&job=6543219870&facts=work", owner.cookie);
  assert.equal(profileReturn.status, 200);
  // React inserts comment nodes between interpolated text runs in server HTML.
  const profileMarkup = profileReturn.html.replace(/<!-- -->/g, "");
  assert.match(profileMarkup, /<a\b[^>]*\shref="\/account\/assistant\?review=application&amp;job=6543219870#career-review"[^>]*>Reopen Greenhouse posting #6543219870<\/a>/);
  assert.match(profileMarkup, /<details\b[^>]*\sopen=""[^>]*>\s*<summary\b[^>]*>Review work facts from a CV<\/summary>/);
  const embeddedLeads = await browserPage("/account/assistant?review=leads&search=1&keyword=data+engineer&location=remote", owner.cookie);
  assert.match(embeddedLeads.html, /\/account\/assistant\?review=application&amp;job=6543219870/);
  const embeddedOwner = await browserPage("/account/assistant?review=application&job=6543219870", owner.cookie);
  const embeddedPeer = await browserPage("/account/assistant?review=application&job=6543219870", other.cookie);
  assert.ok(embeddedOwner.html.includes(approvedEmail) && !embeddedPeer.html.includes(approvedEmail),
    "embedded application review isolates approved profile facts");
  const invalidWorkspace = await browserPage("/account/assistant?review=application&job=6543219870&job=6543219874", owner.cookie);
  assert.match(invalidWorkspace.html, /Review not found/);
  assert.doesNotMatch(invalidWorkspace.html, /id="greenhouse-review-title"/);
  console.log("PASS signed-in workspace renders search, application, profile, and outreach panes without bypassing ownership");


  for (const user of [owner, other]) {
    const logout = await request("/api/auth/sign-out", { method: "POST", body: {}, cookie: user.cookie });
    assert.equal(logout.status, 200, "sign out");
    const afterSignOut = await browserPage("/account", user.cookie);
    assert.equal(afterSignOut.status, 307, "sign out removes account access");
    assert.equal(afterSignOut.location, "/sign-in");
  }
  console.log("PASS sign-out revokes both synthetic sessions");

} catch (error) {
  failures.push(error);
}

// Shut down the app even if the database has stalled or gone away. A clean-up
// problem is reported next to the original failure, never instead of it.
for (const step of [
  () => stopServer(app),
  () => userIds.length && pool.query("delete from audit_events where user_id = any($1::text[])", [userIds]),
  () => emails.length && pool.query('delete from "user" where email = any($1::text[])', [emails]),
  async () => { if (!(await settlesWithin(pool.end(), 5_000))) throw new Error("The HTTP fixture pool did not drain."); },
]) {
  try { await step(); } catch (error) { failures.push(error); }
}
if (failures.length === 1) throw failures[0];
if (failures.length) throw new AggregateError(failures, "The HTTP flow and its clean-up failed.");
