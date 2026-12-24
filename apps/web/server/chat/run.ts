import type { BaseCheckpointSaver } from "@langchain/langgraph";

import type { Database } from "../db/client";
import type { ChatModel } from "../llm/chat";
import { LlmError } from "../llm/client";
import { logger } from "../observability/logger";
import { createAgent, evidenceOf, runAgent, runTool, TurnStopped, type AgentState } from "./agent";
import { checkpointsReady } from "./checkpoints";
import { languageIn } from "../campaigns/contract";
import { withoutDoubts } from "./claims";
import type { ChatRecords, ChatStep, ChatTurn, TurnProblem } from "./contract";
import { limits } from "./limits";
import { history, systemPrompt } from "./prompt";
import { readRecords } from "./records";
import { buttonCall, finishTurn, readTurn, renewTurn, stepsOfButton, type TurnEnd, type TurnRow } from "./store";
import type { ToolContext } from "./tools/tool";

export type Person = { userId: string; caller: ToolContext["caller"] };
export type Listener = { text?: (delta: string) => void; reply?: (text: string) => void; step?: (step: ChatStep) => void };
export type Finished = { turn: ChatTurn; records: ChatRecords };
type Running = { db: Database; person: Person; turn: TurnRow; runId: string; listener: Listener };

const heartbeatMs = 1_000;

function problemOf(error: unknown): Pick<TurnEnd, "status" | "problem"> {
  if (error instanceof TurnStopped) {
    if (error.code === "stopped") return { status: "stopped", problem: null };
    if (error.code !== "lost") return { status: "failed", problem: error.code };
  }
  if (error instanceof LlmError) return { status: "failed", problem: error.code === "invalid_output" ? "unavailable" : error.code };
  return { status: "failed", problem: "unexpected" satisfies TurnProblem };
}

/** Holds the turn's lease while `work` runs, and stops it on Stop, on timeout, or when another server took over. */
async function underLease<T>({ db, turn, runId }: Running, reply: () => string, work: (signal: AbortSignal) => Promise<T>, ms: number = limits.ms): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(new TurnStopped("too_long")), ms);
  let over = false;
  let wake = () => {};
  const beat = (async () => {
    while (!over && !stop.signal.aborted) {
      // Woken early at the end, so a finished answer does not wait for the next beat.
      await new Promise<void>((resolve) => {
        const pause = setTimeout(resolve, heartbeatMs);
        wake = () => { clearTimeout(pause); resolve(); };
      });
      if (over) return;
      // One missed beat is not a reason to stop. The lease outlives several.
      const state = await renewTurn(db, turn.id, runId, reply()).catch(() => "ok" as const);
      if (state !== "ok" && !over) stop.abort(new TurnStopped(state === "stop" ? "stopped" : "lost"));
    }
  })();
  try {
    return await work(stop.signal);
  } catch (error) {
    throw stop.signal.aborted ? stop.signal.reason : error;
  } finally {
    over = true;
    clearTimeout(timer);
    wake();
    await beat;
  }
}

async function finish(running: Running, end: TurnEnd): Promise<Finished | null> {
  const { db, turn, runId, person } = running;
  if (!await finishTurn(db, turn.id, runId, end)) return null;
  const view = await readTurn(db, turn.id);
  return view && { turn: view, records: await readRecords(db, person.userId, [view]) };
}

/** Writes one answer with the model. Every failure ends in a stored state that the person can read. */
export async function answerTurn(running: Running, tools: { model: ChatModel; checkpointer: BaseCheckpointSaver }): Promise<Finished | null> {
  const { db, person, turn, runId, listener } = running;
  const began = Date.now();
  let reply = "";
  let firstText: number | null = null;
  let state: Partial<AgentState> = {};
  let end: Pick<TurnEnd, "status" | "problem"> = { status: "done", problem: null };
  try {
    // The rest of a button's work is not the model's to guess. The person can press it again.
    const button = await stepsOfButton(db, turn.id);
    if (button.length) end = button.every((status) => status === "done") ? end : { status: "failed", problem: "interrupted" };
    else if (!await checkpointsReady()) end = { status: "failed", problem: "setup" };
    else {
      await underLease(running, () => reply, async (signal) => {
        const earlier = await history(db, turn);
        const said = [...earlier.said, turn.message];
        const given = { context: [systemPrompt(), ...earlier.messages, { role: "user" as const, content: turn.message }], earlier: earlier.did };
        const replace = (text: string) => { reply = text; listener.reply?.(text); };
        const agent = createAgent({
          db, model: tools.model, checkpointer: tools.checkpointer, turnId: turn.id, runId, ...given,
          tools: { db, userId: person.userId, turnId: turn.id, caller: person.caller, signal, said, replied: earlier.replied },
          onText(delta) { firstText ??= Date.now() - began; reply += delta; listener.text?.(delta); },
          onReply: replace,
          onStep: (step) => listener.step?.(step),
        });
        // After a restart, text that never reached a checkpoint is written again, so the old text goes from the screen.
        const result = await runAgent(agent, turn.id, signal, (saved) => { if (turn.reply !== saved) replace(saved); });
        state = result.state;
        // The check runs on a finished answer. While it waits, only code looks at it.
        reply = result.waiting ? withoutDoubts(result.state.reply, evidenceOf(given, result.state), languageIn(`${turn.message} ${result.state.reply}`)) : result.state.reply;
        if (result.waiting) end = { status: "waiting", problem: null };
        else if (!reply && !result.state.calls) end = { status: "failed", problem: "unavailable" };
      });
    }
  } catch (error) {
    end = problemOf(error);
    if (end.problem === "unexpected") logger.error("chat_turn_failed", { turnId: turn.id, error });
    if (error instanceof TurnStopped && error.code === "lost") return null;
  }
  const done = await finish(running, { ...end, reply: reply.trim(), model: tools.model.model, inputTokens: state.inputTokens ?? turn.inputTokens, outputTokens: state.outputTokens ?? turn.outputTokens });
  // The thread is only needed to go on. Keeping it would store the same messages twice.
  if (end.status !== "waiting" && end.problem !== "setup") await tools.checkpointer.deleteThread(turn.id).catch((error: unknown) => logger.warn("chat_checkpoint_not_removed", { turnId: turn.id, error }));
  logger.info("chat_turn_finished", { turnId: turn.id, status: end.status, problem: end.problem, model: tools.model.model, ms: Date.now() - began, firstTextMs: firstText, rounds: state.rounds, calls: state.calls, read: state.inputTokens, written: state.outputTokens });
  return done;
}

/** Runs the tool behind a button. No model is involved, so it works when the assistant does not. */
export async function runButton(running: Running, call: { name: string; input: unknown }): Promise<Finished | null> {
  const { db, person, turn, runId, listener } = running;
  let end: Pick<TurnEnd, "status" | "problem"> = { status: "done", problem: null };
  try {
    await underLease(running, () => "", (signal) => runTool({
      db, turnId: turn.id, runId, onStep: (step) => listener.step?.(step),
      tools: { db, userId: person.userId, turnId: turn.id, caller: person.caller, signal, said: [], replied: [] },
    }, { id: buttonCall, name: call.name, arguments: JSON.stringify(call.input) }));
  } catch (error) {
    end = problemOf(error);
    if (end.problem === "unexpected") logger.error("chat_button_failed", { turnId: turn.id, tool: call.name, error });
  }
  return finish(running, { ...end, reply: "", model: null, inputTokens: 0, outputTokens: 0 });
}
