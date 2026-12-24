import { describe, expect, it, vi } from "vitest";

import { createChatModel, type ChatRequest } from "./chat";
import { defaultLlmModel, LlmError } from "./client";

const key = { KARERA_ASSISTANT_TOGETHER_API_KEY: "test-key" };
const claim = async () => true;
const request = (onText = vi.fn()): ChatRequest => ({ messages: [{ role: "user", content: "Hello" }], tools: [], maxTokens: 50, signal: new AbortController().signal, onText });
const answering = (...lines: string[]) => vi.fn(async () => new Response(lines.map((line) => `data: ${line}\n\n`).join(""), { status: 200 })) as unknown as typeof fetch;
const text = (content: string) => JSON.stringify({ choices: [{ delta: { content } }] });
const codeOf = (promise: Promise<unknown>) => promise.then(() => "ok", (error: unknown) => error instanceof LlmError ? error.code : "other");

describe("chat model", () => {
  it("prefers the chat's own model, then the shared one, then the default", () => {
    const named = (env: Record<string, string>) => createChatModel({ env, claim }).model;
    expect(named({ KARERA_CHAT_MODEL: "chat", KARERA_LLM_MODEL: "shared" })).toBe("chat");
    expect(named({ KARERA_CHAT_MODEL: " ", KARERA_LLM_MODEL: "shared" })).toBe("shared");
    expect(named({})).toBe(defaultLlmModel);
  });

  it("passes text on as it arrives and reads the usage", async () => {
    const heard = vi.fn();
    const send = answering(text("Hel"), text("lo"), JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }), JSON.stringify({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } }), "[DONE]");
    expect(await createChatModel({ env: key, claim, send }).ask(request(heard))).toEqual({ text: "Hello", toolCalls: [], inputTokens: 7, outputTokens: 2, cut: false });
    expect(heard.mock.calls).toEqual([["Hel"], ["lo"]]);
  });

  it("does not take half an answer for a whole one", async () => {
    expect(await codeOf(createChatModel({ env: key, claim, send: answering(text("You should")) }).ask(request()))).toBe("unavailable");
  });

  it("spends nothing without a key or a budget", async () => {
    const send = answering("[DONE]");
    expect(await codeOf(createChatModel({ env: {}, claim, send }).ask(request()))).toBe("not_configured");
    expect(await codeOf(createChatModel({ env: key, claim: async () => false, send }).ask(request()))).toBe("limit_reached");
    expect(send).not.toHaveBeenCalled();
  });
});
