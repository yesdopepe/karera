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

function setup(transport: typeof fetch, userId: string | null = "test-account") {
  const profileLookup = vi.fn().mockResolvedValue(true);
  const handler = createAssistantPost({
    getUserId: async () => userId,
    trustedOrigins: () => [origin],
    provider: () => createPreviewAssistantProvider(() => getOpenAIIntentInterpreter(testConfig, transport)),
    hasSavedProfile: profileLookup,
  });
  return { handler, profileLookup };
}

describe("optional lead-interpretation integration", () => {
  it("keeps default and no-consent requests exactly local", async () => {
    const transport = vi.fn<typeof fetch>();
    const opts = setup(transport);
    const turns = [roleMessage];
    const expected = await deterministicAssistantProvider.reply(turns, { hasSavedProfile: async () => false });
    expect(await (await opts.handler(request({ turns }))).json()).toEqual(expected);
    const missingConfig = createPreviewAssistantProvider(() => null);
    expect(await missingConfig.reply(turns, { hasSavedProfile: async () => false }, { allowExternalInterpretation: true })).toEqual(expected);
    expect(transport).not.toHaveBeenCalled();
  });

  it("never sends previous messages or profile details and preserves interpreted lead state without a second consent", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(fakeResponse(leadIntent));
    const { handler, profileLookup } = setup(transport);
    const oldMessage = "Private previous transcript marker";
    const response = await handler(request({ turns: [oldMessage, roleMessage], allowExternalInterpretation: true }));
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

  it("keeps negation and corrections local even with consent and replayed model hints", async () => {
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
      turns: [roleMessage, "Remote"], priorLeadInterpretations: [{ turn: 0, intent: { ...leadIntent, role: "devops" } }],
    }));
    expect(await forged.json()).not.toHaveProperty("handoff");
    for (const [text, href] of [
      ["Draft outreach", "/account/outreach"],
      ["Prepare an application", "/account/application-preview"],
      ["Plan a campaign", "/account/outreach/campaign"],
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
    expect((await signedOut.handler(request({ turns, allowExternalInterpretation: true }))).status).toBe(401);
    expect((await handler(request({ turns, allowExternalInterpretation: true }, "https://other.example.test"))).status).toBe(403);
    const refusal = await handler(request({ turns: ["Find jobs around person@example.test"], allowExternalInterpretation: true }));
    expect(refusal.status).toBe(200);
    expect(transport).not.toHaveBeenCalled();
    const fallback = await handler(request({ turns, allowExternalInterpretation: true }));
    expect(await fallback.json()).toEqual(await deterministicAssistantProvider.reply(turns, {
      hasSavedProfile: async () => false,
    }));
    expect(transport).toHaveBeenCalledOnce();
  });
});
