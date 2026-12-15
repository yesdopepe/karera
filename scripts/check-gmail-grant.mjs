#!/usr/bin/env node
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Keep this an operator-only staging diagnostic, never an HTTP route. It
// checks scope, not Gmail enablement, mailbox identity, or delivery readiness.
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const SECRET_NAMES = ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"];

function validCredential(value) {
  return typeof value === "string" && value.length <= 4096 && /^[\x21-\x7E]+$/.test(value);
}

export async function checkGmailGrant(env, request = globalThis.fetch) {
  if (env.KARERA_GMAIL_GRANT_CHECK !== "staging" ||
    (env.VERCEL_ENV && env.VERCEL_ENV !== "preview")) {
    return { status: "staging-only" };
  }

  const missing = SECRET_NAMES.filter((key) => !validCredential(env[key]));
  if (missing.length) return { status: "missing-or-invalid-config", variables: missing };

  try {
    const response = await request(TOKEN_URL, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: env.GMAIL_CLIENT_ID,
        client_secret: env.GMAIL_CLIENT_SECRET,
        refresh_token: env.GMAIL_REFRESH_TOKEN,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 429 || response.status >= 500) return { status: "google-unavailable" };
    if (![200, 400, 401].includes(response.status)) return { status: "unconfirmed-response" };
    const body = await response.json().catch(() => null);
    if (response.status !== 200) {
      if (body?.error === "invalid_grant") return { status: "grant-rejected" };
      if (body?.error === "invalid_client") return { status: "client-rejected" };
      return { status: "unconfirmed-response" };
    }

    if (!validCredential(body?.access_token) ||
      typeof body.token_type !== "string" || body.token_type.toLowerCase() !== "bearer" ||
      !Number.isSafeInteger(body.expires_in) || body.expires_in < 1) {
      return { status: "unconfirmed-response" };
    }
    if (typeof body.scope !== "string" || body.scope.trim() !== SEND_SCOPE) {
      // Never echo returned scopes or silently infer them from local config.
      return { status: "scope-not-confirmed" };
    }
    return { status: "send-only-scope-confirmed" };
  } catch {
    // Network error details may contain credentials; never surface them.
    return { status: "google-unavailable" };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await checkGmailGrant(process.env);
  console.log(JSON.stringify(result));
  if (result.status !== "send-only-scope-confirmed") process.exitCode = 1;
}
