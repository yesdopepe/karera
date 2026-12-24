import { describe, expect, it, vi } from "vitest";

import { dimensions } from "../jobs/vocabulary";
import { checkProposals, interpretText, proposeQuestions, type OpenJobs } from "./propose";
import { preferenceService, type PreferenceServiceError } from "./service";

const blank = { work_mode: null, task_family: null, seniority: null, location_market: null, company_type: null };
const question = (options: object[], change = {}) => ({ text: "Which of these would you take?", why: "This shows what matters more to you.", options: options.map((option) => ({ ...blank, ...option })), ...change });
const checked = (questions: object[], open: OpenJobs | null = null) => checkProposals({ questions } as never, open);
const modes = [{ work_mode: "remote" }, { work_mode: "on_site" }];

describe("questions from the model", () => {
  it("keeps useful ones and drops what the preference model cannot learn from", () => {
    const kept = checked([
      question(modes),
      question([...modes].reverse()),
      question([{ work_mode: "remote" }, { work_mode: "remote" }]),
      question([{ work_mode: "remote" }, { seniority: "senior" }]),
      question([{}, { work_mode: "remote" }]),
      question([{ work_mode: "remote", seniority: "mid", company_type: "startup" }, { work_mode: "hybrid", seniority: "mid", company_type: "startup" }]),
      question([{ seniority: "mid" }, { seniority: "senior" }], { text: "See https://evil.example for details" }),
      question([{ work_mode: "remote", seniority: "mid" }, { work_mode: "hybrid", seniority: "senior" }]),
    ]);
    expect(kept.map((item) => item.id)).toEqual(["ai-0", "ai-7"]);
    expect(kept[0]!.options).toEqual(modes);
  });

  it("drops questions about values that no open job has", () => {
    const open = { ...Object.fromEntries(dimensions.map((dimension) => [dimension, {}])), work_mode: { remote: 4 } } as unknown as OpenJobs;
    expect(checked([question(modes)], open)).toEqual([]);
  });

  it("never sends the person's own words to the question writer", async () => {
    const json = vi.fn(async (request: { data: unknown }) => { void request; return { questions: [] } as never; });
    await proposeQuestions({ model: "test", json }, { weights: {}, openJobs: null, answers: [{
      v: 1, kind: "text", options: null, statements: [{ dimension: "work_mode", value: "remote", stance: "prefer", strength: "mild" }],
    }] });
    expect(JSON.stringify(json.mock.calls[0]![0].data)).toContain("remote");
  });
});

describe("free text", () => {
  const read = (statements: object[], text = "I hate startups and I want remote work", not_covered: string | null = null) =>
    interpretText({ model: "test", json: async () => ({ statements, not_covered }) as never }, text, null);
  const avoid = { quote: "I hate startups", dimension: "company_type", value: "startup", stance: "avoid", strength: "strong" };

  it("keeps a preference only with the person's words and a known value", async () => {
    const result = await read([
      avoid, { ...avoid, stance: "prefer" },
      { ...avoid, quote: "I love big banks", value: "enterprise" },
      { ...avoid, quote: "remote work", dimension: "work_mode", value: "startup", stance: "prefer" },
      { ...avoid, quote: "remote work", dimension: "work_mode", value: null, stance: "prefer" },
      { ...avoid, quote: "remote work", dimension: "work_mode", value: "remote", stance: "indifferent" },
    ]);
    expect(result.statements).toEqual([avoid, { quote: "remote work", dimension: "work_mode", value: null, stance: "indifferent", strength: "strong" }]);
  });

  it("does not read a wish for pay as a trait that does not matter", async () => {
    const guess = { dimension: "work_mode", value: null, stance: "indifferent", strength: "strong" };
    for (const quote of ["I want at least 60,000 euros a year", "En az 80 bin TL maaş istiyorum", "minimum €50.000", "good pay"]) expect((await read([{ ...guess, quote }], quote)).statements).toEqual([]);
    expect((await read([{ ...guess, quote: "office or home, I do not mind" }], "office or home, I do not mind")).statements).toHaveLength(1);
  });

  it("does not show markup from the model", async () => {
    expect((await read([], "x", "<img src=x>")).notCovered).toBeNull();
    expect((await read([], "x", "Salary is not covered.")).notCovered).toBe("Salary is not covered.");
  });
});

describe("preference service client", () => {
  const env = { PREFERENCE_SERVICE_URL: "http://127.0.0.1:8000" };
  it("reports missing setup, outages and odd answers apart", async () => {
    const fails = async (options: Parameters<typeof preferenceService>[0]) => preferenceService(options)({ answers: [] }).catch((error: PreferenceServiceError) => error.code);
    expect(await fails({ env: {} })).toBe("not_configured");
    expect(await fails({ env, send: async () => { throw new Error("ECONNREFUSED"); } })).toBe("unavailable");
    expect(await fails({ env, send: async () => new Response("no", { status: 422 }) })).toBe("unavailable");
    expect(await fails({ env, send: async () => Response.json({ weights: "?" }) })).toBe("invalid_answer");
  });
});
