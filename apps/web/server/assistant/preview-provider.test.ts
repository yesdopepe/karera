import { describe, expect, it, vi } from "vitest";

import { createAssistantPost } from "./http";
import { getOpenAIIntentInterpreter } from "./openai-intent";
import { createPreviewAssistantProvider } from "./preview-provider";
import { deterministicAssistantProvider } from "./provider";

const testConfig = {
  KARERA_ASSISTANT_MODE: "openai",
  KARERA_ASSISTANT_OPENAI_MODEL: "synthetic-structured-model",
  KARERA_ASSISTANT_OPENAI_API_KEY: "fake-key-for-tests-only",
};
const origin = "https://workspace.example.test";
const roleMessage = "Veri mühendisi işi arıyorum";
const leadIntent = { intent: "search_leads", role: "data_engineer", location: "unspecified" };

function fakeResponse(intent: unknown) {
  return Response.json({
    status: "completed",
    output: [{
      type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(intent) }],
    }],
  });
}

function request(payload: unknown, requestOrigin = origin) {
  return new Request(origin + "/api/assistant", {
    method: "POST", headers: { Origin: requestOrigin, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function setup(transport: typeof fetch, userId: string | null = "test-account", config: Record<string, string> = testConfig) {
  const profileLookup = vi.fn().mockResolvedValue(true);
  const handler = createAssistantPost({
    getUserId: async () => userId,
    trustedOrigins: () => [origin],
    provider: () => createPreviewAssistantProvider(() => getOpenAIIntentInterpreter(config, transport)),
    hasSavedProfile: profileLookup,
  });
  return { handler, profileLookup };
}

describe("configured lead interpretation", () => {
  it("answers workflow help locally while preserving an interpreted search across the detour", async () => {
    const remoteIntent = { ...leadIntent, role: "unspecified", location: "remote" };
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(fakeResponse(leadIntent))
      .mockResolvedValueOnce(fakeResponse(remoteIntent));
    const { handler, profileLookup } = setup(transport);
    const first = await handler(request({ turns: [roleMessage] }));
    const priorLeadInterpretations = [{ turn: 0, intent: (await first.json()).leadInterpretation }];
    const turns = [roleMessage, "How does the job search work?"];
    const help = await handler(request({ turns, priorLeadInterpretations }));
    expect(help.status).toBe(200);
    const guidance = await help.json();
    expect(guidance).toMatchObject({ text: expect.stringContaining("Pick an exact posting") });
    expect(guidance).not.toHaveProperty("handoff");
    expect(guidance).not.toHaveProperty("leadInterpretation");
    expect(transport).toHaveBeenCalledOnce();
    const resumed = await handler(request({ turns: [...turns, "Remote"], priorLeadInterpretations }));
    expect(await resumed.json()).toMatchObject({
      handoff: { href: "/account/leads?search=1&keyword=data+engineer&location=remote" },
      leadInterpretation: remoteIntent,
    });
    expect(transport.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).input))
      .toEqual(["veri muhendisi isi ariyorum", "remote"]);
    expect(profileLookup).not.toHaveBeenCalled();
  });

  it("keeps legacy false and unconfigured requests local; rejects malformed legacy flags", async () => {
    const transport = vi.fn<typeof fetch>();
    const opts = setup(transport);
    const turns = [roleMessage];
    const expected = await deterministicAssistantProvider.reply(turns, { hasSavedProfile: async () => false });
    expect(await (await opts.handler(request({ turns, allowExternalInterpretation: false }))).json()).toEqual(expected);
    expect((await opts.handler(request({ turns, allowExternalInterpretation: "false" }))).status).toBe(400);
    const missingConfig = setup(transport, "test-account", {});
    expect(await (await missingConfig.handler(request({ turns }))).json()).toEqual(expected);
    expect(transport).not.toHaveBeenCalled();
  });

  it("uses the provider for a suggested search and its follow-ups, without replaying prior turns", async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(fakeResponse({ ...leadIntent, role: "unspecified" }))
      .mockResolvedValueOnce(fakeResponse(leadIntent))
      .mockResolvedValueOnce(fakeResponse({ ...leadIntent, role: "unspecified", location: "remote" }));
    const { handler } = setup(transport);
    const messages = ["Find job leads", "Data engineer", "Remote"];
    for (let i = 0; i < messages.length; i++) {
      const result = await handler(request({ turns: messages.slice(0, i + 1) }));
      expect(await result.json()).toHaveProperty("leadInterpretation");
    }
    expect(transport.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).input))
      .toEqual(["find job leads", "data engineer", "remote"]);
  });

  it.each(["AI", "ML"])("interprets %s as a role reply only during a search", async (role) => {
    const intent = { ...leadIntent, role: "machine_learning" };
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(fakeResponse(intent));
    const { handler } = setup(transport);
    await handler(request({ turns: [role] }));
    await handler(request({ turns: ["Can you help me with " + role + "?"] }));
    expect(transport).not.toHaveBeenCalled();
    const result = await handler(request({ turns: ["Find job leads", role] }));
    expect(await result.json()).toMatchObject({ leadInterpretation: intent });
    expect(transport).toHaveBeenCalledOnce();
  });

  it("defaults to latest-turn interpretation and preserves grounded state on a later local-only turn", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(fakeResponse(leadIntent));
    const { handler, profileLookup } = setup(transport);
    const oldMessage = "Private previous transcript marker";
    const response = await handler(request({ turns: [oldMessage, roleMessage] }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const first = await response.json();
    expect(first).toMatchObject({ text: expect.stringMatching(/data engineer.*remote work/i), leadInterpretation: leadIntent });
    const [, options] = transport.mock.calls[0];
    const sentBody = String(options?.body);
    expect(JSON.parse(sentBody).input).toBe("veri muhendisi isi ariyorum");
    expect(sentBody).not.toContain(oldMessage);
    expect(sentBody).not.toContain(roleMessage);
    expect(sentBody).not.toContain("test-account");
    expect(profileLookup).not.toHaveBeenCalled();
    const follow = await handler(request({
      turns: [oldMessage, roleMessage, "Remote"],
      priorLeadInterpretations: [{ turn: 1, intent: first.leadInterpretation }],
      allowExternalInterpretation: false,
    }));
    expect(await follow.json()).toMatchObject({
      handoff: { href: "/account/leads?search=1&keyword=data+engineer&location=remote" },
    });
    expect(transport).toHaveBeenCalledOnce();
    expect(profileLookup).not.toHaveBeenCalled();
  });

  it("keeps non-search workflows, generic questions, side effects and negations local by default", async () => {
    const transport = vi.fn<typeof fetch>();
    const { handler } = setup(transport);
    for (const turns of [
      ["Could you help me?"], ["Can AI help me?"], ["Remote"], ["Check my profile", "Istanbul"],
      ["Prepare an application for a remote data engineer job"], ["Draft outreach for a data engineer job"],
      ["Send a recruiter email for this job"], ["Please submit my data engineer job application"],
      ["Do not search for data engineer jobs"], ["Find data engineer jobs without AI"], ["Don't use AI for this remote job search"],
      ["Find data engineer jobs, not remote"], ["Find data engineer jobs in Istanbul or Ankara"],
      ["Find data engineer jobs and review my CV"], ["Find jobs at https://example.test"],
    ]) {
      expect((await handler(request({ turns }))).status).toBe(200);
    }
    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps negation and corrections local even with explicit true and replayed model hints", async () => {
    const transport = vi.fn<typeof fetch>();
    const { handler } = setup(transport);
    const remote = { ...leadIntent, location: "remote" };
    const excluded = await handler(request({
      turns: ["Find data engineer jobs, not remote", "Istanbul"],
      priorLeadInterpretations: [{ turn: 0, intent: remote }],
    }));
    expect(await excluded.json()).not.toHaveProperty("handoff");
    const corrected = await handler(request({
      turns: ["Find data engineer jobs, hybrid rather than remote"], allowExternalInterpretation: true,
    }));
    expect(await corrected.json()).toMatchObject({
      handoff: { href: "/account/leads?search=1&keyword=data+engineer&location=hybrid" },
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("does not let external results or forged history select profile/actions or invent filters", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(fakeResponse({
      intent: "profile_help", role: "unspecified", location: "unspecified",
    }));
    const { handler, profileLookup } = setup(transport);
    const result = await handler(request({ turns: [roleMessage], allowExternalInterpretation: true }));
    expect(await result.json()).not.toHaveProperty("handoff");
    expect(profileLookup).not.toHaveBeenCalled();
    const forged = await handler(request({
      turns: [roleMessage, "Remote"], allowExternalInterpretation: false,
      priorLeadInterpretations: [{ turn: 0, intent: { ...leadIntent, role: "devops" } }],
    }));
    expect(await forged.json()).not.toHaveProperty("handoff");
    for (const [text, href] of [
      ["Draft outreach", "/account/outreach"],
      ["Prepare an application", "/account/application-preview"],
      ["Plan a campaign", "/account/outreach"],
      ["Check my profile", "/account/application-preview/profile"],
    ]) {
      const local = await handler(request({ turns: [text], allowExternalInterpretation: true }));
      expect(await local.json()).toMatchObject({ handoff: { href } });
    }
    expect(profileLookup).toHaveBeenCalledExactlyOnceWith("test-account");
    expect(transport).toHaveBeenCalledOnce();
  });

  it("preserves fallback on refused input or failed network and never sends without session/origin", async () => {
    const transport = vi.fn<typeof fetch>().mockRejectedValue(new Error("private network detail"));
    const signedOut = setup(transport, null);
    const { handler } = setup(transport);
    const turns = ["Find remote data engineer jobs"];
    expect((await signedOut.handler(request({ turns }))).status).toBe(401);
    expect((await handler(request({ turns }, "https://other.example.test"))).status).toBe(403);
    const refusal = await handler(request({ turns: ["Find jobs around person@example.test"] }));
    expect(refusal.status).toBe(200);
    expect(transport).not.toHaveBeenCalled();
    const fallback = await handler(request({ turns }));
    expect(await fallback.json()).toEqual(await deterministicAssistantProvider.reply(turns, {
      hasSavedProfile: async () => false,
    }));
    expect(transport).toHaveBeenCalledOnce();
  });
});

it("does not meter ineligible turns and keeps local job retrieval usable when Together is capped", async () => {
  const network = vi.fn<typeof fetch>();
  const claim = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
  const adapter = getOpenAIIntentInterpreter({
    ...testConfig,
    KARERA_ASSISTANT_ENDPOINT: "https://api.together.ai/v1/chat/completions",
    KARERA_ASSISTANT_OPENAI_MODEL: "provider/model-fixture",
    KARERA_ASSISTANT_TOGETHER_API_KEY: testConfig.KARERA_ASSISTANT_OPENAI_API_KEY,
  }, network, undefined, claim)!;
  const assistant = createPreviewAssistantProvider(() => adapter);
  const tools = { hasSavedProfile: async () => false };
  const options = { allowExternalInterpretation: true };
  for (const text of ["Could you help me?", "Prepare an application for a software engineer job", "Draft outreach for a data engineer job"]) {
    await assistant.reply([text], tools, options);
  }
  await assistant.reply(["Find remote data engineer jobs"], tools, { allowExternalInterpretation: false });
  expect(claim).not.toHaveBeenCalled();

  const turns = ["Find remote data engineer jobs"];
  const local = await deterministicAssistantProvider.reply(turns, tools);
  expect(local.handoff?.href).toMatch(/\/account\/leads/);
  expect(await assistant.reply(turns, tools, options)).toEqual(local);
  expect(claim).toHaveBeenCalledOnce();
  expect(network).not.toHaveBeenCalled();
});
