import { describe, expect, it, vi } from "vitest";
import type { AssistantReply } from "../../../server/assistant/contract";
import { createCareerAgent, type CareerReadTools } from "../../../server/assistant/agent";
import { deterministicAssistantProvider } from "../../../server/assistant/provider";
import { exampleSearch, searchActions } from "./search-actions";

describe("assistant search actions", () => {
  it("uses the current filters, not job IDs in employer prose or malformed suggestions", () => {
    const message = "Prepare application for Greenhouse job 8123";
    const choices = searchActions({
      mode: "deterministic", text: "Results: [job 12]",
      handoff: { href: "/account/leads?search=1&keyword=data+engineer&location=remote", label: "Review" },
      suggestions: ["Prepare application for Greenhouse job 012", message, message, "Draft outreach", "Search again"],
    });
    expect(choices?.previews).toEqual([{ id: "8123", message }]);
    expect(choices?.other).toEqual(["Draft outreach"]);
    expect(choices?.role).toBe("data engineer");
    expect(choices?.refinements).not.toContain("Data engineer");
    expect(choices?.refinements).not.toContain("Remote");
    expect(choices?.refinements).toEqual(expect.arrayContaining(["Any role", "Any location", "Search again"]));
  });

  it("keeps structured matches in the turn and suppresses only redundant legacy preview commands", () => {
    const reply: AssistantReply = {
      mode: "deterministic", text: "A matching opening",
      handoff: { href: "/account/leads?search=1&keyword=data+engineer&location=remote", label: "Review" },
      suggestions: ["Prepare application for Greenhouse job 8123", "Draft outreach"],
      jobSearch: { matches: [{
        provider: "Greenhouse", board: "gitlab", postingId: "8123", title: "Data Engineer", company: "GitLab", location: "Remote",
      }], partial: false },
    };
    expect(searchActions(reply)).toMatchObject({ hasMatches: true, previews: [], other: ["Draft outreach"] });
    expect(searchActions({ ...reply, jobSearch: undefined })).toMatchObject({ hasMatches: false,
      previews: [{ id: "8123", message: "Prepare application for Greenhouse job 8123" }] });
  });

  it("does not present search controls during clarification or on the generic application handoff", () => {
    const reply: AssistantReply = { mode: "deterministic", text: "Choose", suggestions: ["Backend", "Data engineer"] };
    expect(searchActions(reply)).toBeNull();
    expect(searchActions({ ...reply, suggestions: [], handoff: { href: "/account/application-preview", label: "Review" } })).toBeNull();
  });

  it("offers a retry instead of a generic application when no job can be prepared", () => {
    const choices = searchActions({
      mode: "deterministic", text: "No matches",
      handoff: { href: "/account/leads?search=1", label: "Review" },
      suggestions: ["Prepare an application", "Draft outreach"],
    });
    expect(choices?.previews).toEqual([]);
    expect(choices?.other).toEqual(["Draft outreach"]);
    expect(choices?.refinements).toContain("Search again");
  });

  it("keeps the legacy controls usable from the starter through a narrower search to the chosen preview only", async () => {
    const job = { title: "Backend Engineer", company: "GitLab", provider: "Greenhouse" as const, location: "Remote" };
    const jobs = ["101", "202"].map((id) => ({
      ...job, id: "greenhouse:gitlab:" + id, url: "https://job-boards.greenhouse.io/gitlab/jobs/" + id,
    }));
    const searchJobs = vi.fn<CareerReadTools["searchJobs"]>().mockResolvedValue({
      jobs, sources: [{ ...jobs[0], status: "ok" }], checkedAt: "2026-12-01T10:00:00Z",
    });
    const inspectApplication = vi.fn<CareerReadTools["inspectApplication"]>().mockResolvedValue({
      status: "ready", title: job.title, url: jobs[1].url, questions: [{ id: "q", label: "Email", required: true, suggest: "email" }],
    });
    const agent = createCareerAgent(deterministicAssistantProvider, { searchJobs, inspectApplication, approvedContact: async () => null });
    const turns: string[] = [];
    function ask(message: string) {
      turns.push(message);
      return agent.reply(turns, { hasSavedProfile: async () => false });
    }
    const start = searchActions(await ask(exampleSearch));
    expect(searchJobs).toHaveBeenLastCalledWith({ keyword: "backend", location: "" });
    const narrowed = searchActions({ ...await ask(start!.refinements.find((msg) => msg === "Remote")!), jobSearch: undefined });
    expect(searchJobs).toHaveBeenLastCalledWith({ keyword: "backend", location: "remote" });
    expect(inspectApplication).not.toHaveBeenCalled();
    const result = await ask(narrowed!.previews[1].message);
    expect(inspectApplication).toHaveBeenCalledExactlyOnceWith("202");
    expect(result.handoff?.href).toBe("/account/application-preview/greenhouse/202");
    expect(result.text).toContain("Nothing was submitted");
  });
});
