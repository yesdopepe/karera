import { createServer } from "node:http";

/** One answer of the model: words, or tools it wants to use. */
export type ModelReply = { text?: string; /** The answer to a request for one JSON object instead of a chat. */ json?: unknown; calls?: { name: string; input: unknown }[]; status?: number; slowMs?: number };
/** What the model does when the person's last message contains `when`: the first reply, then one more after each round of tools. */
export type ModelScript = { when: string; replies: ModelReply[] };

type Message = { role: string; content?: string | null };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Speaks the provider's streaming format on this computer. Tests send it scripts, so everything behind it is the real product. */
export async function startModel(port: number) {
  const scripts: ModelScript[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      let text = "";
      for await (const chunk of request) text += String(chunk);
      const body = JSON.parse(text || "{}") as ModelScript & { messages?: Message[]; stream?: boolean };
      if (request.url === "/script") {
        scripts.unshift(body);
        response.end("ok");
        return;
      }
      const messages = body.messages ?? [];
      const last = messages.map(({ role }) => role).lastIndexOf("user");
      const rounds = messages.slice(last + 1).filter(({ role }) => role === "assistant").length;
      const found = scripts.find(({ when }) => messages[last]?.content?.includes(when))?.replies[rounds];
      const reply = body.stream || found?.json !== undefined || found?.status ? found : undefined;
      if (!reply || reply.status) {
        response.writeHead(reply?.status ?? 503).end("no script");
        return;
      }
      if (!body.stream) {
        if (reply.slowMs) await pause(reply.slowMs);
        response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(reply.json) } }] }));
        return;
      }
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const send = (value: unknown) => response.write(`data: ${JSON.stringify(value)}\n\n`);
      for (const word of reply.text?.split(/(?<= )/) ?? []) {
        send({ choices: [{ delta: { content: word } }] });
        if (reply.slowMs) await pause(reply.slowMs);
      }
      reply.calls?.forEach(({ name, input }, index) => send({ choices: [{ delta: { tool_calls: [{ index, id: `call_${index}`, function: { name, arguments: JSON.stringify(input) } }] } }] }));
      send({ choices: [{ delta: {}, finish_reason: reply.calls?.length ? "tool_calls" : "stop" }] });
      send({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } });
      response.end("data: [DONE]\n\n");
    })().catch(() => response.destroy());
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return { stop: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
