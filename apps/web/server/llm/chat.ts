import { z } from "zod";

import { defaultLlmModel, llmEndpoint, LlmError } from "./client";

export type ToolCall = { id: string; name: string; arguments: string };
export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; callId: string; content: string };
export type ToolSchema = { name: string; description: string; parameters: unknown };
export type ChatRequest = {
  messages: ChatMessage[]; tools: ToolSchema[]; maxTokens: number; signal: AbortSignal;
  onText: (delta: string) => void;
};
export type ChatAnswer = { text: string; toolCalls: ToolCall[]; inputTokens: number; outputTokens: number; cut: boolean };
export type ChatModel = { model: string; ask(request: ChatRequest): Promise<ChatAnswer> };

const chunkSchema = z.object({
  choices: z.array(z.object({
    finish_reason: z.string().nullish(),
    delta: z.object({
      content: z.string().nullish(),
      tool_calls: z.array(z.object({
        index: z.number().int().min(0).max(31), id: z.string().max(200).nullish(),
        function: z.object({ name: z.string().max(100).nullish(), arguments: z.string().nullish() }).nullish(),
      })).nullish(),
    }).nullish(),
  })).default([]),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});

const maxBytes = 2_000_000;
/** A connection that has gone quiet for this long will not recover in time to be useful. */
const quietMs = 25_000;

const wire = (message: ChatMessage) => {
  if (message.role === "tool") return { role: "tool", tool_call_id: message.callId, content: message.content };
  if (message.role === "assistant" && message.toolCalls?.length) {
    return { role: "assistant", content: message.content, tool_calls: message.toolCalls.map(({ id, name, arguments: input }) => ({ id, type: "function", function: { name, arguments: input } })) };
  }
  return { role: message.role, content: message.content };
};

async function* events(body: ReadableStream<Uint8Array>, alive: () => void): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  let size = 0;
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    alive();
    size += chunk.byteLength;
    if (size > maxBytes) throw new LlmError("invalid_output");
    buffer += decoder.decode(chunk, { stream: true });
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (line.startsWith("data:")) yield line.slice(5).trim();
    }
  }
}

/**
 * Streams one answer that may call tools. Tool names and arguments come back as
 * the model wrote them: the caller checks both. No automatic retry.
 */
export function createChatModel(options: {
  env?: Record<string, string | undefined>;
  /** Claims budget before spending. See claimUsage. */
  claim: () => Promise<boolean>;
  send?: typeof fetch;
}): ChatModel {
  const env = options.env ?? process.env;
  const key = env.KARERA_ASSISTANT_TOGETHER_API_KEY?.trim();
  const model = env.KARERA_CHAT_MODEL?.trim() || env.KARERA_LLM_MODEL?.trim() || defaultLlmModel;
  const send = options.send ?? fetch;
  return {
    model,
    async ask({ messages, tools, maxTokens, signal, onText }) {
      if (!key) throw new LlmError("not_configured");
      if (!await options.claim()) throw new LlmError("limit_reached");
      const quiet = new AbortController();
      let timer = setTimeout(() => quiet.abort(), quietMs);
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), quietMs); };
      const calls = new Map<number, ToolCall>();
      const answer: ChatAnswer = { text: "", toolCalls: [], inputTokens: 0, outputTokens: 0, cut: false };
      let finished = false;
      try {
        const response = await send(llmEndpoint, {
          method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, quiet.signal]),
          headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
          body: JSON.stringify({
            model, stream: true, stream_options: { include_usage: true }, temperature: 0.2, max_tokens: maxTokens,
            messages: messages.map(wire),
            ...(tools.length ? { tools: tools.map((tool) => ({ type: "function", function: tool })), tool_choice: "auto" } : {}),
            // See client.ts: both fields are needed to switch hidden reasoning off.
            reasoning: { enabled: false }, reasoning_effort: "none",
          }),
        });
        if (!response.ok || !response.body) throw new LlmError("unavailable");
        for await (const data of events(response.body, alive)) {
          if (data === "[DONE]") { finished = true; break; }
          const chunk = chunkSchema.parse(JSON.parse(data));
          if (chunk.usage) { answer.inputTokens = chunk.usage.prompt_tokens; answer.outputTokens = chunk.usage.completion_tokens; }
          const choice = chunk.choices[0];
          if (!choice) continue;
          if (choice.finish_reason) { finished = true; answer.cut = choice.finish_reason === "length"; }
          if (choice.delta?.content) { answer.text += choice.delta.content; onText(choice.delta.content); }
          for (const part of choice.delta?.tool_calls ?? []) {
            const call = calls.get(part.index) ?? { id: "", name: "", arguments: "" };
            calls.set(part.index, {
              id: call.id || part.id || "", name: call.name + (part.function?.name ?? ""), arguments: call.arguments + (part.function?.arguments ?? ""),
            });
          }
        }
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        throw error instanceof LlmError ? error : new LlmError("unavailable");
      } finally {
        clearTimeout(timer);
      }
      // A stream that just stops may have lost half a sentence or half a tool call.
      if (!finished) throw new LlmError("unavailable");
      answer.toolCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([index, call]) => ({ ...call, id: call.id || `call_${index}` }));
      return answer;
    },
  };
}
