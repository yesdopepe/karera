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
