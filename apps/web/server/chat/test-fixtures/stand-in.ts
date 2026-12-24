import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

import type { AuthSession } from "../../auth";
import type { Database } from "../../db/client";
import { jobFeatures, jobs, jobVersions } from "../../db/schema";
import { extractionVersion } from "../../jobs/extract";
import { createChatModel, type ChatModel } from "../../llm/chat";

export type Sent = { messages: { role: string; content: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string }[]; tools?: { function: { name: string } }[]; model: string; max_tokens: number };
export type Reply = { text?: string; calls?: { name: string; input: unknown }[]; status?: number; cut?: boolean; wait?: Promise<unknown> };
type Script = (Reply | ((sent: Sent) => Reply | Promise<Reply>))[];

const line = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;

/** Answers like the provider does, over the same wire format. Everything behind it is the real code. */
export function scriptedModel(script: Script, options: { claim?: () => Promise<boolean>; key?: string } = {}): ChatModel & { sent: Sent[] } {
  const sent: Sent[] = [];
  const left = [...script];
  const send = async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Sent;
    sent.push(body);
    const next = left.shift() ?? { text: "Done." };
    const reply = typeof next === "function" ? await next(body) : next;
    if (reply.status) return new Response("no", { status: reply.status });
    const text = reply.text ?? "";
    const chunks = [
      ...[text.slice(0, 5), text.slice(5)].filter(Boolean).map((content) => line({ choices: [{ delta: { content } }] })),
      ...(reply.calls ?? []).flatMap(({ name, input }, index) => {
        const json = JSON.stringify(input);
        return [line({ choices: [{ delta: { tool_calls: [{ index, id: "call_same", function: { name, arguments: json.slice(0, 7) } }] } }] }),
          line({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: json.slice(7) } }] } }] })];
      }),
      line({ choices: [{ delta: {}, finish_reason: reply.cut ? "length" : reply.calls?.length ? "tool_calls" : "stop" }] }),
      line({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } }), "data: [DONE]\n\n",
    ];
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({
      async start(controller) {
        const abort = () => { try { controller.error(init?.signal?.reason); } catch { /* Already closed. */ } };
        init?.signal?.addEventListener("abort", abort, { once: true });
        const [first, ...rest] = chunks;
        controller.enqueue(encoder.encode(first));
        await reply.wait;
        if (init?.signal?.aborted) return;
        for (const chunk of rest) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }), { status: 200 });
  };
  const model = createChatModel({ env: { KARERA_ASSISTANT_TOGETHER_API_KEY: options.key ?? "test-key", KARERA_CHAT_MODEL: "stand-in" }, claim: options.claim ?? (async () => true), send: send as typeof fetch });
  return { ...model, sent };
}

export const sessionFor = (userId: string, name = "Synthetic Candidate") => ({
  user: { id: userId, name, email: `${userId}@example.invalid`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() },
  session: { id: randomUUID(), userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000), createdAt: new Date(), updatedAt: new Date() },
}) as AuthSession;

/** For the test to delete, because stored jobs belong to nobody. */
export const seededJobs: string[] = [];

export async function seedJob(db: Database, details: { title?: string; company?: string; location?: string; description?: string; facts?: Partial<typeof jobFeatures.$inferInsert> } = {}) {
  const board = "example" + randomUUID().slice(0, 8);
  const posting = randomUUID();
  const url = `https://jobs.lever.co/${board}/${posting}`;
  const normalized = { company: details.company ?? "Example Robotics", title: details.title ?? "Backend Developer", location: details.location ?? "Istanbul", description: details.description ?? "Build the scheduling service in TypeScript.", department: null, team: null, commitment: null };
  const [job] = await db.insert(jobs).values({
    source: "lever", sourceJobId: `${board}:${posting}`, canonicalUrl: url, title: normalized.title, companyName: normalized.company, location: normalized.location,
    searchText: ` ${normalized.title} ${normalized.company} ${normalized.location}`.toLowerCase(),
  }).returning();
  if (!job) throw new Error("Job was not stored");
  seededJobs.push(job.id);
  const [version] = await db.insert(jobVersions).values({ jobId: job.id, fetchedAt: new Date(), contentHash: randomUUID(), rawContent: "{}", normalized, extractionVersion: "test" }).returning();
  await db.update(jobs).set({ currentVersionId: version?.id }).where(eq(jobs.id, job.id));
  if (version && details.facts) await db.insert(jobFeatures).values({ jobVersionId: version.id, extractionVersion, model: "test", status: "ok", ...details.facts });
  return { id: job.id, url, title: normalized.title, company: normalized.company };
}

export const checkpointsOf = async (pool: { query: (text: string, values: unknown[]) => Promise<{ rows: { count: number }[] }> }, turnId: string) =>
  (await pool.query("select count(*)::int as count from karera_agent.checkpoints where thread_id = $1", [turnId])).rows[0]?.count ?? 0;
