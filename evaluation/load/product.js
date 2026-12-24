// k6 version of product.mjs: the same requests, checks and limits. Start it with product-run.mts --k6.
/* global open, __VU */
import { check, sleep } from "k6";
import http from "k6/http";

if (__ENV.KARERA_DISPOSABLE_LOAD !== "1") throw new Error("Run it through evaluation/load/product-run.mts.");
const budget = JSON.parse(open("./product-budget.json"));
const { origin, people } = JSON.parse(open(__ENV.KARERA_LOAD_PEOPLE));
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error("Only this computer may be measured.");

const thresholds = { checks: ["rate==1"], http_req_failed: ["rate==0"], iterations: [`count==${budget.people}`] };
for (const [route, limit] of Object.entries(budget.maxP95Ms)) {
  thresholds[`http_req_duration{route:${route}}`] = [`p(95)<${limit}`];
  thresholds[`http_reqs{route:${route}}`] = [`count==${route === "sign_in" ? budget.people : budget.people * budget.rounds}`];
}
export const options = {
  scenarios: { people: { executor: "per-vu-iterations", vus: budget.people, iterations: 1, maxDuration: "5m", gracefulStop: "0s" } },
  maxRedirects: 0,
  thresholds,
};

// A production session cookie is only for https, so k6's own jar would hold it back on this local http address.
let cookie = "";
const params = (route) => ({ tags: { route }, timeout: "10s", redirects: 0, headers: { Origin: origin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) } });
const get = (path, route) => http.get(origin + path, params(route));
const post = (path, body, route) => http.post(origin + path, JSON.stringify(body), params(route));

export default function () {
  const person = people[__VU - 1];
  sleep((__VU - 1) * budget.secondsBetweenSignIns);
  const signIn = post("/api/auth/sign-in/email", { email: person.email, password: person.password }, "sign_in");
  if (!check(signIn, { "signed in": (r) => r.status === 200 && Object.keys(r.cookies).length > 0 })) return;
  cookie = Object.entries(signIn.cookies).map(([name, [{ value }]]) => `${name}=${value}`).join("; ");
  // Everyone starts together, so signing in does not blur the other numbers.
  sleep((budget.people - __VU + 1) * budget.secondsBetweenSignIns);

  for (let round = 0; round < budget.rounds; round += 1) {
    check(get("/api/v1/jobs?text=engineer&work_mode=remote&limit=25", "job_search"), {
      "jobs match the search": (r) => r.status === 200 && r.json("jobs").length === 25 && r.json("jobs").every((job) => job.facts.work_mode === "remote"),
    });
    check(get("/account/jobs", "jobs_page"), { "jobs page is the person's": (r) => r.status === 200 && r.body.includes(person.email) });
    const next = post("/api/trpc/preferences.next", { more: true }, "preference_next");
    const question = next.status === 200 ? next.json("result.data.question") : null;
    check(next, { "a question is offered": () => question !== null && question.options.length >= 2 });
    if (question) {
      check(post("/api/trpc/preferences.answer", { questionId: question.id, answer: 0 }, "preference_answer"), {
        "the answer is learned": (r) => r.status === 200 && r.json("result.data.answers").length === round + 1 && r.json("result.data.upToDate") === true,
      });
    }
    check(get("/api/v1/campaigns", "campaign_list"), { "only own campaigns": (r) => r.status === 200 && r.json().length === person.campaigns && r.json().every(({ name }) => name === person.label) });
    check(get("/account/campaigns", "campaigns_page"), { "campaigns page lists them": (r) => r.status === 200 && r.body.includes(person.label) });
    sleep(budget.pauseMs / 1000);
  }
}
