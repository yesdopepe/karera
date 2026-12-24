import { createLlm, type Llm } from "../../llm/client";

type Sent = { schema: string; instructions: string; data: Record<string, unknown> };

/** A model provider at the network boundary. `answer` returns what the model would write. */
export function fakeLlm(answer: (request: Sent) => unknown, claim: () => Promise<boolean> = () => Promise.resolve(true)): { llm: Llm; sent: Sent[] } {
  const sent: Sent[] = [];
  const send: typeof fetch = (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[]; response_format: { json_schema: { name: string } } };
    const request: Sent = {
      schema: body.response_format.json_schema.name, instructions: body.messages[0]!.content,
      data: JSON.parse(body.messages[1]!.content) as Record<string, unknown>,
    };
    sent.push(request);
    const content = answer(request);
    return Promise.resolve(content === undefined ? new Response("", { status: 503 })
      : Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] }));
  };
  return { llm: createLlm({ env: { KARERA_ASSISTANT_TOGETHER_API_KEY: "test-only" }, claim, send }), sent };
}

export type SentItem = { id: string; text?: string; kind?: string; statement?: string; quote?: string };
export const items = (value: unknown) => value as SentItem[];

/** Says yes to every statement, so a test shows what the code itself refuses. */
export const agreeWithAll = (data: Record<string, unknown>) => ({ results: items(data.items).map(({ id }) => ({ id, supported: true })) });
