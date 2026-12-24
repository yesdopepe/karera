import { Annotation, Command, END, interrupt, START, StateGraph, type BaseCheckpointSaver } from "@langchain/langgraph";
import { eq } from "drizzle-orm";

import type { Database } from "../db/client";
import { conversationWaits } from "../db/schema";
import type { ChatMessage, ChatModel, ToolCall } from "../llm/chat";
import { LlmError } from "../llm/client";
import { languageIn } from "../campaigns/contract";
import { correction, doubtsIn, withoutDoubts, type Evidence } from "./claims";
import type { ChatStep } from "./contract";
import { logger } from "../observability/logger";
import { limits } from "./limits";
import { toolContent } from "./prompt";
import { openStep, stepView, updateStep, type StepKey } from "./store";
import { toolNamed, tools } from "./tools";
import { problemText, type ToolContext, type ToolResult } from "./tools/tool";
import { openWait, waitMeaning, type WaitRow } from "./waits";

/** Ends a turn early. The code decides what the person reads. */
export class TurnStopped extends Error {
  constructor(readonly code: "stopped" | "lost" | "too_long" | "too_many_steps") {
    super("Turn stopped: " + code);
    this.name = "TurnStopped";
  }
}

const State = Annotation.Root({
  /** Written during this turn. Instructions and earlier turns are read fresh each time, so they are not copied here. */
  messages: Annotation<ChatMessage[]>({ reducer: (all, more) => [...all, ...more], default: () => [] }),
  pending: Annotation<ToolCall[]>({ reducer: (_old, next) => next, default: () => [] }),
  rounds: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  calls: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  inputTokens: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  outputTokens: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  reply: Annotation<string>({ reducer: (_old, next) => next, default: () => "" }),
  /** Text written outside Karera was read in this turn. */
  outside: Annotation<boolean>({ reducer: (a, b) => a || b, default: () => false }),
  /** Tools that worked in this turn. An answer may only claim what one of them did. */
  done: Annotation<string[]>({ reducer: (all, more) => [...all, ...more], default: () => [] }),
});
export type AgentState = typeof State.State;

export type AgentOptions = {
  db: Database; model: ChatModel; checkpointer: BaseCheckpointSaver;
  turnId: string; runId: string;
  /** Instructions, earlier turns and the new message. */
  context: ChatMessage[];
  /** Tools that worked earlier in this chat. */
  earlier: readonly string[];
  tools: Omit<ToolContext, "progress">;
  onText: (delta: string) => void;
  /** Replaces everything written so far. */
  onReply: (text: string) => void;
  onStep: (step: ChatStep) => void;
};

/** What the answer of a turn may rest on. */
export function evidenceOf({ context, earlier }: Pick<AgentOptions, "context" | "earlier">, state: Pick<AgentState, "messages" | "done">): Evidence {
  // The model's own words from this turn prove nothing.
  const text = [...context.filter(({ role }) => role !== "system"), ...state.messages.filter(({ role }) => role === "tool")].map(({ content }) => content).join("\n");
  return { done: state.done, earlier, text };
}

/** How the record stands after the decision. An approved application may already have run into a check. */
async function standingNow(context: AgentOptions["tools"], { kind, recordId }: WaitRow): Promise<unknown> {
  const read = toolNamed(kind === "application" ? "read_application" : "read_campaign")?.read(JSON.stringify({ [kind + "_id"]: recordId }));
  if (!read?.ok) return null;
  try {
    const found = await read.run({ ...context, progress: async () => undefined });
    return "output" in found ? found.output : null;
  } catch (error) {
    if (context.signal.aborted) throw error;
    return null;
  }
}

export type StepRunner = Pick<AgentOptions, "db" | "turnId" | "runId" | "tools" | "onStep"> & Partial<Pick<AgentOptions, "context">>;

/** Runs one tool under a stored step. A finished step is answered from the database, so a resumed turn repeats nothing. */
export async function runTool(options: StepRunner, call: ToolCall, state: { outside: boolean; messages?: ChatMessage[] } = { outside: false }): Promise<{ result: unknown; outside: boolean; failed: boolean; ask?: { step: ChatStep; request: WaitRow } }> {
  const { db, tools: context, onStep } = options;
  const key: StepKey = { turnId: options.turnId, runId: options.runId, callId: call.id };
  const tool = toolNamed(call.name);
  if (!tool) return { result: { problem: "There is no tool with this name." }, outside: false, failed: true };
  const input = tool.read(call.arguments);
  // Not worth a line on screen: the model is told what was wrong and can correct itself.
  if (!input.ok) return { result: { problem: input.problem }, outside: false, failed: true };
  if (tool.guarded && state.outside) {
    return { result: { problem: "This answer has already read text from outside, so Karera changes nothing the person saved. Ask the person to say it in a new message." }, outside: false, failed: true };
  }
  const opened = await openStep(db, key, { tool: tool.name, label: input.running });
  if (!opened) throw new TurnStopped("lost");
  const { row, fresh } = opened;
  const save = async (change: Parameters<typeof updateStep>[3]) => {
    const step = await updateStep(db, options.runId, row.id, change);
    if (!step) throw new TurnStopped("lost");
    onStep(step);
    return step;
  };
  const finish = async ({ label, output, shown = {}, failed = false, asks = false }: ToolResult) => {
    await save({ status: failed ? "failed" : "done", label, shown, output: { input: call.arguments, result: output } });
    return { result: output, outside: tool.outside === true && !asks, failed: failed || asks };
  };
  if (!fresh) {
    const [wait] = await db.select().from(conversationWaits).where(eq(conversationWaits.id, row.id));
    if (wait) return { result: null, outside: false, failed: false, ask: { step: stepView(row), request: wait } };
    if (row.status !== "running") {
      const kept = row.output as { result?: unknown } | null;
      return { result: kept?.result ?? null, outside: tool.outside === true, failed: row.status === "failed" };
    }
    if (!tool.repeatable) {
      return finish({
        label: `${row.label}: Karera stopped in the middle, so the result is unclear`, failed: true,
        output: { problem: "Karera was restarted during this step, so it may or may not have happened. Check the record before trying again." },
      });
    }
  } else onStep({ id: row.id, tool: row.tool, status: row.status, label: row.label, detail: [], sources: [], card: null });
  let outcome;
  try {
    outcome = await input.run({ ...context, outside: state.outside, returned: [...(options.context ?? []), ...(state.messages ?? [])].flatMap((message) => message.role === "tool" ? message.content : []), progress: async (label, shown) => { await save({ label, ...(shown ? { shown } : {}) }); } });
  } catch (error) {
    if (context.signal.aborted || error instanceof TurnStopped) throw error;
    const problem = problemText(tool.name, error);
    return finish({ label: problem, output: { problem }, failed: true });
  }
  if (!("ask" in outcome)) return finish(outcome);
  const { ask, label, shown } = outcome;
  const request = await openWait(db, { id: row.id, turnId: options.turnId, callId: call.id, kind: ask.kind, recordId: ask.recordId, askedHash: ask.hash });
  return { result: null, outside: false, failed: false, ask: { step: await save({ status: "done", label, shown }), request } };
}

export function createAgent(options: AgentOptions) {
  const { db, model, tools: context } = options;

  async function think(state: AgentState): Promise<Partial<AgentState>> {
    if (state.inputTokens + state.outputTokens > limits.tokens) throw new TurnStopped("too_many_steps");
    const last = state.rounds >= limits.rounds - 1 || state.calls >= limits.toolCalls;
    const separator = state.reply ? "\n\n" : "";
    let begun = false;
    const answer = await model.ask({
      messages: [...options.context, ...state.messages, ...(last ? [{ role: "system" as const, content: "You have reached the number of steps for one answer. Tell the person what was done, what is left, and stop." }] : [])],
      tools: last ? [] : tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
      maxTokens: limits.replyTokens, signal: context.signal,
      onText(delta) {
        if (!begun && !delta.trim()) return;
        options.onText(begun ? delta : separator + delta);
        begun = true;
      },
    });
    const text = answer.text.trim();
    // The model's own ids can repeat between calls. These are unique in the turn and the same after a restart.
    // Half a tool call at the token limit is not run.
    const calls = answer.cut ? [] : answer.toolCalls.slice(0, limits.callsPerRound).map((call, index) => ({ ...call, id: `${state.rounds}.${index}` }));
    return {
      messages: [{ role: "assistant", content: text, ...(calls.length ? { toolCalls: calls } : {}) }],
      pending: calls, rounds: 1, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens,
      reply: text ? state.reply + separator + text : state.reply,
    };
  }

  async function act(state: AgentState): Promise<Partial<AgentState>> {
    const [call, ...rest] = state.pending;
    if (!call) return { pending: [] };
    const done = await runTool(options, call, state);
    let { result } = done;
    if (done.ask) {
      let request: WaitRow | undefined = done.ask.request;
      // What the resume says does not matter. Only the stored decision ends the loop.
      while (request?.status === "waiting") {
        interrupt({ waitId: request.id });
        [request] = await db.select().from(conversationWaits).where(eq(conversationWaits.id, request.id));
      }
      if (!request) throw new TurnStopped("lost");
      const now = request.status === "approved" ? await standingNow(context, request) : null;
      result = { decision: request.status, meaning: waitMeaning[request.status], record_id: request.recordId, ...(now ? { now } : {}) };
      if (!await updateStep(db, options.runId, done.ask.step.id, { output: { input: call.arguments, result } })) throw new TurnStopped("lost");
    }
    return {
      messages: [{ role: "tool", callId: call.id, content: toolContent(call.name, result) }],
      pending: rest, calls: 1, outside: done.outside, done: done.failed ? [] : [call.name],
    };
  }

  /** Runs once, on the finished answer. Most answers pass without another call. */
  async function check(state: AgentState): Promise<Partial<AgentState>> {
    const evidence = evidenceOf(options, state);
    const doubts = doubtsIn(state.reply, evidence);
    if (!doubts.length) return {};
    let { reply } = state;
    let spent = { inputTokens: 0, outputTokens: 0 };
    if (state.inputTokens + state.outputTokens <= limits.tokens) {
      try {
        const answer = await model.ask({
          messages: [...options.context, ...state.messages, { role: "system", content: correction(doubts, state.done) }],
          tools: [], maxTokens: limits.replyTokens, signal: context.signal, onText: () => undefined,
        });
        spent = { inputTokens: answer.inputTokens, outputTokens: answer.outputTokens };
        // A shorter list of problems is better, a cut or empty answer is not.
        if (answer.text.trim() && !answer.cut && doubtsIn(answer.text, evidence).length < doubts.length) reply = answer.text.trim();
      } catch (error) {
        if (context.signal.aborted || !(error instanceof LlmError)) throw error;
      }
    }
    reply = withoutDoubts(reply, evidence, languageIn(`${context.said.at(-1) ?? ""} ${state.reply}`));
    logger.info("chat_reply_corrected", { turnId: options.turnId, reasons: doubts.map(({ why }) => why), changed: reply !== state.reply });
    options.onReply(reply);
    return { reply, ...spent };
  }

  return new StateGraph(State)
    .addNode("think", think)
    .addNode("check", check)
    // One tool per step, so each result is in a checkpoint before the next one starts.
    .addNode("act", act)
    .addEdge(START, "think")
    .addConditionalEdges("think", (state) => state.pending.length ? "act" : "check", ["act", "check"])
    .addEdge("check", END)
    .addConditionalEdges("act", (state) => state.pending.length ? "act" : "think", ["act", "think"])
    .compile({ checkpointer: options.checkpointer });
}

/** Starts the turn, or goes on from its last checkpoint. Returns whether it now waits for the person. */
export async function runAgent(agent: ReturnType<typeof createAgent>, turnId: string, signal: AbortSignal, onStart: (reply: string) => void): Promise<{ state: AgentState; waiting: boolean }> {
  const config = { configurable: { thread_id: turnId }, recursionLimit: 80, signal, durability: "sync" as const };
  const before = await agent.getState(config);
  const known = before.next.length > 0;
  const saved = before.values as Partial<AgentState>;
  // The server stopped after the last step but before the answer was stored.
  if (!known && saved.rounds) return { state: before.values as AgentState, waiting: false };
  onStart(saved.reply ?? "");
  const stopped = before.tasks.some(({ interrupts }) => interrupts.length > 0);
  await agent.invoke(known ? stopped ? new Command({ resume: true }) : null : { messages: [] }, config);
  const after = await agent.getState(config);
  return { state: after.values as AgentState, waiting: after.tasks.some(({ interrupts }) => interrupts.length > 0) };
}
