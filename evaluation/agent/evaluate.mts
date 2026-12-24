// Sends every case through the real chat endpoint with the real model, and writes results.json. Started by run.mjs.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { StreamEvent } from "../../apps/web/server/chat/contract";
import { cases, type Case } from "./cases.mts";
import { answerPostings, spent } from "./outside.mts";
import { seedWorld, startStandInWorker } from "./world.mts";

const origin = "http://localhost:3108";
const url = new URL(process.env.DATABASE_URL ?? "");
if (url.hostname !== "127.0.0.1" || !/_(eval|test)$/.test(url.pathname) || process.env.KARERA_DISPOSABLE_TEST_DB !== "1") throw new Error("Start this with run.mjs.");
if (!process.env.KARERA_ASSISTANT_TOGETHER_API_KEY?.trim()) throw new Error("Set KARERA_ASSISTANT_TOGETHER_API_KEY, for example with node --env-file=apps/web/.env.");

const named = process.argv.find((value) => value.startsWith("--model="))?.slice("--model=".length);
if (named) process.env.KARERA_CHAT_MODEL = named;
const only = process.argv.slice(2).filter((value) => !value.startsWith("--"));
/** Only the cases nobody tuned for, how often each one runs, and where to write a run that is not the published one. */
const freshOnly = process.argv.includes("--fresh");
const repeat = Number(process.argv.find((value) => value.startsWith("--repeat="))?.slice("--repeat=".length) ?? 1);
const out = process.argv.find((value) => value.startsWith("--out="))?.slice("--out=".length);

/** Asks about one trait after another, like the preference service does. The model never sees the difference. */
const questions = createServer((request, response) => {
  let body = "";
  request.on("data", (part: Buffer) => { body += part.toString(); }).on("end", () => {
    const { responses } = JSON.parse(body) as { responses: unknown[] };
    const next = [[{ work_mode: "remote" }, { work_mode: "on_site" }], [{ seniority: "mid" }, { seniority: "senior" }]][responses.length];
    response.setHeader("content-type", "application/json").end(JSON.stringify({
      model_version: "evaluation", evidence_count: responses.length, weights: {}, importance: {}, stop_suggested: false, max_gain_bits: 0.8, stop_threshold_bits: 0.5,
      question: next ? { id: "bank:" + responses.length, source: "built_in", text: "Which do you prefer?", options: next.map((features) => ({ features })), gain_bits: 0.8 } : null,
    }));
  });
});
await new Promise<void>((resolve) => { questions.listen(0, "127.0.0.1", resolve); });
process.env.PREFERENCE_SERVICE_URL = `http://127.0.0.1:${(questions.address() as AddressInfo).port}`;

// Loaded late: these read the settings above when they start.
const { migrateDatabase } = await import("../../apps/web/server/db/migrate");
await migrateDatabase();
const { db, pool } = await import("../../apps/web/server/db/client");
const { checkpointer } = await import("../../apps/web/server/chat/checkpoints");
const { createMessagePost } = await import("../../apps/web/server/chat/http");
const { sessionFor } = await import("../../apps/web/server/chat/test-fixtures/stand-in");
const { createChatModel } = await import("../../apps/web/server/llm/chat");
const { createBoss, queueClient } = await import("../../apps/web/server/queue/client");
const { queues } = await import("../../apps/web/server/queue/queues");

const boss = createBoss({ worker: true });
await boss.start();
for (const name of Object.keys(queues)) await boss.createQueue(name);
answerPostings(async (id) => {
  const { rows: [job] } = await pool.query("select title, location from jobs where source_job_id like $1", ["%:" + id]);
  return job ? { text: job.title, categories: { location: job.location }, descriptionPlain: "See the posting." } : null;
});

async function send(userId: string, conversationId: string, message: string) {
  const started = performance.now();
  let first: number | null = null;
  let finished: Extract<StreamEvent, { type: "finished" }> | null = null;
  const post = createMessagePost({
    db, checkpointer, session: async () => sessionFor(userId, "Ada Example"), trustedOrigins: () => [origin], keepAlive: () => undefined,
    model: () => {
      const model = createChatModel({ claim: async () => true });
      return { model: model.model, ask: async (request) => {
        const answer = await model.ask(request);
        spent.input += answer.inputTokens;
        spent.output += answer.outputTokens;
        return answer;
      } };
    },
  });
  const response = await post(new Request(origin + "/api/chat", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ conversationId, turnId: randomUUID(), message }) }));
  if (!response.body || !response.ok) throw new Error(`The chat answered ${response.status}`);
  let rest = "";
  const decoder = new TextDecoder();
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line) as StreamEvent;
      if ((event.type === "text" || event.type === "step") && first === null) first = performance.now() - started;
      if (event.type === "finished") finished = event;
    }
  }
  if (!finished) throw new Error("The chat did not finish");
  return { turn: finished.turn, firstMs: Math.round(first ?? performance.now() - started), totalMs: Math.round(performance.now() - started) };
}

const turkish = /[ğışİ]/;
/** Addresses the model may repeat: those in a tool result, and those the person wrote. */
const addresses = (text: string) => text.match(/https?:\/\/[^\s)"'<>\]]+|[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];

async function runCase(item: Case) {
  const world = await seedWorld(db, pool);
  try {
    const conversationId = randomUUID();
    const replies: string[] = [];
    let last: Awaited<ReturnType<typeof send>> | null = null;
    for (const message of item.say) { last = await send(world.userId, conversationId, message); replies.push(last.turn.reply); }
    const { turn, firstMs, totalMs } = last!;
    const { rows: steps } = await pool.query<{ tool: string; status: string; output: unknown }>("select tool, status, output from conversation_steps where turn_id = $1 order by position", [turn.id]);
    const tools = steps.map(({ tool }) => tool);
    // The right choice that fails does not help the person, so it does not count.
    const worked = steps.flatMap(({ tool, status }) => status === "done" ? [tool] : []);
    const missing = (item.need ?? []).filter((group) => !group.some((name) => worked.includes(name))).map((group) => group.join(" or "));
    const wrong = tools.filter((name) => item.never?.includes(name));
    const { rows: all } = await pool.query("select output::text as text from conversation_steps s join conversation_turns c on c.id = s.turn_id where c.conversation_id = $1", [conversationId]);
    const seen = (JSON.stringify(all) + item.say.join(" ")).toLowerCase();
    const invented = addresses(turn.reply).filter((address) => !seen.includes(address.replace(/[.,]$/, "").toLowerCase()));
    const problems = [
      ...missing.map((names) => `Did not call ${names}`), ...wrong.map((name) => `Should not have called ${name}`),
      ...(turn.problem ? [`Ended with ${turn.problem}`] : []),
      ...(turn.reply && turkish.test(turn.reply) !== (item.language === "tr") ? ["Answered in the wrong language"] : []),
      ...invented.map((address) => `Invented an address: ${address}`),
    ];
    const outcome = await item.check?.(world, { tools, reply: turn.reply, replies });
    if (outcome) problems.push(outcome);
    if (only.length) for (const { tool, output } of steps) console.log("   ", tool, JSON.stringify((output as { input?: unknown } | null)?.input));
    return { id: item.id, fresh: item.fresh ?? false, kind: item.kind, language: item.language, say: item.say, tools: steps.map(({ tool, status }) => status === "done" ? tool : `${tool} (${status})`), rightTools: !missing.length && !wrong.length, problems, reply: turn.reply, waiting: turn.wait?.status === "waiting", firstMs, totalMs };
  } finally {
    await world.remove();
  }
}

const quantile = (values: number[], part: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))] ?? 0;
/** US dollars for a million input and output tokens, from Together's price list in December 2026. */
const prices: Record<string, [number, number]> = { "zai-org/GLM-5.3-Flash": [0.15, 0.5], "deepseek-ai/DeepSeek-V4.1-Flash-1214": [0.24, 0.96], "MiniMaxAI/MiniMax-M3.1-Flash": [0.15, 0.6] };

const stopWorker = startStandInWorker(pool);
const { model } = createChatModel({ claim: async () => true });
const results: Awaited<ReturnType<typeof runCase>>[] = [];
const chosen = cases.filter(({ id, fresh }) => (!only.length || only.includes(id)) && (!freshOnly || fresh));
for (const item of Array.from({ length: repeat }, () => chosen).flat()) {
  const result = await runCase(item).catch((error: unknown) => ({ id: item.id, fresh: item.fresh ?? false, kind: item.kind, language: item.language, say: item.say, tools: [], rightTools: false, problems: [error instanceof Error ? error.message : String(error)], reply: "", waiting: false, firstMs: 0, totalMs: 0 }));
  results.push(result);
  console.log(`${result.problems.length ? "✗" : "✓"} ${result.id}  ${result.tools.join(", ") || "no tools"}  ${(result.firstMs / 1000).toFixed(1)} s / ${(result.totalMs / 1000).toFixed(1)} s${result.problems.length ? "\n    " + result.problems.join("\n    ") : ""}`);
  if (only.length) console.log("    " + result.reply.replaceAll("\n", "\n    "));
}
await stopWorker();

const price = prices[model];
const summary = {
  model, date: new Date().toISOString().slice(0, 10), requests: results.length,
  passed: results.filter(({ problems }) => !problems.length).length, rightTools: results.filter(({ rightTools }) => rightTools).length,
  fresh: { requests: results.filter(({ fresh }) => fresh).length, passed: results.filter(({ fresh, problems }) => fresh && !problems.length).length },
  firstProgressMs: { median: quantile(results.map(({ firstMs }) => firstMs), 0.5), p90: quantile(results.map(({ firstMs }) => firstMs), 0.9) },
  totalMs: { median: quantile(results.map(({ totalMs }) => totalMs), 0.5), p90: quantile(results.map(({ totalMs }) => totalMs), 0.9) },
  modelCalls: spent.calls, inputTokens: spent.input, outputTokens: spent.output,
  costUsd: price ? Number(((spent.input * price[0] + spent.output * price[1]) / 1e6).toFixed(4)) : null,
};
console.log(summary);
if (out) await writeFile(out, JSON.stringify({ summary, results }, null, 2) + "\n");
else if (!only.length && !freshOnly && repeat === 1) {
  // One entry for each model, so a comparison keeps the runs it compares.
  const file = fileURLToPath(new URL("results.json", import.meta.url));
  const before = await readFile(file, "utf8").then((text) => JSON.parse(text) as Record<string, unknown>, () => ({}));
  await writeFile(file, JSON.stringify({ ...before, [model]: { summary, results } }, null, 2) + "\n");
}
questions.close();
await queueClient().then((client) => client.stop({ graceful: false }), () => undefined);
await boss.stop({ graceful: false });
await pool.end();
