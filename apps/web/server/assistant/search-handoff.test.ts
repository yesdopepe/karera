import { describe, expect, it, vi } from "vitest";

import { parseLeadSearch } from "../../app/account/leads/search-state";
import { makePublicLeadFinder } from "../leads/public-leads";
import { createCareerAgent } from "./agent";
import type { AssistantIntent, OpenAIIntentInterpreter } from "./openai-intent";
import { createPreviewAssistantProvider } from "./preview-provider";

const remoteData = { intent: "search_leads", role: "data_engineer", location: "remote" } as const;
const unsure = { intent: "unsure", role: "unspecified", location: "unspecified" } as const;
const polite = "Could you help me find a remote data engineer job?";
const tools = { hasSavedProfile: async () => false };

function posting(id: number, title: string, location: string) {
  return { id, title, location: { name: location }, absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/${id}` };
}

// Fake only inference and board transport. Exercise the same URL, argument
// decoding and local title/location filters as the two real search entry points.
function setup(intent: AssistantIntent) {
  const interpret = vi.fn<OpenAIIntentInterpreter>().mockResolvedValue({ status: "interpreted", intent });
  const provider = createPreviewAssistantProvider(() => interpret);
  const searchJobs = vi.fn(makePublicLeadFinder(async (url) => Response.json(
    String(url).includes("greenhouse") ? { jobs: [
      posting(11, "Data Engineer", "Remote"),
      posting(12, "Data Analyst", "Remote"),
      posting(13, "Data Engineer", "Istanbul"),
    ] } : [],
  )));
  const agent = createCareerAgent(provider, { searchJobs, approvedContact: vi.fn(), inspectApplication: vi.fn() });
  return { agent, searchJobs, interpret };
}

describe("career agent → job search", () => {
  it.each([
    { message: "Find remote data engineer jobs", consent: false, intent: remoteData },
    { message: polite, consent: false, intent: remoteData },
    { message: polite, consent: true, intent: remoteData },
    { message: polite, consent: true, intent: unsure },
  ])("returns only the right job: $message (consent=$consent, hint=$intent.intent)", async ({ message, consent, intent }) => {
    const { agent, searchJobs, interpret } = setup(intent);
    const reply = await agent.reply([message], tools, { allowExternalInterpretation: consent });
    expect(interpret).toHaveBeenCalledTimes(consent ? 1 : 0);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "remote" });
    expect(reply.suggestions).toContain("Prepare application for Greenhouse job 11");
    expect(reply.handoff?.href).toBe("/account/leads?search=1&keyword=data+engineer&location=remote");
    const params = new URL(reply.handoff!.href, "https://example.test").searchParams;
    const { submitted, keyword, location } = parseLeadSearch(Object.fromEntries(params));
    expect(submitted).toBe(true);
    const matches = await searchJobs({ keyword, location });
    expect(matches.jobs.map((job) => job.id)).toEqual(["greenhouse:gitlab:11"]);
  });

  it.each([
    ["Can you please help me find remote junior data engineering jobs?", "junior data engineering"],
    ["Find me a junior remote data engineer job", "junior data engineer"],
    ["Help me find remote help desk jobs", "help desk"],
  ])("retains the specific role in %s", async (message, keyword) => {
    const { agent, searchJobs } = setup(remoteData);
    await agent.reply([message], tools, { allowExternalInterpretation: true });
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword, location: "remote" });
  });

  it.each([
    ["Find data engineer jobs in Istanbul please", "data engineer", "Istanbul"],
    ["Find no-code developer jobs in Amsterdam", "no-code developer", "Amsterdam"],
    ["Find data engineer jobs, location doesn't matter", "data engineer", ""],
  ])("separates free-form locations and role words: %s", async (message, keyword, location) => {
    const { agent, searchJobs } = setup(unsure);
    await agent.reply([message], tools);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword, location });
  });

  it.each([
    "Find data engineer jobs in Istanbul or Ankara",
    "Find remote data engineer jobs in Istanbul",
    "Could you help me find a remote data engineer job in Istanbul, please?",
  ])(
    "asks about competing location filters rather than silently dropping one: %s", async (message) => {
      const { agent, searchJobs } = setup(remoteData);
      const reply = await agent.reply([message], tools, { allowExternalInterpretation: true });
      expect(reply.handoff).toBeUndefined();
      expect(searchJobs).not.toHaveBeenCalled();
    },
  );

  it("keeps asking after an unresolved place choice and accepts one place", async () => {
    const { agent, searchJobs } = setup(unsure);
    const turns = ["Find data engineer jobs in Istanbul or Ankara", "Either one"];
    const ambiguous = await agent.reply(turns, tools);
    expect(ambiguous.handoff).toBeUndefined();
    expect(searchJobs).not.toHaveBeenCalled();
    await agent.reply([...turns, "Istanbul, please"], tools);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "Istanbul" });
  });

  it.each(["Find a remote job", "Could you help me find a remote job?", "Could you help me?"])(
    "asks for clarification instead of searching for filler words: %s", async (message) => {
      const { agent, searchJobs } = setup(unsure);
      const reply = await agent.reply([message], tools, { allowExternalInterpretation: true });
      expect(reply.handoff).toBeUndefined();
      expect(searchJobs).not.toHaveBeenCalled();
    },
  );

  it("uses the original work mode once the user supplies a missing role", async () => {
    const { agent, searchJobs } = setup(unsure);
    const reply = await agent.reply(["Could you help me find a remote job?", "Data engineer"], tools);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "Data engineer", location: "remote" });
    expect(reply.suggestions).toContain("Prepare application for Greenhouse job 11");
  });

  it.each([
    ["Could you help me review my application for a remote data engineer job?", "/account/application-preview"],
    ["Could you help me draft outreach for a remote data engineer job?", "/account/outreach"],
  ])("does not turn a review request into a search: %s", async (message, href) => {
    const { agent, searchJobs, interpret } = setup(remoteData);
    const reply = await agent.reply([message], tools, { allowExternalInterpretation: true });
    expect(reply.handoff?.href).toBe(href);
    expect(searchJobs).not.toHaveBeenCalled();
    expect(interpret).not.toHaveBeenCalled();
  });

  it.each([
    { turns: ["Find data engineer jobs in Istanbul, not Ankara"], excluded: "ankara" },
    { turns: ["Find data engineer jobs not in Ankara"], excluded: "ankara" },
    { turns: ["Find data engineer jobs in Istanbul", "Not in Istanbul"], excluded: "istanbul" },
    { turns: ["Find data engineer jobs, not remote"], excluded: "remote" },
  ] as const)("keeps exclusions local and never searches for the excluded place: $turns", async ({ turns, excluded }) => {
    const { agent, searchJobs, interpret } = setup({ ...remoteData, location: excluded });
    const reply = await agent.reply(turns, tools, { allowExternalInterpretation: true });
    expect(reply.handoff).toBeUndefined();
    expect(searchJobs).not.toHaveBeenCalled();
    expect(interpret).not.toHaveBeenCalled();
  });

  it("ignores an old hint for an explicitly excluded city on replay", async () => {
    const { agent, searchJobs } = setup(unsure);
    const reply = await agent.reply(["Find data engineer jobs in Istanbul, not Ankara", "Search again"], tools, {
      priorLeadInterpretations: [{ turn: 0, intent: { ...remoteData, location: "ankara" } }],
    });
    expect(reply.handoff).toBeUndefined();
    expect(searchJobs).not.toHaveBeenCalled();
  });
});

describe("grounded role clarification", () => {
  const request = "Find remote data engineer or data analyst jobs";
  const clarification = { intent: "clarify_roles", role: "unspecified", location: "remote" } as const;
  const enabled = { allowExternalInterpretation: true };
  const replay = { ...enabled, priorLeadInterpretations: [{ turn: 0, intent: clarification }] };

  it("offers only the user's choices; one ordinal selection runs one grounded search, never the old prepare action", async () => {
    const { agent, searchJobs, interpret } = setup(clarification);
    const turns = [request + " and prepare the first supported match"];
    const question = await agent.reply(turns, tools, enabled);
    expect(question).toMatchObject({ suggestions: ["Data engineer", "Data analyst"], leadInterpretation: clarification });
    expect(question.text).toMatch(/which.*first.*remote/i);
    expect(question.handoff).toBeUndefined();
    expect(searchJobs).not.toHaveBeenCalled();
    const answer = await agent.reply([...turns, "The second one, please"], tools, replay);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data analyst", location: "remote" });
    expect(answer.suggestions).toContain("Prepare application for Greenhouse job 12");
    expect(answer.handoff?.href).toBe("/account/leads?search=1&keyword=data+analyst&location=remote");
    expect(interpret).toHaveBeenCalledExactlyOnceWith({ message: request, ...enabled });
  });

  it("keeps the offered order, seniority and original location; never treats either or a rejection as a choice", async () => {
    const { agent, searchJobs } = setup(clarification);
    const turns = ["Find remote junior data analyst or senior data engineer jobs"];
    const question = await agent.reply(turns, tools, enabled);
    expect(question.suggestions).toEqual(["Junior data analyst", "Senior data engineer"]);
    for (const ambiguous of ["Either one", "Not data analyst", "Neither", "Both"]) {
      expect((await agent.reply([...turns, ambiguous], tools, replay)).suggestions).toEqual(question.suggestions);
    }
    expect(searchJobs).not.toHaveBeenCalled();
    await agent.reply([...turns, question.suggestions[0]], tools, replay);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "junior data analyst", location: "remote" });
  });

  it("asks the next missing question after choosing a role, and does not lose it on replay", async () => {
    const noPlace = { ...clarification, location: "unspecified" } as const;
    const { agent, searchJobs } = setup(noPlace);
    const turns = ["Find data engineer or data analyst jobs"];
    const selected = [...turns, "First"];
    const previous = { ...enabled, priorLeadInterpretations: [{ turn: 0, intent: noPlace }] };
    expect((await agent.reply(turns, tools, enabled)).suggestions).toEqual(["Data engineer", "Data analyst"]);
    expect((await agent.reply(selected, tools, previous)).text).toMatch(/data engineer.*particular city/i);
    expect(searchJobs).not.toHaveBeenCalled();
    await agent.reply([...selected, "Istanbul"], tools, previous);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "Istanbul" });
  });

  it.each([remoteData, unsure, { ...clarification, location: "ankara" }, { ...clarification, role: "data_engineer" }] as const)(
    "asks locally instead of accepting a guessed winner, invalid clarification or abstention: %#", async (intent) => {
      const { agent, searchJobs } = setup(intent);
      const result = await agent.reply([request], tools, enabled);
      expect(result.leadInterpretation).toBeUndefined();
      expect(result.suggestions).toEqual(["Data engineer", "Data analyst"]);
      expect(searchJobs).not.toHaveBeenCalled();
    },
  );

  it("falls back on failure, accepts an ordinal choice, and rejects invented options on replay", async () => {
    const { agent, searchJobs, interpret } = setup(clarification);
    interpret.mockRejectedValueOnce(new Error("network diagnostic"));
    const question = await agent.reply([request], tools, enabled);
    expect(question.leadInterpretation).toBeUndefined();
    expect(question.suggestions).toEqual(["Data engineer", "Data analyst"]);
    expect(searchJobs).not.toHaveBeenCalled();
    await agent.reply([request, "The second one, please"], tools);
    expect(searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data analyst", location: "remote" });
    const forged = await agent.reply(["Find data engineer jobs", "Remote"], tools, replay);
    expect(forged.handoff?.href).toBe("/account/leads?search=1&keyword=data+engineer&location=remote");
    expect(forged.leadInterpretation).toBeUndefined();
  });

  it("keeps non-search workflows separate even when both role names are present", async () => {
    const { agent, searchJobs, interpret } = setup(clarification);
    const result = await agent.reply(["Draft outreach for data engineer or data analyst jobs"], tools, enabled);
    expect(result.handoff?.href).toBe("/account/outreach");
    expect(interpret).not.toHaveBeenCalled();
    expect(searchJobs).not.toHaveBeenCalled();
  });
});
