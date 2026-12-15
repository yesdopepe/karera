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
    expect(parsed).not.toHaveProperty("temperature");
    expect(parsed.instructions).not.toContain(JSON.stringify(parsed.text.format.schema));
  });

  it("uses the isolated OpenRouter credential and validates a compatible chat reply", async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(goodIntent), tool_calls: [] } }],
    }));
    const alternate = getOpenAIIntentInterpreter({
      ...fakeConfig,
      KARERA_ASSISTANT_ENDPOINT: "https://openrouter.ai/api/v1/chat/completions",
      KARERA_ASSISTANT_ENDPOINT_API_KEY: "openrouter-fixture-key",
      KARERA_ASSISTANT_OPENAI_MODEL: "openai/gpt-4.1-mini",
    }, network)!;
    expect(await alternate(consented)).toEqual({ status: "interpreted", intent: goodIntent });
    expect(network).toHaveBeenCalledOnce();
    const [target, options] = network.mock.calls[0];
    expect(target).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(options).toMatchObject({ method: "POST", redirect: "error", credentials: "omit" });
    expect(new Headers(options?.headers).get("authorization")).toBe("Bearer openrouter-fixture-key");
    const payload = JSON.parse(String(options?.body));
    expect(payload).toMatchObject({
      model: "openai/gpt-4.1-mini", provider: { require_parameters: true, data_collection: "deny" },
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
    expect(payload.messages[1].content).toBe("could help me find remote data engineer jobs");
    expect(payload).not.toHaveProperty("temperature");
    expect(payload.messages[0].content).not.toContain(JSON.stringify(payload.response_format.json_schema.schema));
    expect(payload).not.toHaveProperty("tools");
  });

  it("uses only the Together key and sends a consented, vocabulary-limited JSON Schema request", async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(goodIntent) } }],
    }));
    const together = {
      ...fakeConfig,
      KARERA_ASSISTANT_ENDPOINT: "https://api.together.ai/v1/chat/completions",
      KARERA_ASSISTANT_OPENAI_MODEL: "provider/model-fixture",
      KARERA_ASSISTANT_ENDPOINT_API_KEY: "openrouter-fixture-key",
    };
    expect(getOpenAIIntentInterpreter(together, network)).toBeNull();
    const env = { ...together, KARERA_ASSISTANT_TOGETHER_API_KEY: "together-fixture-key" };
    expect(getOpenAIIntentInterpreter({ ...env,
      KARERA_ASSISTANT_ENDPOINT: "https://api.together.ai.invalid/v1/chat/completions",
    }, network)).toBeNull();
    expect(getOpenAIIntentInterpreter(env, network)).toBeNull();
    const claim = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    const adapter = getOpenAIIntentInterpreter(env, network, undefined, claim)!;
    expect(await adapter({ ...consented, allowExternalInterpretation: false })).toMatchObject({ status: "skipped" });
    expect(await adapter({ ...consented, message: "cv" })).toMatchObject({ status: "skipped" });
    expect(claim).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(await adapter(consented)).toEqual({ status: "interpreted", intent: goodIntent });
    expect(claim).toHaveBeenCalledOnce();
    expect(network).toHaveBeenCalledOnce();
    const [target, init] = network.mock.calls[0];
    expect(target).toBe("https://api.together.ai/v1/chat/completions");
    expect(init).toMatchObject({ credentials: "omit", redirect: "error" });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer together-fixture-key");
    const payload = JSON.parse(String(init?.body));
    expect(payload.messages[1].content).toBe("could help me find remote data engineer jobs");
    expect(payload).toMatchObject({
      temperature: 0,
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
    const schema = payload.response_format.json_schema.schema;
    expect(schema).toMatchObject({
      type: "object", additionalProperties: false, required: ["intent", "role", "location"],
      properties: {
        intent: { enum: expect.arrayContaining(["unsure", "search_leads"]) },
        role: { enum: expect.arrayContaining(["unspecified", "data_engineer"]) },
        location: { enum: expect.arrayContaining(["unspecified", "remote", "hybrid"]) },
      },
    });
    expect(payload.messages).toHaveLength(2);
    expect(payload.messages[0].role).toBe("system");
    expect(payload.messages[0].content).toContain(JSON.stringify(schema));
    expect(JSON.stringify(payload)).not.toContain("NotebookCanary");
    expect(payload).not.toHaveProperty("provider");
    expect(payload.reasoning).toEqual({ enabled: false });
    expect(payload).not.toHaveProperty("tools");
  });

  it("does not send credentials to unapproved endpoints or reuse the OpenAI key for OpenRouter", () => {
    const network = vi.fn<typeof fetch>();
    const alternate = { ...fakeConfig, KARERA_ASSISTANT_OPENAI_MODEL: "openai/gpt-4.1-mini" };
    expect(getOpenAIIntentInterpreter({
      ...alternate, KARERA_ASSISTANT_ENDPOINT: "https://openrouter.ai/api/v1/chat/completions",
    }, network)).toBeNull();
    for (const endpoint of [
      "http://api.openai.com/v1/responses", "https://api.openai.com/v1/responses?proxy=1",
      "https://openrouter.ai.example.test/api/v1/chat/completions",
      "https://127.0.0.1/v1/responses", "https://openrouter.ai/api/v1/responses",
    ]) {
      expect(getOpenAIIntentInterpreter({
        ...alternate, KARERA_ASSISTANT_ENDPOINT: endpoint, KARERA_ASSISTANT_ENDPOINT_API_KEY: "fixture-key",
      }, network)).toBeNull();
    }
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    { finish_reason: "tool_calls", message: { role: "assistant", content: JSON.stringify(goodIntent) } },
    { finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(goodIntent), tool_calls: [{ function: {} }] } },
    { finish_reason: "stop", message: { role: "assistant", content: "not JSON" } },
  ])("rejects unsafe or invalid chat completion %#", async (choice) => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [choice] }));
    const adapter = getOpenAIIntentInterpreter({
      ...fakeConfig, KARERA_ASSISTANT_ENDPOINT: "https://openrouter.ai/api/v1/chat/completions",
      KARERA_ASSISTANT_ENDPOINT_API_KEY: "openrouter-fixture-key",
      KARERA_ASSISTANT_OPENAI_MODEL: "openai/gpt-4.1-mini",
    }, network)!;
    expect(await adapter(consented)).toEqual({ status: "unavailable" });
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

it("fails closed before Together on exhausted, rejected or delayed admission", async () => {
  const env = {
    ...fakeConfig,
    KARERA_ASSISTANT_ENDPOINT: "https://api.together.ai/v1/chat/completions",
    KARERA_ASSISTANT_OPENAI_MODEL: "provider/model-fixture",
    KARERA_ASSISTANT_TOGETHER_API_KEY: fakeConfig.KARERA_ASSISTANT_OPENAI_API_KEY,
  };
  const transport = vi.fn<typeof fetch>();
  for (const claim of [async () => false, async () => { throw new Error("database unavailable"); }]) {
    const adapter = getOpenAIIntentInterpreter(env, transport, undefined, claim)!;
    expect(await adapter(consented)).toEqual({ status: "unavailable" });
  }
  let finishClaim!: (admitted: boolean) => void;
  const pending = new Promise<boolean>((resolve) => { finishClaim = resolve; });
  const adapter = getOpenAIIntentInterpreter(env, transport, 10, () => pending)!;
  expect(await adapter(consented)).toEqual({ status: "unavailable" });
  finishClaim(true);
  await pending;
  expect(transport).not.toHaveBeenCalled();
});
