import { and, desc, eq, notExists, sql } from "drizzle-orm";

import type { Database } from "../db/client";
import { conversations, conversationSteps, conversationTurns } from "../db/schema";
import { readJob } from "../jobs/search";
import { viewResearch } from "../research/research";
import { languageHint, type EmailLanguage } from "../campaigns/contract";
import type { ChatAction } from "./contract";
import { readShown } from "./shown";
import { buttonCall } from "./store";
import { short } from "./tools/tool";

export type Pressed = { message: string; call: { name: string; input: unknown }; after?: () => Promise<void> };

/** The language the person last typed in. A bare name or address says nothing, so earlier messages count. The words of a button are always English. */
async function typedLanguage(db: Database, conversationId: string): Promise<EmailLanguage> {
  const typed = await db.select({ message: conversationTurns.message }).from(conversationTurns).where(and(eq(conversationTurns.conversationId, conversationId),
    notExists(db.select({ id: conversationSteps.id }).from(conversationSteps).where(and(eq(conversationSteps.turnId, conversationTurns.id), eq(conversationSteps.callId, buttonCall))))))
    .orderBy(desc(conversationTurns.position)).limit(10);
  return typed.map(({ message }) => languageHint(message)).find((language) => language !== null) ?? "en";
}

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
    case "find_contacts": case "check_contact": case "draft_email": case "review_email": {
      const research = await viewResearch(db, userId, action.researchId);
      if (research?.status !== "ready") return null;
      const company = short(research.company ?? research.host);
      const research_id = research.id;
      if (action.type === "find_contacts") return { message: `Find people at ${company}`, call: { name: "find_contacts", input: { research_id } } };
      if (action.type === "review_email") {
        const draft = research.drafts.find(({ id }) => id === action.draftId);
        const contact = research.contacts.find(({ id }) => id === draft?.contactId);
        if (!draft || draft.campaignId || !contact) return null;
        const name = [research.company ?? research.host, research.roleTitle].filter(Boolean).join(", ");
        return { message: `Review the email to ${short(contact.name)}`, call: { name: "build_campaign", input: { drafts: [{ research_id, draft_id: draft.id }], name: short(name, 120) } } };
      }
      const contact = research.contacts.find(({ id }) => id === action.contactId);
      if (!contact || contact.blocked) return null;
      // The button only starts an email. Replacing one that is written, or writing again, takes a request in words.
      if (action.type === "draft_email" && (research.drafts.some(({ contactId, campaignId }) => contactId === contact.id && !campaignId)
        || research.emails.some(({ contactId, standing }) => contactId === contact.id && standing !== "not_sent"))) return null;
      const input = { research_id, contact_id: contact.id };
      return action.type === "check_contact" ? { message: `Check the address of ${short(contact.name)}`, call: { name: "check_contact", input } }
        : { message: `Write to ${short(contact.name)} at ${company}`, call: { name: "draft_email", input: { ...input, language: await typedLanguage(db, conversationId) } } };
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
