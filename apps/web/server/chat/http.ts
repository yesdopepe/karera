import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { randomUUID } from "node:crypto";
import type { z } from "zod";

import type { AuthSession } from "../auth";
import type { Database } from "../db/client";
import { readBoundedJson } from "../http/read-bounded-json";
import type { ChatModel } from "../llm/chat";
import { logger } from "../observability/logger";
import { createCaller } from "../trpc/routers/_app";
import { readButton } from "./buttons";
import { actionInput, chatMissing, streamInput, type ChatStep, type StreamEvent } from "./contract";
import { readRecords } from "./records";
import { answerTurn, runButton, type Finished, type Listener } from "./run";
import { beginTurn, claimTurn, readTurn, type Begun } from "./store";

const maxBytes = 32_768;
const headers = { "Cache-Control": "no-store" };
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers });

export type ChatDependencies = {
  db: Database;
  session: (request: Request) => Promise<AuthSession | null>;
  trustedOrigins: () => readonly string[];
  model: (userId: string) => ChatModel;
  checkpointer: () => BaseCheckpointSaver;
  /** Keeps the work going when the browser goes away. */
  keepAlive: (work: Promise<unknown>) => void;
};

/** Checks that every chat request shares, before anything is read or stored. */
async function checked<T extends z.ZodType>(request: Request, deps: ChatDependencies, schema: T): Promise<{ session: AuthSession; input: z.output<T> } | Response> {
  const session = await deps.session(request);
  if (!session) return refuse(401, "You are signed out. Sign in again to continue.");
  const origin = request.headers.get("origin");
  if (!origin || !deps.trustedOrigins().includes(origin)) return refuse(403, "This request did not come from Karera.");
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") return refuse(415, "Send JSON.");
  const body = await readBoundedJson(request, maxBytes);
  if (body === "too-large") return refuse(413, "This message is too long.");
  const input = body === "invalid" ? null : schema.safeParse(body.value);
  return input?.success ? { session, input: input.data } : refuse(400, "This message could not be read.");
}

function stream(deps: ChatDependencies, work: (send: (event: StreamEvent) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const running = work((event) => { if (open) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); })
        // The answer is stored by then or the lease runs out, so the browser can always read how it ended.
        .catch((error: unknown) => { logger.error("chat_stream_failed", { error }); })
        .finally(() => { if (open) { open = false; controller.close(); } });
      deps.keepAlive(running);
    },
    // A closed tab stops the reading, not the work. Only Stop does that.
    cancel() { open = false; },
  });
  // "no-transform" keeps a proxy or the server from holding text back to compress it.
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}

type Started = Extract<Begun, { state: "started" }>;
async function respond(deps: ChatDependencies, session: AuthSession, begun: Begun, run: (started: Started, listener: Listener) => Promise<Finished | null>): Promise<Response> {
  const { db } = deps;
  const userId = session.user.id;
  if (begun.state === "not_found") return refuse(404, chatMissing);
  if (begun.state === "busy") return refuse(409, "Karera is still answering in this chat. Wait for it to finish, or press Stop.");
  const turn = await readTurn(db, begun.turn.id);
  if (!turn) return refuse(404, chatMissing);
  return stream(deps, async (send) => {
    send({ type: "started", conversationId: begun.turn.conversationId, title: begun.title, turn });
    if (begun.state === "known") {
      if (turn.status === "running") send({ type: "busy" });
      else send({ type: "finished", turn, records: await readRecords(db, userId, [turn]) });
      return;
    }
    // One after another, so that reading the records of a step cannot change the order.
    let sent = Promise.resolve();
    const next = (event: () => StreamEvent | Promise<StreamEvent>) => { sent = sent.then(async () => send(await event())); };
    const withRecords = async (step: ChatStep): Promise<StreamEvent> => {
      if (!step.card) return { type: "step", step };
      const records = await readRecords(db, userId, [{ ...turn, wait: null, steps: [step] }]).catch((error: unknown) => { logger.warn("chat_step_records_failed", { error }); });
      return { type: "step", step, ...(records ? { records } : {}) };
    };
    const finished = await run(begun, { text: (delta) => next(() => ({ type: "text", delta })), reply: (text) => next(() => ({ type: "reply", text })), step: (step) => next(() => withRecords(step)) });
    await sent;
    send(finished ? { type: "finished", ...finished } : { type: "busy" });
  });
}

const personOf = (deps: ChatDependencies, session: AuthSession) =>
  ({ userId: session.user.id, caller: createCaller({ db: deps.db, session, requestId: randomUUID() }) });

/** Sends a message, or goes on with a turn after the person decided. */
export function createMessagePost(deps: ChatDependencies) {
  return async (request: Request): Promise<Response> => {
    try {
      const ready = await checked(request, deps, streamInput);
      if (ready instanceof Response) return ready;
      const { session, input } = ready;
      const begun = "resume" in input ? await claimTurn(deps.db, session.user.id, input) : await beginTurn(deps.db, session.user.id, input);
      return await respond(deps, session, begun, ({ turn, runId }, listener) =>
        answerTurn({ db: deps.db, person: personOf(deps, session), turn, runId, listener }, { model: deps.model(session.user.id), checkpointer: deps.checkpointer() }));
    } catch (error) {
      logger.error("chat_request_failed", { error });
      return refuse(503, "Karera could not be reached. Try again in a moment.");
    }
  };
}

/** Runs what a button in the chat stands for, without the model. */
export function createButtonPost(deps: ChatDependencies) {
  return async (request: Request): Promise<Response> => {
    try {
      const ready = await checked(request, deps, actionInput);
      if (ready instanceof Response) return ready;
      const { session, input: { conversationId, turnId, action } } = ready;
      const pressed = await readButton(deps.db, session.user.id, conversationId, action);
      if (!pressed) return refuse(409, "This has changed since it was shown. Reload the chat to see the latest.");
      const begun = await beginTurn(deps.db, session.user.id, { conversationId, turnId, message: pressed.message });
      return await respond(deps, session, begun, async ({ turn, runId }, listener) => {
        const finished = await runButton({ db: deps.db, person: personOf(deps, session), turn, runId, listener }, pressed.call);
        if (finished?.turn.steps.every(({ status }) => status === "done")) await pressed.after?.();
        return finished;
      });
    } catch (error) {
      logger.error("chat_request_failed", { error });
      return refuse(503, "Karera could not be reached. Try again in a moment.");
    }
  };
}
