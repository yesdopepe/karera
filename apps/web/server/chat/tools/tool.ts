import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type { Database } from "../../db/client";
import { logger } from "../../observability/logger";
import type { createCaller } from "../../trpc/routers/_app";
import type { Shown } from "../shown";
import type { WaitKind } from "../waits";

export type ToolContext = {
  db: Database;
  /** From the session. No tool input can name a person. */
  userId: string;
  /** The same procedures as the buttons, so checks, limits and wording are the same. */
  caller: ReturnType<typeof createCaller>;
  signal: AbortSignal;
  /** What the person typed in this chat, latest last. The only place an address may come from. */
  said: string[];
  /** The turn this runs in. Leads to what the chat has already shown. */
  turnId: string;
  /** Earlier replies the person has read. */
  replied: string[];
  /** This answer has already read text from outside, so nothing it suggests may become a button. */
  outside?: boolean;
  /** What tools returned in this answer and earlier ones. Even a list of jobs has titles that others wrote. */
  returned?: string[];
  /** Updates the visible step while the tool is still working. */
  progress: (label: string, shown?: Shown) => Promise<void>;
};

export type ToolResult = {
  /** One short sentence with real numbers for the visible step. */
  label: string;
  /** What the model is told. */
  output: unknown;
  shown?: Shown;
  failed?: boolean;
  /** Nothing was done yet: the person has to answer first. Not an error on screen, and not a success for the model. */
  asks?: boolean;
};
export type ApprovalRequest = { ask: { kind: WaitKind; recordId: string; hash: string | null }; label: string; shown: Shown };

type Definition<S extends z.ZodType> = {
  name: string;
  description: string;
  input: S;
  /** Repairs a value whose meaning is clear, such as "Europe" for "europe", before it is checked. */
  tidy?: (value: Record<string, unknown>) => Record<string, unknown>;
  /** Shown while it runs. */
  running: (input: z.output<S>) => string;
  /** The result holds text written outside Karera, such as a job posting. */
  outside?: boolean;
  /** Changes something the person saved. Refused in a turn that has already read outside text. */
  guarded?: boolean;
  /** Running it twice does no harm. Otherwise a restart in the middle reports an unclear result. */
  repeatable: boolean;
  /** What later turns may still see of the output. Leaves outside text behind, so it cannot act in a turn that did not read it. */
  remember?: (output: unknown) => unknown;
  run: (context: ToolContext, input: z.output<S>) => Promise<ToolResult | ApprovalRequest>;
};
export type Tool = Omit<Definition<z.ZodType>, "input" | "tidy" | "running" | "run"> & {
  parameters: unknown;
  read: (raw: string) => { ok: true; running: string; run: (context: ToolContext) => Promise<ToolResult | ApprovalRequest> } | { ok: false; problem: string };
};

/** Gmail access covers sending and headers only, so no one may offer to show a reply. */
export const replyNote = "Karera only knows that someone replied. It cannot read or show the reply: the person reads it in Gmail.";

/** Models often send null for "not given". */
const isFields = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const withoutNulls = (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null));

export function defineTool<S extends z.ZodType>({ input, tidy = (value) => value, running, run, ...rest }: Definition<S>): Tool {
  return {
    ...rest,
    parameters: z.toJSONSchema(input, { io: "input", target: "draft-7" }),
    read(raw) {
      let value: unknown;
      try { value = JSON.parse(raw.replaceAll("\\u0000", "").trim() || "{}"); } catch { return { ok: false, problem: "The input was not valid JSON." }; }
      const parsed = input.safeParse(isFields(value) ? tidy(withoutNulls(value)) : value);
      if (!parsed.success) {
        return { ok: false, problem: parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ").slice(0, 600) };
      }
      return { ok: true, running: running(parsed.data), run: (context) => run(context, parsed.data) };
    },
  };
}

/** Something the person can act on, in a sentence that is safe to show. */
export class ToolProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolProblem";
  }
}

/** Procedure messages are written for the person. Anything else is logged and stays private. */
export function problemText(tool: string, error: unknown): string {
  if (error instanceof ToolProblem) return error.message;
  if (error instanceof TRPCError && error.code !== "INTERNAL_SERVER_ERROR" && !error.message.startsWith("[")) return error.message;
  logger.error("chat_tool_failed", { tool, error });
  return "Something went wrong. Nothing was changed by this step.";
}

export const count = (value: number, one: string, many = one + "s") => `${value.toLocaleString("en-GB")} ${value === 1 ? one : many}`;
/** Keeps names from postings and pages from breaking a label. */
export const short = (value: string, max = 80) => {
  const line = value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
};

export const without = (...keys: string[]) => (output: unknown) => output && typeof output === "object" && !Array.isArray(output)
  ? Object.fromEntries(Object.entries(output).filter(([key]) => !keys.includes(key))) : output;

/** Reads until `done`, or until the time is up. The work itself goes on in the worker either way. */
export async function follow<T>(context: ToolContext, read: () => Promise<T>, done: (value: T) => boolean, options: { forMs: number; everyMs: number; seen?: (value: T) => Promise<void> }): Promise<T> {
  const until = Date.now() + options.forMs;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() >= until) return value;
    await options.seen?.(value);
    await new Promise<void>((resolve, reject) => {
      const stop = () => { clearTimeout(timer); reject(context.signal.reason); };
      const timer = setTimeout(() => { context.signal.removeEventListener("abort", stop); resolve(); }, options.everyMs);
      if (context.signal.aborted) stop();
      else context.signal.addEventListener("abort", stop, { once: true });
    });
  }
}
