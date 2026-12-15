import assert from "node:assert/strict";
import { test } from "node:test";

import { checkGmailGrant } from "./check-gmail-grant.mjs";

const env = {
  KARERA_GMAIL_GRANT_CHECK: "staging",
  VERCEL_ENV: "preview",
  GMAIL_CLIENT_ID: "synthetic-client",
  GMAIL_CLIENT_SECRET: "synthetic-secret",
  GMAIL_REFRESH_TOKEN: "synthetic-refresh-token",
};
const tokens = {
  access_token: "synthetic-access-token",
  expires_in: 3600,
  token_type: "Bearer",
  scope: "https://www.googleapis.com/auth/gmail.send",
};

test("refuses production, missing opt-in, omitted or invalid credentials before I/O", async () => {
  const unexpectedFetch = () => assert.fail("must not call Google");
  assert.deepEqual(await checkGmailGrant({ ...env, VERCEL_ENV: "production" }, unexpectedFetch), { status: "staging-only" });
  assert.deepEqual(await checkGmailGrant({ ...env, KARERA_GMAIL_GRANT_CHECK: "" }, unexpectedFetch), { status: "staging-only" });
  assert.deepEqual(await checkGmailGrant({ ...env, GMAIL_CLIENT_SECRET: "has whitespace", GMAIL_REFRESH_TOKEN: undefined }, unexpectedFetch),
    { status: "missing-or-invalid-config", variables: ["GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"] });
});

test("posts exactly once to Google's token endpoint, never Gmail; returns scope status only", async () => {
  const calls = [];
  const result = await checkGmailGrant(env, async (url, request) => {
    calls.push({ url, request });
    return Response.json(tokens);
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
  const { method, redirect, cache, body, headers, signal } = calls[0].request;
  assert.equal(method, "POST");
  assert.equal(redirect, "error");
  assert.equal(cache, "no-store");
  assert.equal(headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(Object.fromEntries(body), {
    grant_type: "refresh_token",
    client_id: env.GMAIL_CLIENT_ID,
    client_secret: env.GMAIL_CLIENT_SECRET,
    refresh_token: env.GMAIL_REFRESH_TOKEN,
  });
  assert.deepEqual(result, { status: "send-only-scope-confirmed" });
});

test("fails closed for missing scopes, broader grants and malformed tokens", async () => {
  for (const scope of [undefined, "", tokens.scope + " https://mail.google.com/"]) {
    assert.deepEqual(await checkGmailGrant(env, async () => Response.json({ ...tokens, scope })),
      { status: "scope-not-confirmed" });
  }
  for (const overrides of [{ access_token: "bad value" }, { expires_in: "3600" }, { token_type: "unknown" }]) {
    assert.deepEqual(await checkGmailGrant(env, async () => Response.json({ ...tokens, ...overrides })),
      { status: "unconfirmed-response" });
  }
});

test("classifies sanitized failures without retrying or reporting provider diagnostics", async () => {
  const cases = [
    [400, "invalid_grant", "grant-rejected"],
    [401, "invalid_client", "client-rejected"],
    [403, "sensitive", "unconfirmed-response"],
    [429, "sensitive", "google-unavailable"],
    [500, "sensitive", "google-unavailable"],
  ];
  for (const [code, error, status] of cases) {
    let calls = 0;
    assert.deepEqual(await checkGmailGrant(env, async () => {
      calls++;
      return Response.json({ error, error_description: "never output this" }, { status: code });
    }), { status });
    assert.equal(calls, 1);
  }
  assert.deepEqual(await checkGmailGrant(env, async () => { throw new Error("sensitive"); }),
    { status: "google-unavailable" });
  assert.deepEqual(await checkGmailGrant(env, async () => new Response("sensitive browser HTML")),
    { status: "unconfirmed-response" });
});
