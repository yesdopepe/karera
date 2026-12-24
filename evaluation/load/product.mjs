// The product scenario without k6: the same requests, checks and limits as product.js. product-run.mts starts it.
import { performance } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";

/** Nearest-rank 95th percentile. */
export const p95 = (values) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] ?? null;

export function report(samples, failures, budget) {
  const routes = Object.entries(budget.maxP95Ms).map(([route, limitMs]) => {
    const durations = samples[route] ?? [];
    const expected = route === "sign_in" ? budget.people : budget.people * budget.rounds;
    const value = p95(durations);
    return { route, requests: durations.length, expected, p95Ms: value === null ? null : Math.round(value), limitMs, ok: durations.length === expected && value < limitMs };
  });
  return { passed: failures.length === 0 && routes.every(({ ok }) => ok), failures, routes };
}

/** One person's visit. Each measured time includes reading the whole answer. */
export function visitor(origin, person, record) {
  let cookie = "";
  const call = async (route, path, body, check) => {
    const startedAt = performance.now();
    let status = 0;
    let text = "";
    try {
      const response = await fetch(origin + path, {
        method: body ? "POST" : "GET", redirect: "manual", signal: AbortSignal.timeout(record.timeoutMs),
        headers: { Origin: origin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
        body: body && JSON.stringify(body),
      });
      status = response.status;
      text = await response.text();
      cookie ||= response.headers.getSetCookie().map((part) => part.split(";", 1)[0]).join("; ");
    } catch (error) { text = String(error); }
    record.time(route, performance.now() - startedAt);
    let good = false;
    try { good = status === 200 && check(text); } catch { /* An answer in another shape is a failed check. */ }
    if (!good) record.fail(`${route}: status ${status}`);
    return good ? text : null;
  };
  return {
    signIn: () => call("sign_in", "/api/auth/sign-in/email", { email: person.email, password: person.password }, () => cookie !== ""),
    async round(answered) {
      await call("job_search", "/api/v1/jobs?text=engineer&work_mode=remote&limit=25", null, (text) => {
        const { jobs } = JSON.parse(text);
        return jobs.length === 25 && jobs.every((job) => job.facts.work_mode === "remote");
      });
      await call("jobs_page", "/account/jobs", null, (text) => text.includes(person.email));
      const next = await call("preference_next", "/api/trpc/preferences.next", { more: true }, (text) => JSON.parse(text).result.data.question.options.length >= 2);
      if (next) {
        await call("preference_answer", "/api/trpc/preferences.answer", { questionId: JSON.parse(next).result.data.question.id, answer: 0 }, (text) => {
          const { answers, upToDate } = JSON.parse(text).result.data;
          return answers.length === answered + 1 && upToDate === true;
        });
      }
      await call("campaign_list", "/api/v1/campaigns", null, (text) => {
        const campaigns = JSON.parse(text);
        return campaigns.length === person.campaigns && campaigns.every(({ name }) => name === person.label);
      });
      await call("campaigns_page", "/account/campaigns", null, (text) => text.includes(person.label));
    },
  };
}

export async function measure({ origin, people, budget }) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error("Only this computer may be measured.");
  const samples = {};
  const failures = [];
  const record = { timeoutMs: 10_000, time: (route, ms) => { (samples[route] ??= []).push(ms); }, fail: (what) => failures.push(what) };
  const visitors = people.slice(0, budget.people).map((person) => visitor(origin, person, record));
  const signedIn = [];
  // One after another, as in the k6 version, so signing in does not blur the other numbers.
  for (const visit of visitors) {
    if (await visit.signIn()) signedIn.push(visit);
    await pause(budget.secondsBetweenSignIns * 1000);
  }
  await Promise.all(signedIn.map(async (visit) => {
    for (let round = 0; round < budget.rounds; round += 1) {
      await visit.round(round);
      await pause(budget.pauseMs);
    }
  }));
  return report(samples, failures, budget);
}
