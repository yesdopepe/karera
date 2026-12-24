import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { conversations, conversationSteps, conversationTurns } from "../db/schema";
import { readJob } from "../jobs/search";
import type { ChatAction } from "./contract";
import { readShown } from "./shown";
import { short } from "./tools/tool";

export type Pressed = { message: string; call: { name: string; input: unknown }; after?: () => Promise<void> };

/** Turns a button into the words shown in the chat and the one tool it runs. Null when it no longer points at anything. */
export async function readButton(db: Database, userId: string, conversationId: string, action: ChatAction): Promise<Pressed | null> {
  switch (action.type) {
    case "next_question": return { message: "Ask me a question about what I prefer", call: { name: "ask_preference", input: { more: true } } };
    case "show_status": return { message: "What needs me?", call: { name: "show_status", input: {} } };
    case "prepare_application": case "research_company": {
      const job = await readJob(db, userId, action.jobId);
      if (!job) return null;
      const name = `${short(job.title)} at ${short(job.company)}`;
      // The same job can be posted for several places, each with its own form.
      const here = job.location ? `${name}, ${short(job.location)}` : name;
      return action.type === "prepare_application" ? { message: `Prepare an application for ${here}`, call: { name: "prepare_application", input: { job_id: job.id } } }
        : { message: `Research the company behind ${name}`, call: { name: "research_company", input: { job_id: job.id } } };
    }
    case "answer_question": {
      const [step] = await db.select({ id: conversationSteps.id, shown: conversationSteps.shown }).from(conversationSteps)
        .innerJoin(conversationTurns, eq(conversationTurns.id, conversationSteps.turnId)).innerJoin(conversations, eq(conversations.id, conversationTurns.conversationId))
        .where(and(eq(conversationSteps.id, action.stepId), eq(conversations.id, conversationId), eq(conversations.userId, userId)));
      const { card } = readShown(step?.shown);
      const choice = card?.type === "question" && card.questionId === action.questionId ? card.choices.find(({ answer }) => answer === action.answer) : undefined;
      if (!step || card?.type !== "question" || !choice || card.chosen !== null) return null;
      return {
        message: choice.label, call: { name: "answer_preference", input: { question_id: action.questionId, choice: action.answer } },
        // Marks the answer in the old card, so a reload does not offer the question again.
        after: async () => {
          await db.update(conversationSteps).set({ shown: sql`jsonb_set(${conversationSteps.shown}, '{card,chosen}', to_jsonb(${choice.id}::text))` }).where(eq(conversationSteps.id, step.id));
        },
      };
    }
  }
}
