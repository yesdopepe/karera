import { z } from "zod";

import { answerSchema } from "../preferences/evidence";
import { maxMessageLength } from "./view";

export * from "./view";

export const conversationId = z.uuid();
export const sendInput = z.object({
  conversationId, turnId: z.uuid(), // PostgreSQL cannot store this character. It can come along when text is pasted.
  message: z.string().overwrite((value) => value.replaceAll("\0", "")).trim().min(1).max(maxMessageLength),
}).strict();
/** Continues a turn that stopped for the person or whose server went away. It carries no decision. */
export const continueInput = z.object({ conversationId, turnId: z.uuid(), resume: z.literal(true) }).strict();
export const streamInput = z.union([sendInput, continueInput]);
/** A button in the chat. It runs one fixed action without the model. */
export const actionInput = z.object({
  conversationId, turnId: z.uuid(),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("answer_question"), stepId: z.uuid(), questionId: z.string().min(1).max(200), answer: answerSchema }).strict(),
    z.object({ type: z.literal("next_question") }).strict(),
    z.object({ type: z.literal("prepare_application"), jobId: z.uuid() }).strict(),
    z.object({ type: z.literal("research_company"), jobId: z.uuid() }).strict(),
    z.object({ type: z.literal("show_status") }).strict(),
  ]),
}).strict();
export type ChatAction = z.infer<typeof actionInput>["action"];
