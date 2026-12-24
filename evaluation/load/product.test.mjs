import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { measure, p95, report } from "./product.mjs";

const budget = { people: 2, rounds: 2, pauseMs: 0, secondsBetweenSignIns: 0, maxP95Ms: { sign_in: 1000, job_search: 1000, jobs_page: 1000, preference_next: 1000, preference_answer: 1000, campaign_list: 1000, campaigns_page: 1000 } };
const people = ["a", "b"].map((id) => ({ email: id + "@example.invalid", password: "p", label: "Load " + id, campaigns: 1 }));

/** A stand-in for Karera. `leak` shows every person the campaigns of the first one. */
async function karera(t, { leak = false } = {}) {
  const answered = {};
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (part) => { body += part; }).on("end", () => {
      const id = /session=(\w)/.exec(request.headers.cookie ?? "")?.[1];
      const label = "Load " + (leak ? "a" : id);
      const send = (data) => response.end(typeof data === "string" ? data : JSON.stringify(data));
      if (request.url === "/api/auth/sign-in/email") { response.setHeader("Set-Cookie", "session=" + JSON.parse(body).email[0] + "; Path=/; Secure"); return send({}); }
      if (!id) { response.statusCode = 401; return send({}); }
      if (request.url.startsWith("/api/v1/jobs")) return send({ jobs: Array(25).fill({ facts: { work_mode: "remote" } }) });
      if (request.url === "/api/trpc/preferences.next") return send({ result: { data: { question: { id: "q", options: ["x", "y"] } } } });
      if (request.url === "/api/trpc/preferences.answer") { (answered[id] ??= []).push(1); return send({ result: { data: { answers: answered[id], upToDate: true } } }); }
      if (request.url === "/api/v1/campaigns") return send([{ name: label }]);
      return send(id + "@example.invalid " + label);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

test("counts every request of every person", async (t) => {
  const result = await measure({ origin: await karera(t), people, budget });
  assert.deepEqual(result.failures, []);
  assert.equal(result.passed, true);
  assert.deepEqual(result.routes.map(({ requests }) => requests), [2, 4, 4, 4, 4, 4, 4]);
});

test("fails when a person sees someone else's campaigns", async (t) => {
  const result = await measure({ origin: await karera(t, { leak: true }), people, budget });
  assert.equal(result.passed, false);
  assert.ok(result.failures.every((failure) => failure.startsWith("campaign")));
  assert.equal(result.failures.length, 4);
});

test("fails when a route is slow or was not measured", () => {
  const fast = Object.fromEntries(Object.keys(budget.maxP95Ms).map((route) => [route, Array(route === "sign_in" ? 2 : 4).fill(10)]));
  assert.equal(report(fast, [], budget).passed, true);
  assert.equal(report({ ...fast, job_search: [10, 10, 10, 1000] }, [], budget).passed, false);
  assert.equal(report({ ...fast, job_search: [10, 10, 10] }, [], budget).passed, false);
  assert.equal(p95(Array.from({ length: 100 }, (_, index) => index + 1)), 95);
});

test("refuses another computer", async () => {
  await assert.rejects(measure({ origin: "https://karera.example.com", people, budget }), /Only this computer/);
});
