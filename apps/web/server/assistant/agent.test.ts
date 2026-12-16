import { describe, expect, it, vi } from "vitest";
import { createCareerAgent, type CareerReadTools } from "./agent";
import { deterministicAssistantProvider } from "./provider";
import { parseSavedExchanges } from "./saved-contract";
import { createAssistantPost } from "./http";
import { releaseToolQuestionLabel } from "../leads/greenhouse-questions";

const gitlab = { id: "greenhouse:gitlab:123", title: "Data Engineer", company: "GitLab",
  location: "Remote", provider: "Greenhouse" as const, url: "https://job-boards.greenhouse.io/gitlab/jobs/123" };
const source = { company: gitlab.company, provider: gitlab.provider, url: gitlab.url, status: "ok" as const };
const profile = { firstName: "Synthetic", lastName: "User", email: "do-not-expose@example.test", phone: "" };
const questions = [
  { id: "q1", label: "Email", required: true, suggest: "email" as const },
  { id: "q2", label: "Requires visa sponsorship?", required: true, suggest: null },
];
const projectQuestion = { id: "q3", label: releaseToolQuestionLabel, required: true,
  suggest: null, draftKind: "release_tool" as const, controls: [{ kind: "long text" as const }] };
const contribution = "I built a CI/CD release tool in Go to reduce private deployment delays. It cut rollout time by 12 minutes.";
const approved = { v: 1 as const, approvedAt: "2026-12-06T10:00:00Z", facts: {
  role: "Private test role", skills: "Private test skills", project: contribution,
} };

function setup() {
  const searchJobs = vi.fn<CareerReadTools["searchJobs"]>().mockResolvedValue({
    jobs: [gitlab], sources: [source], checkedAt: "2026-12-06T00:00:00Z",
  });
  const inspectApplication = vi.fn<CareerReadTools["inspectApplication"]>().mockResolvedValue({
    status: "ready", title: gitlab.title, url: gitlab.url, questions,
  });
  const approvedContact = vi.fn<CareerReadTools["approvedContact"]>().mockResolvedValue(profile);
  const hasSavedProfile = vi.fn().mockResolvedValue(false);
  const approvedCvFacts = vi.fn<NonNullable<CareerReadTools["approvedCvFacts"]>>().mockResolvedValue(approved);
  const provider = createCareerAgent(deterministicAssistantProvider, { searchJobs, inspectApplication, approvedContact, approvedCvFacts });
  return { provider, reply: (...turns: string[]) => provider.reply(turns, { hasSavedProfile }),
    searchJobs, inspectApplication, approvedContact, approvedCvFacts };
}

const leverId = "5934d4a2-14d7-4056-a336-b470b60df581";
const lever = { id: `lever:getmidas:${leverId}`, title: gitlab.title, company: "Midas",
  location: "Remote", provider: "Lever" as const, url: `https://jobs.lever.co/getmidas/${leverId}` };

describe("source-backed job match rows", () => {
  it("returns exact independent posting identities for same-title jobs without reading applications", async () => {
    const s = setup();
    s.searchJobs.mockResolvedValueOnce({ jobs: [gitlab, lever], sources: [source,
      { company: "Commencis", url: "https://jobs.lever.co/commencis", provider: "Lever", status: "unavailable" }],
      checkedAt: "2026-12-06T00:00:00Z" });
    const reply = await s.reply("Find data engineer jobs anywhere");
    expect(reply.jobSearch).toEqual({ matches: [
      { provider: "Greenhouse", board: "gitlab", postingId: "123", title: gitlab.title, company: "GitLab", location: "Remote" },
      { provider: "Lever", board: "getmidas", postingId: leverId, title: lever.title, company: "Midas", location: "Remote" },
    ], partial: true });
    expect(reply.text).toContain("Some boards were unavailable");
    expect(reply.handoff?.href).toContain("/account/leads?search=1");
    expect(s.inspectApplication).not.toHaveBeenCalled();
    expect(s.approvedContact).not.toHaveBeenCalled();
    expect(parseSavedExchanges([{ user: "Find data engineer jobs anywhere", assistant: reply }]))
      .toEqual([{ user: "Find data engineer jobs anywhere", assistant: reply }]);
  });

  it("retains the original reply without unsafe, duplicate, or mixed-validity rows", async () => {
    for (const jobs of [
      [gitlab, gitlab],
      [gitlab, { ...lever, url: lever.url.replace("getmidas", "commencis") }],
    ]) {
      const s = setup();
      s.searchJobs.mockResolvedValueOnce({ jobs, sources: [source], checkedAt: "2026-12-06T00:00:00Z" });
      const reply = await s.reply("Find data engineer jobs anywhere");
      expect(reply.jobSearch).toBeUndefined();
      expect(reply.text).toContain("Data Engineer at GitLab");
      expect(reply.suggestions).toContain("Prepare application for Greenhouse job 123");
    }
  });

  it("rejects saved row payloads with extra URLs, spoofed providers, or ambiguous identity", async () => {
    const reply = await setup().reply("Find data engineer jobs anywhere");
    const row = reply.jobSearch!.matches[0];
    for (const altered of [
      [{ ...row, url: "https://example.invalid" }],
      [{ ...row, board: "wrong-board" }],
      [{ ...row, postingId: "123?inline=0" }],
      [{ ...row, title: "untrusted\u202e title" }],
      [row, row],
    ]) {
      expect(parseSavedExchanges([{ user: "find jobs", assistant: { ...reply, jobSearch: { ...reply.jobSearch!, matches: altered } } }])).toBeNull();
    }
    expect(parseSavedExchanges([{ user: "find jobs", assistant: { ...reply, handoff: undefined } }])).toBeNull();
    expect(parseSavedExchanges([{ user: "find jobs", assistant: { ...reply, jobSearch: undefined } }])).not.toBeNull();
  });
});

describe("bounded Karera agent loop", () => {
  it.each(["Show me the workflow", "How does job search work?", "Please explain Karera’s workflow."])(
    "explains the workflow without interpreting or calling any tools: %s", async (user) => {
      const s = setup();
      const interpreter = vi.fn(deterministicAssistantProvider.reply);
      const hasSavedProfile = vi.fn();
      const agent = createCareerAgent({ reply: interpreter }, s);
      const assistant = await agent.reply(["Find data engineer jobs", "Remote", user], { hasSavedProfile }, {
        allowExternalInterpretation: true,
      });
      expect(assistant.text).toMatch(/role and location.*Pick an exact posting/s);
      expect(assistant.text).toMatch(/Application Review.*approved profile.*confirm supported questions/s);
      expect(assistant.text).toMatch(/Outreach.*draft backed by sources.*doesn’t send email or submit applications/s);
      expect(assistant.suggestions).toContain("Find job leads");
      expect(assistant.handoff).toBeUndefined();
      expect(parseSavedExchanges([{ user, assistant }])).toEqual([{ user, assistant }]);
      for (const tool of [interpreter, s.searchJobs, s.inspectApplication, s.approvedContact, s.approvedCvFacts, hasSavedProfile]) {
        expect(tool).not.toHaveBeenCalled();
      }
    },
  );

  it("offers explicit workflow help on a generic question without taking over searches or applications", async () => {
    const s = setup();
    expect((await s.reply("Could you help me?")).suggestions).toContain("Show me the workflow");
    expect((await s.reply("Help me find data engineer jobs in Istanbul")).text).toMatch(/searched the public boards/i);
    await s.reply("Prepare application for Greenhouse job 123");
    expect(s.searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "Istanbul" });
    expect(s.inspectApplication).toHaveBeenCalledExactlyOnceWith("123");
  });

  it("does not revive a chained action after a workflow help detour", async () => {
    const s = setup();
    const turns = ["Find data engineer jobs and prepare the first supported application", "Show me the workflow"];
    expect((await s.reply(...turns)).text).toMatch(/Application Review/);
    expect(s.searchJobs).not.toHaveBeenCalled();
    expect((await s.reply(...turns, "Remote")).text).toMatch(/Data Engineer at GitLab/);
    expect(s.searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "remote" });
    expect(s.inspectApplication).not.toHaveBeenCalled();
  });

  it("reopens saved chats without linking to the retired campaign simulation", async () => {
    const user = "Plan a campaign";
    const assistant = await setup().reply(user);
    const legacy = { ...assistant, text: "A historical response.", handoff: {
      label: "Review a campaign dry run", href: "/account/outreach/campaign",
    } };
    expect(parseSavedExchanges([{ user, assistant: legacy }])).toEqual([{ user, assistant: {
      ...legacy, handoff: { label: "Open outreach drafts", href: "/account/outreach" },
    } }]);
    const bad = { ...legacy, handoff: { ...legacy.handoff, href: "/account/outreach/campaign?user=peer" } };
    expect(parseSavedExchanges([{ user, assistant: bad }])).toBeNull();
  });
  it("clarifies once, then searches actual boards using both turns", async () => {
    const s = setup();
    expect((await s.reply("Find data engineer jobs")).text).toMatch(/particular city/i);
    expect(s.searchJobs).not.toHaveBeenCalled();
    const reply = await s.reply("Find data engineer jobs", "Remote");
    expect(s.searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: "data engineer", location: "remote" });
    expect(reply.text).toMatch(/Data Engineer at GitLab \(Remote\)/);
    expect(reply.suggestions).toContain("Prepare application for Greenhouse job 123");
    expect(s.inspectApplication).not.toHaveBeenCalled();
    expect(s.approvedContact).not.toHaveBeenCalled();
  });

  it("inspects one selected job, produces review counts without echoing profile, and saves a safe handoff", async () => {
    const s = setup();
    const user = "Prepare application for Greenhouse job 123";
    const assistant = await s.reply("Find data engineer jobs", "Remote", user);
    expect(s.searchJobs).not.toHaveBeenCalled();
    expect(s.inspectApplication).toHaveBeenCalledExactlyOnceWith("123");
    expect(s.approvedContact).toHaveBeenCalledTimes(1);
    expect(s.approvedCvFacts).not.toHaveBeenCalled();
    expect(assistant.text).toContain("1 of 2 answers ready");
    expect(assistant.text).toContain("1 confirmed required question");
    expect(assistant.text).toContain("Nothing was submitted");
    expect(JSON.stringify(assistant)).not.toContain(profile.email);
    expect(parseSavedExchanges([{ user, assistant }])).toEqual([{ user, assistant }]);
    expect(parseSavedExchanges([{ user, assistant: { ...assistant, handoff: {
      ...assistant.handoff, href: "/account/application-preview/greenhouse/123?user=peer",
    } } }])).toBeNull();
  });

  it.each(["Prepare application for Greenhouse job 123",
    "Find remote data engineer jobs and prepare the first supported application."])(
    "reports draft availability without counting it as ready or saving evidence: %s", async (user) => {
      const s = setup();
      s.inspectApplication.mockResolvedValueOnce({
        status: "ready", title: gitlab.title, url: gitlab.url, questions: [...questions, projectQuestion],
      });
      const assistant = await s.reply(user);
      expect(s.approvedCvFacts).toHaveBeenCalledTimes(1);
      expect(assistant.text).toContain("I prepared 1 project draft from approved work facts for your review.");
      expect(assistant.text).toContain("1 of 3 answers ready; 2 confirmed required questions still need review.");
      expect(assistant.handoff?.href).toBe("/account/application-preview/greenhouse/123");
      const saved = parseSavedExchanges([{ user, assistant }]);
      expect(saved).toEqual([{ user, assistant }]);
      expect(JSON.stringify(saved)).not.toMatch(/private|CI\/CD|12 minutes|approvedAt|evidence/i);
    },
  );

  it("keeps the contact review usable with no approval, mismatched facts, or a failed optional read", async () => {
    const s = setup();
    s.inspectApplication.mockResolvedValue({
      status: "ready", title: gitlab.title, url: gitlab.url, questions: [...questions, projectQuestion],
    });
    s.approvedCvFacts.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...approved, facts: { ...approved.facts, project: "I designed a dashboard." } })
      .mockRejectedValueOnce(new Error(contribution));
    for (let attempt = 0; attempt < 3; attempt++) {
      const reply = await s.reply("Prepare application for Greenhouse job 123");
      expect(reply.text).toContain("1 of 3 answers ready; 2 confirmed required questions still need review.");
      expect(JSON.stringify(reply)).not.toMatch(/project draft|private|CI\/CD/i);
    }
  });

  it("separates unverified requirements from confirmed required answers", async () => {
    const s = setup();
    s.inspectApplication.mockResolvedValueOnce({
      status: "ready", title: gitlab.title, url: gitlab.url,
      questions: [questions[0], { id: "q2", label: "Employment status", required: false, suggest: null,
        requirementUnverified: true }],
    });
    const assistant = await s.reply("Prepare application for Greenhouse job 123");
    expect(assistant.text).toContain("1 of 2 answers ready");
    expect(assistant.text).toContain("0 confirmed required questions still need review");
    expect(assistant.text).toContain("1 requirement needs verification on the employer’s form");
    expect(assistant.text).toContain("Nothing was submitted");
  });

  it("does not search after a cancellation or ask the provider to interpret an invalid target", async () => {
    const s = setup();
    await s.reply("Find data engineer jobs", "Remote", "Stop the search");
    await s.reply("Find data engineer jobs", "Remote", "Don't search yet");
    await s.reply("Prepare application for Greenhouse job https://other.invalid/123");
    expect(s.searchJobs).not.toHaveBeenCalled();
    expect(s.inspectApplication).not.toHaveBeenCalled();
    expect(s.approvedContact).not.toHaveBeenCalled();
  });

  it("does not repeat unchanged searches or turn an outbound request into a search", async () => {
    const s = setup();
    const previous = ["Find data engineer jobs", "Remote"];
    await s.reply(...previous, "Thanks");
    await s.reply(...previous, "What do you think?");
    const action = await s.reply(...previous, "Submit the application");
    expect(action.text).toMatch(/aren’t enabled/);
    expect(s.searchJobs).not.toHaveBeenCalled();
    expect(s.inspectApplication).not.toHaveBeenCalled();
    await s.reply(...previous, "Search again");
    expect(s.searchJobs).toHaveBeenCalledTimes(1);
  });

  it.each([
    { turns: ["Find job leads", "Cool", "Remote"], prompt: /what kind of role/i, followUp: "Data engineer" },
    { turns: ["Find data engineer jobs", "Pause", "Search again"], prompt: /particular city/i, followUp: "Remote" },
  ])("does not reinterpret chat control turns as job filters: $turns", async ({ turns, prompt, followUp }) => {
    const s = setup();
    const origin = "https://karera.example.test";
    const post = createAssistantPost({
      provider: () => s.provider, getUserId: async () => "owner",
      trustedOrigins: () => [origin], hasSavedProfile: async () => false,
    });
    const turn = async (...turns: string[]) => {
      const result = await post(new Request(origin + "/api/assistant", {
        method: "POST", headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ turns }),
      }));
      expect(result.status).toBe(200);
      return result.json();
    };

    expect((await turn(...turns)).text).toMatch(prompt);
    expect(s.searchJobs).not.toHaveBeenCalled();

    expect((await turn(...turns, followUp)).text).toMatch(/Data Engineer at GitLab/);
    expect(s.searchJobs).toHaveBeenCalledExactlyOnceWith({ keyword: expect.stringMatching(/^data engineer$/i), location: "remote" });
    expect(s.inspectApplication).not.toHaveBeenCalled();
  });

  it("uses different outcomes for no match, partial data and total outage", async () => {
    const s = setup();
    s.searchJobs.mockResolvedValueOnce({ jobs: [], sources: [source, { ...source, status: "unavailable" }], checkedAt: "" });
    expect((await s.reply("Find data engineer jobs", "Remote")).text).toMatch(/no matches.+Some boards were unavailable/);
    s.searchJobs.mockResolvedValueOnce({ jobs: [], sources: [{ ...source, status: "unavailable" }], checkedAt: "" });
    expect((await s.reply("Find data engineer jobs", "Remote")).text).toMatch(/couldn’t check for matches/);
    s.searchJobs.mockRejectedValueOnce(new Error("private adapter detail"));
    expect((await s.reply("Find data engineer jobs", "Remote")).text).not.toMatch(/private adapter detail/);
  });

  it("runs a bounded search-to-preview plan when explicitly asked", async () => {
    const s = setup();
    const reply = await s.reply("Find data engineer jobs near Remote and prepare the first supported application.");
    expect(s.searchJobs).toHaveBeenCalledTimes(1);
    expect(s.inspectApplication).toHaveBeenCalledExactlyOnceWith("123");
    expect(s.approvedContact).toHaveBeenCalledTimes(1);
    expect(reply.text).toMatch(/first supported match.+Nothing was submitted/);
    expect(reply.handoff?.href).toBe("/account/application-preview/greenhouse/123");
  });

  it("never revives an old chained action when the next turn supplies a filter", async () => {
    const s = setup();
    await s.reply("Find data engineer jobs and prepare the first supported application.");
    const reply = await s.reply("Find data engineer jobs and prepare the first supported application.", "Remote");
    expect(s.searchJobs).toHaveBeenCalledTimes(1);
    expect(s.inspectApplication).not.toHaveBeenCalled();
    expect(reply.suggestions).toContain("Prepare application for Greenhouse job 123");
  });

  it("does not load any profile if the posting has no available questions", async () => {
    const s = setup();
    s.inspectApplication.mockResolvedValueOnce({ status: "no_questions" });
    const result = await s.reply("Prepare application for Greenhouse job 123");
    expect(result.handoff).toBeUndefined();
    expect(s.approvedContact).not.toHaveBeenCalled();
  });

  it("binds tools to the authenticated owner and rejects cross-origin actions before creating the loop", async () => {
    const s = setup();
    const factory = vi.fn().mockReturnValue(s.provider);
    const origin = "https://karera.example.test";
    const post = createAssistantPost({
      provider: factory, getUserId: async () => "owner", trustedOrigins: () => [origin], hasSavedProfile: async () => false,
    });
    const request = (where: string) => new Request(origin + "/api/assistant", {
      method: "POST", headers: { origin: where, "content-type": "application/json" },
      body: JSON.stringify({ turns: ["Prepare application for Greenhouse job 123"] }),
    });
    expect((await post(request("https://external.example.test"))).status).toBe(403);
    expect(factory).not.toHaveBeenCalled();
    const result = await post(request(origin));
    expect(result.status).toBe(200);
    expect(factory).toHaveBeenCalledExactlyOnceWith("owner");
    expect(await result.json()).toMatchObject({ handoff: { href: "/account/application-preview/greenhouse/123" } });
  });
});
