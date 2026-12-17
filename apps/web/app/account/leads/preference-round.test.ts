import { afterEach, expect, it, vi } from "vitest";
import { preferenceFeatures, requestRound } from "./preference-round";

const listings = [
  preferenceFeatures({ title: "Senior Backend Engineer", location: "Hybrid" }),
  preferenceFeatures({ title: "Junior Data Engineer", location: "Remote" }),
];
const base = "http://preference.invalid";
afterEach(() => { vi.unstubAllGlobals(); });

it("keeps ambiguous and missing evidence neutral", () => {
  expect(preferenceFeatures({ title: "Research Data Engineer", location: "Remote or hybrid" }))
    .toEqual({ work_mode: null, task_family: null, seniority: null, company_type: null, location_market: null });
});

it("sends only bounded features and answer history, then maps the ranked IDs back to rows", async () => {
  const answers = [{ question_id: "category:task_family", choice: "data_engineering" }];
  const fetchStep = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({
    shortlist: [{ id: "01", score: 0.6 }, { id: "00", score: 0.2 }],
    next_question: { id: "category:seniority", text: "Which level?", choices: ["entry", "skip"] },
  }));
  vi.stubGlobal("fetch", fetchStep);
  const round = await requestRound(base, { listings, answers });
  const [url, options] = fetchStep.mock.calls[0]!;
  expect(url.pathname).toBe("/v1/preferences/step");
  const body = JSON.parse(String(options.body));
  expect(body.state.answers).toEqual(answers);
  expect(new Set(body.candidate_batch.candidates).size).toBe(6);
  expect(body.jobs[1]).toEqual({ id: "01", features: {
    work_mode: "remote", task_family: "data_engineering", seniority: "entry",
    company_type: null, location_market: null,
  } });
  expect(round.order).toEqual([1, 0]);
  expect(round.question?.choices).toEqual(["entry", "skip"]);
});

it("rejects unexpected job data before sending", async () => {
  const fetchStep = vi.fn();
  vi.stubGlobal("fetch", fetchStep);
  const extra = { ...listings[0]!, title: "private" };
  await expect(requestRound(base, { listings: [extra, ...listings], answers: [] })).rejects.toThrow();
  expect(fetchStep).not.toHaveBeenCalled();
});

it.each([["00"], ["01", "01"], ["00", "02"]])("rejects an invalid ranking starting with %s", async (...ids) => {
  vi.stubGlobal("fetch", async () => Response.json({
    shortlist: ids.map(id => ({ id, score: 0 })), next_question: null,
  }));
  await expect(requestRound(base, { listings, answers: [] })).rejects.toThrow("Incomplete");
});
