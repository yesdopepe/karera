import { describe, expect, it, vi } from "vitest";

import { getOpenAIIntentInterpreter, projectPublicIntentText } from "./openai-intent";

const fakeConfig = {
  KARERA_ASSISTANT_MODE: "openai",
  KARERA_ASSISTANT_OPENAI_MODEL: "test-model",
  KARERA_ASSISTANT_OPENAI_API_KEY: "test-only-placeholder-key",
};
const consented = { message: "Could you help me find remote data engineer jobs, NotebookCanary?", allowExternalInterpretation: true };
const goodIntent = { intent: "search_leads", role: "data_engineer", location: "remote" };

function providerOutput(value: unknown) {
  return {
    status: "completed",
    output: [
      {
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: JSON.stringify(value) }],
      },
    ],
  };
}

describe("optional OpenAI intent adapter", () => {
  it("is off by default, ignores generic credentials and rejects invalid scoped settings", () => {
    const network = vi.fn<typeof fetch>();
    expect(getOpenAIIntentInterpreter({}, network)).toBeNull();
    expect(getOpenAIIntentInterpreter({ ...fakeConfig, KARERA_ASSISTANT_MODE: "deterministic" }, network)).toBeNull();
    expect(getOpenAIIntentInterpreter({
      KARERA_ASSISTANT_MODE: "openai", KARERA_ASSISTANT_OPENAI_MODEL: "test-model", OPENAI_API_KEY: "generic-key-placeholder",
    }, network)).toBeNull();
    expect(getOpenAIIntentInterpreter({ ...fakeConfig, KARERA_ASSISTANT_OPENAI_MODEL: "https://elsewhere.invalid" }, network)).toBeNull();
    expect(getOpenAIIntentInterpreter({ ...fakeConfig, KARERA_ASSISTANT_OPENAI_API_KEY: "test\nnew-header:x" }, network)).toBeNull();
    expect(network).not.toHaveBeenCalled();
  });

  it("does not call OpenAI without specific consent or with private/unsupported text", async () => {
    const network = vi.fn<typeof fetch>();
    const adapter = getOpenAIIntentInterpreter(fakeConfig, network)!;
    expect(await adapter({ ...consented, allowExternalInterpretation: false }))
      .toEqual({ status: "skipped", reason: "consent-required" });
    for (const message of [
      "Find remote jobs, person@example.test",
      "Help with my CV",
      "Find software jobs https://example.test",
      "Find software jobs and my number is 555-010-2222",
      "Try my password and search jobs",
      "Find remote jobs\n pasted document",
      "x".repeat(241),
      "xyzzy omega pii",
    ]) {
      expect(projectPublicIntentText(message)).toBeNull();
      expect(await adapter({ message, allowExternalInterpretation: true }))
        .toEqual({ status: "skipped", reason: "unsupported-input" });
    }
    expect(network).not.toHaveBeenCalled();
  });

  it("uses only the fixed endpoint, scoped key header and vocabulary-projected latest message", async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json(providerOutput(goodIntent)));
    const adapter = getOpenAIIntentInterpreter({
      ...fakeConfig, KARERA_ASSISTANT_OPENAI_BASE_URL: "https://ignored.example.test/redirect",
    }, network)!;
    const result = await adapter(consented);
    expect(result).toEqual({ status: "interpreted", intent: goodIntent });
    expect(JSON.stringify(result)).not.toContain(fakeConfig.KARERA_ASSISTANT_OPENAI_API_KEY);
    expect(network).toHaveBeenCalledOnce();
    const [target, options] = network.mock.calls[0];
    expect(target).toBe("https://api.openai.com/v1/responses");
    expect(options).toMatchObject({ redirect: "error", cache: "no-store", credentials: "omit", method: "POST" });
    const headers = new Headers(options?.headers);
    expect(headers.get("authorization")).toBe("Bearer " + fakeConfig.KARERA_ASSISTANT_OPENAI_API_KEY);
    expect(headers.get("cookie")).toBeNull();
    const body = String(options?.body);
    expect(body).not.toContain("NotebookCanary");
    expect(body).not.toContain(fakeConfig.KARERA_ASSISTANT_OPENAI_API_KEY);
    const parsed = JSON.parse(body);
    expect(parsed).toMatchObject({
      model: "test-model",
      input: "could help me find remote data engineer jobs",
      store: false,
      text: { format: { strict: true, type: "json_schema", schema: { additionalProperties: false } } },
    });
    expect(parsed).not.toHaveProperty("tools");
    expect(parsed).not.toHaveProperty("previous_response_id");
  });

  it("rejects non-allowlisted or ungrounded fields and any tool-call output", async () => {
    const bad = [
      providerOutput({ ...goodIntent, url: "https://evil.invalid" }),
      providerOutput({ ...goodIntent, intent: "send_email" }),
      providerOutput({ ...goodIntent, role: "execute()" }),
      providerOutput({ ...goodIntent, role: "devops" }),
      providerOutput({ ...goodIntent, location: "ankara" }),
      { ...providerOutput(goodIntent), status: "incomplete" },
      { ...providerOutput(goodIntent), output: [{ type: "function_call" }, ...providerOutput(goodIntent).output] },
      { ...providerOutput(goodIntent), output: [{ type: "message", role: "assistant", status: "completed", content: [{ type: "refusal", refusal: "no" }] }] },
    ];
    for (const output of bad) {
      const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json(output));
      const adapter = getOpenAIIntentInterpreter(fakeConfig, network)!;
      expect(await adapter(consented)).toEqual({ status: "unavailable" });
    }
  });

  it("fails closed on provider failures, invalid JSON, redirects, oversized streams and timeout", async () => {
    const redirected = Response.json(providerOutput(goodIntent));
    Object.defineProperty(redirected, "redirected", { value: true });
    const cases = [
      new Response("provider diagnostic marker", { status: 429 }),
      new Response("{broken", { headers: { "Content-Type": "application/json" } }),
      new Response("x".repeat(33_000), { headers: { "Content-Type": "application/json" } }),
      redirected,
    ];
    for (const response of cases) {
      const network = vi.fn<typeof fetch>().mockResolvedValue(response);
      expect(await getOpenAIIntentInterpreter(fakeConfig, network)!(consented)).toEqual({ status: "unavailable" });
    }

    const stream = new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => undefined) });
    const network = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { headers: { "Content-Type": "application/json" } }));
    expect(await getOpenAIIntentInterpreter(fakeConfig, network, 10)!(consented)).toEqual({ status: "unavailable" });
    expect(network.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});
