import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";

if (process.env.KARERA_DISPOSABLE_LOAD !== "1" || process.argv.length !== 2) {
  throw new Error("Use bash evaluation/load/reproduce.sh --signed-in without other arguments.");
}

// Fixed loopback origin and route set; no input changes concurrency, duration, or target.
const origin = "http://127.0.0.1:39176";
const userCount = 3;
const iterations = 5;
const routeLimits = { "/api/health": 500, "/api/ready": 500, "/account": 1000, "/account/assistant": 1000 };

async function call(path, { cookie, body, signal } = {}) {
  const res = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: origin,
      Accept: path.startsWith("/api/") ? "application/json" : "text/html",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(2500)]) : AbortSignal.timeout(3000),
  });
  // Complete the body read inside each measured request, not just the response headers.
  return { status: res.status, text: await res.text(), headers: res.headers };
}

async function session() {
  const email = `load-${randomUUID()}@example.invalid`;
  const password = `Karera-Load-${randomUUID()}`;
  const signup = await call("/api/auth/sign-up/email", { body: { name: "Karera load fixture", email, password } });
  assert.equal(signup.status, 200, "local fixture registration");
  const login = await call("/api/auth/sign-in/email", { body: { email, password } });
  assert.equal(login.status, 200, "local fixture sign-in");
  // Secure production cookies are passed here only to this fixed local origin.
  const cookie = login.headers.getSetCookie().map((part) => part.split(";", 1)[0]).join("; ");
  assert.ok(cookie, "local fixture sign-in returned a cookie");
  return { email, cookie };
}

const users = [];
for (let i = 0; i < userCount; i++) users.push(await session());

function verify(path, res, user) {
  assert.equal(res.status, 200, `${path}: expected response without redirects`);
  switch (path) {
    case "/api/health": {
      const data = JSON.parse(res.text);
      assert.equal(data.status, "ok");
      assert.equal(data.service, "karera-web");
      break;
    }
    case "/api/ready": {
      const data = JSON.parse(res.text);
      assert.equal(data.status, "ready");
      assert.equal(data.database, "ready");
      break;
    }
    case "/account":
      assert.match(res.text, /Open career workspace/, "signed-in account renders");
      assert.ok(res.text.includes(user.email), "account shows the current fixture");
      assert.ok(users.every((peer) => peer === user || !res.text.includes(peer.email)), "account excludes peer fixtures");
      break;
    case "/account/assistant":
      assert.match(res.text, /Message Karera/, "signed-in assistant composer renders");
      break;
  }
}

const routes = Object.keys(routeLimits);
// Warm these exact routes once per user, but do not count setup/first-hit compilation.
for (const user of users) for (const path of routes) verify(path, await call(path, user), user);

const samples = new Map(routes.map((path) => [path, []]));
const budget = AbortSignal.timeout(20_000);
const stop = new AbortController();
const signal = AbortSignal.any([budget, stop.signal]);
const measuredAt = performance.now();

try {
  await Promise.all(users.map(async (user) => {
    for (let i = 0; i < iterations; i++) {
      for (const path of routes) {
        signal.throwIfAborted();
        const startedAt = performance.now();
        const res = await call(path, { cookie: user.cookie, signal });
        const durationMs = performance.now() - startedAt;
        verify(path, res, user);
        samples.get(path).push(durationMs);
      }
      if (i + 1 < iterations) await pause(1000, undefined, { signal });
    }
  }));
} catch (error) {
  stop.abort();
  throw error;
}

const results = routes.map((path) => {
  const durations = samples.get(path).toSorted((a, b) => a - b);
  assert.equal(durations.length, userCount * iterations, `${path}: sample count`);
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1];
  assert.ok(p95 < routeLimits[path], `${path}: p95 ${p95.toFixed(2)} ms exceeds local budget`);
  return { route: path, requests: durations.length, p95Ms: Number(p95.toFixed(2)), budgetMs: routeLimits[path] };
});
console.log(JSON.stringify({
  scenario: "disposable-signed-in-smoke/v1",
  checksPassed: results.reduce((total, route) => total + route.requests, 0),
  users: userCount,
  elapsedMs: Number((performance.now() - measuredAt).toFixed(2)),
  routes: results,
}, null, 2));
