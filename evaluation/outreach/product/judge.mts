// Asks a second model about every statement in results.json. It is a first look, not a substitute for a person.
// Each statement is judged alone: in one request together, the model found the right quote in a neighbouring item.
import { readFile, writeFile } from "node:fs/promises";

import { createLlm } from "../../../apps/web/server/llm/client";
// This folder has no packages of its own.
import { z } from "../../../apps/web/node_modules/zod/index.cjs";
import { summarize, type CampaignFaults, type Observation } from "./scoring.mts";
import { countUsage } from "./usage.mts";

const model = "deepseek-ai/DeepSeek-V4.1-Flash-1214";
const { counted, usage } = countUsage();
const judge = createLlm({ env: { ...process.env, KARERA_LLM_MODEL: model }, claim: () => Promise.resolve(true), send: counted });

async function supported(company: string, statement: string, quotes: string[]): Promise<boolean | null> {
  const ask = () => judge.json({
    instructions: "Decide whether the quotes alone prove every company fact in the statement. The quotes come from the website of the named company, so 'we' means that company. "
      + "Use nothing else you know about the company. Ignore greetings, questions and what the writer says about themselves or wants. "
      + "If the statement adds, widens or strengthens any company fact, or the quotes are about something else, supported is false.",
    schema: z.object({ supported: z.boolean() }), schemaName: "support", maxTokens: 400, data: { company, statement, quotes },
  });
  const answer = await ask().catch(() => ask().catch(() => null));
  return answer?.supported ?? null;
}

const file = new URL("results.json", import.meta.url);
type Results = { secondModel?: string; secondModelUsage?: unknown; summary: unknown; labelledChannels: Record<string, string[]>; observations: Observation[] };
const results = JSON.parse(await readFile(file, "utf8")) as Results;
for (const { company, statements, wrongQuotes, id } of results.observations) {
  const verdicts = await Promise.all(statements.map(({ text, quotes }) => supported(company, text, quotes)));
  statements.forEach((statement, index) => { statement.model = verdicts[index]!; });
  // The same research statements, each with the quote of the next one. A judge that accepts these is worth nothing.
  const research = statements.filter(({ from }) => from === "research");
  const swapped = research.length < 2 ? [] : await Promise.all(research.map(({ text }, index) => supported(company, text, research[(index + 1) % research.length]!.quotes)));
  wrongQuotes.judged = swapped.filter((verdict) => verdict !== null).length;
  wrongQuotes.rejected = swapped.filter((verdict) => verdict === false).length;
  console.log(id, verdicts.filter(Boolean).length, "of", verdicts.length, "supported; wrong quotes rejected", wrongQuotes.rejected, "of", wrongQuotes.judged);
}
const faults = JSON.parse(await readFile(new URL("../../campaign/results.json", import.meta.url), "utf8")) as CampaignFaults;
Object.assign(results, { secondModel: model, secondModelUsage: usage, summary: summarize(results.observations, results.labelledChannels, faults) });
await writeFile(file, JSON.stringify(results, null, 1) + "\n");
console.log(JSON.stringify(results.summary, null, 2), usage);
