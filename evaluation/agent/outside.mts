// Everything the evaluation could reach outside this computer. Import it before any Karera code.
import dns from "node:dns";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Readable } from "node:stream";

/** Together is the only real outside address, and every answer from it is counted. */
export const spent = { input: 0, output: 0, calls: 0 };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const target = new URL(input instanceof Request ? input.url : input);
  if (target.hostname === "127.0.0.1") return realFetch(input, init);
  if (target.hostname !== "api.together.ai") throw new Error("Blocked: " + target.hostname);
  spent.calls++;
  const response = await realFetch(input, init);
  // Streamed answers are counted where they are read.
  if (response.headers.get("content-type")?.includes("json")) {
    const { usage } = await response.clone().json() as { usage?: { prompt_tokens: number; completion_tokens: number } };
    spent.input += usage?.prompt_tokens ?? 0;
    spent.output += usage?.completion_tokens ?? 0;
  }
  return response;
};

/** Karera reads job boards and websites through node:https. A board answers with the invented posting, and nothing else is there. */
let readPosting: (id: string) => Promise<object | null> = async () => null;
export const answerPostings = (read: typeof readPosting) => { readPosting = read; };
const lookup = dns.lookup;
dns.lookup = ((host: string, options: unknown, callback: (...result: unknown[]) => void) => ["api.together.ai", "localhost", "127.0.0.1"].includes(host)
  ? (lookup as (...values: unknown[]) => void)(host, options, callback) : callback(null, [{ address: "8.8.8.8", family: 4 }])) as unknown as typeof dns.lookup;
https.request = ((url: URL, _options: unknown, answer: (response: unknown) => void) => {
  const request = Object.assign(new EventEmitter(), {
    end() {
      const posting = url.hostname === "api.lever.co" ? readPosting(url.pathname.split("/").at(-1) ?? "") : Promise.resolve(null);
      posting.then((found) => answer(Object.assign(Readable.from([Buffer.from(JSON.stringify(found ?? {}))]), { statusCode: found ? 200 : 404, headers: { "content-type": "application/json" } })),
        (error: unknown) => request.emit("error", error));
    },
  });
  return request;
}) as unknown as typeof https.request;
syncBuiltinESMExports();
