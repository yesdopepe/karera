import { describe, expect, it, vi } from "vitest";

import { deterministicAssistantProvider, getAssistantProvider } from "./provider";

const ask = (...turns: string[]) => deterministicAssistantProvider.reply(turns, { hasSavedProfile: async () => false });

describe("deterministic assistant conversation", () => {
  it("asks for a role, then a location, then produces a review-only lead handoff", async () => {
    expect((await ask("Find me a job")).text).toMatch(/what kind of role/i);
    expect((await ask("Find me a job", "Data engineer")).text).toMatch(/remote work/i);
    const complete = await ask("Find me a job", "Data engineer", "Remote");
    expect(complete.mode).toBe("deterministic");
    expect(complete.handoff?.href).toBe("/account/leads?search=1&keyword=Data+engineer&location=remote");
    expect(complete.text).toContain("I haven’t searched or applied");
  });

  it("does not search for explicitly excluded remote work and asks for a supported alternative", async () => {
    const result = await ask("Find data engineer jobs, not remote");
    expect(result.handoff).toBeUndefined();
    expect(result.text).toMatch(/which mode/i);
    expect(result.suggestions).toEqual(["Hybrid", "On-site", "Any location"]);
    expect((await ask("Find data engineer jobs, remote only", "No remote")).handoff).toBeUndefined();
    expect((await ask("Find data engineer jobs, not remote", "Istanbul")).handoff).toBeUndefined();
    expect((await ask("Find data engineer jobs, not remote", "Hybrid")).handoff?.href)
      .toBe("/account/leads?search=1&keyword=data+engineer&location=hybrid");
  });

  it("sets one positive work mode that does not conflict with the stated exclusion", async () => {
    expect((await ask("Find data engineer jobs, hybrid rather than remote.")).handoff?.href)
      .toBe("/account/leads?search=1&keyword=data+engineer&location=hybrid");
    expect((await ask("Find data engineer jobs, remote only")).handoff?.href)
      .toBe("/account/leads?search=1&keyword=data+engineer&location=remote");
    expect((await ask("Find data engineer jobs, remote or hybrid")).handoff).toBeUndefined();
  });

  it("accepts freeform role and location in one turn", async () => {
    expect((await ask("I'm looking for software engineering internships in Elazığ")).handoff?.href)
      .toBe("/account/leads?search=1&keyword=software+engineering&location=Elaz%C4%B1%C4%9F");
    expect((await ask("I want data engineer roles in Istanbul")).handoff?.href)
      .toBe("/account/leads?search=1&keyword=data+engineer&location=Istanbul");
  });

  it("searches without invented filters when the user allows any role and location", async () => {
    expect((await ask("Find job leads", "Any role", "Any location")).handoff?.href)
      .toBe("/account/leads?search=1");
  });

  it("asks a clear question instead of guessing during casual conversation", async () => {
    expect((await ask("Hey, good morning")).handoff).toBeUndefined();
    expect((await ask("Find job leads", "Thanks")).text).toMatch(/what kind of role/i);
  });

  it("keeps application and outreach handoffs separate, with no writes or delivery", async () => {
    const application = await ask("Help me apply for a data engineer job");
    expect(application.handoff?.href).toBe("/account/application-preview");
    expect(application.text).toMatch(/nothing is submitted/i);
    const outreach = await ask("Help me apply for a data engineer job", "Draft outreach");
    expect(outreach.handoff?.href).toBe("/account/outreach");
    expect(outreach.text).toMatch(/does not send email/i);
    const campaign = await ask("Plan a cold email campaign with follow-ups");
    expect(campaign.handoff?.href).toBe("/account/outreach");
    expect(campaign.text).toMatch(/live campaigns and follow-ups aren’t connected/i);
    expect(campaign.text).toMatch(/nothing is sent or scheduled/i);
  });

  it("reads only profile existence, only when asked", async () => {
    const hasSavedProfile = vi.fn().mockResolvedValue(true);
    const tools = { hasSavedProfile };
    await deterministicAssistantProvider.reply(["Find job leads"], tools);
    expect(hasSavedProfile).not.toHaveBeenCalled();
    const reply = await deterministicAssistantProvider.reply(["Check my profile"], tools);
    expect(hasSavedProfile).toHaveBeenCalledOnce();
    expect(reply.text).toMatch(/has a saved career profile/i);
    expect(reply.handoff?.href).toBe("/account/application-preview/profile");
  });

  it("does not silently switch to an unconfigured provider", () => {
    expect(getAssistantProvider("deterministic")).toBe(deterministicAssistantProvider);
    expect(() => getAssistantProvider("external")).toThrow(/unsupported/i);
  });
});
