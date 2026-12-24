import type { ApprovalState } from "@/app/ui/chat";
import type { ApplicationRecord, CampaignRecord, ResearchRecord, TurnProblem } from "@/server/chat/view";

import { explain, providerNames, statusTag } from "../applications/status-text";
import { campaignReason, campaignStatus, plural } from "../campaigns/words";
import { problemOf } from "../outreach/wording";

const pagesWork = "The buttons here and the pages in the menu still work.";
/** `again` offers to send the same message once more. */
export const problems: Record<TurnProblem, { text: string; again: boolean }> = {
  not_configured: { text: `The assistant is not set up on this copy of Karera, so nobody read your message. ${pagesWork}`, again: false },
  setup: { text: `The assistant is not ready on this copy of Karera, so nobody read your message. ${pagesWork}`, again: false },
  limit_reached: { text: `You have used the assistant as much as is allowed for now. Try again later. ${pagesWork}`, again: false },
  unavailable: { text: `The assistant did not answer. Your message is saved. ${pagesWork}`, again: true },
  too_long: { text: "This took too long, so Karera stopped. Everything it finished is kept.", again: true },
  too_many_steps: { text: "This needed more steps than one message allows. Everything it finished is kept. Ask Karera to go on.", again: false },
  interrupted: { text: "Karera was interrupted before it finished. Everything it finished is kept.", again: true },
  unexpected: { text: `Something went wrong while Karera was working. Everything it finished is kept. ${pagesWork}`, again: true },
};

export type RecordCard = { state: ApprovalState; status: string; title: string; text: string; open: string; waits: boolean };

const applicationStates: Record<ApplicationRecord["status"], ApprovalState> = {
  draft: "needs-you", preparing: "working", ready_for_preview: "needs-you", needs_user: "needs-you", queued: "working", submitting: "working",
  submitted: "done", outcome_unknown: "needs-you", failed: "failed", cancelled: "failed",
};
export const applicationTitle = ({ title, company }: Pick<ApplicationRecord, "title" | "company">) => [title, company].filter(Boolean).join(", ");

export function applicationCard(record: ApplicationRecord): RecordCard {
  const company = record.company || "the employer";
  const ready = record.status === "ready_for_preview" && !record.reason;
  return {
    state: applicationStates[record.status], status: ready ? "Waiting for your approval" : statusTag(record).text, title: applicationTitle(record),
    text: ready ? "The form is filled in. It is not submitted, and nothing has left Karera."
      : record.status === "cancelled" ? "You removed this application. Nothing more is sent."
        : explain(record, company, providerNames[record.provider])?.text ?? "Nothing has been sent.",
    open: record.status === "submitted" ? "See what was sent" : "Open form", waits: record.status === "ready_for_preview" || record.status === "needs_user",
  };
}

/** Both numbers, because one approval covers both. */
export const emailCount = ({ people, followUps }: Pick<CampaignRecord, "people" | "followUps">) =>
  [plural(people, "email"), followUps ? plural(followUps, "follow-up") : null].filter(Boolean).join(" and ");

const names = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" });
export function campaignCard(record: CampaignRecord): RecordCard {
  const draft = record.status === "draft" || record.status === "waiting_approval";
  if (draft) {
    return { state: "needs-you", status: "Waiting for your approval", title: emailCount(record), open: record.people + (record.followUps ?? 0) === 1 ? "Review email" : "Review emails", waits: true,
      text: `Nothing has been sent.${record.followUps ? " A follow-up goes only to someone who has not replied." : ""}` };
  }
  const replied = [...new Set(record.replies.map(({ name }) => name))];
  const notes = [
    campaignReason(record),
    record.unknown ? `Karera could not confirm ${plural(record.unknown, "email")}. Open the campaign to check.` : null,
    replied.length ? `${names.format(replied)} replied, so no more follow-ups go to them. Read the reply in Gmail.` : null,
    record.bounced ? `${plural(record.bounced, "email")} came back.` : null,
    record.status === "active" && record.waiting && !replied.length ? "Karera checks for a reply before each follow-up." : null,
  ].filter(Boolean);
  const stopped = record.status === "paused" && record.stopReason !== "user";
  const state: ApprovalState = record.unknown || stopped ? "needs-you" : record.status === "active" ? "running" : record.status === "completed" ? "done" : record.status === "paused" ? "running" : "failed";
  return {
    state, status: replied.length ? "Reply received" : campaignStatus(record.status).label,
    title: `${plural(record.sent, "email")} sent${record.waiting ? `, ${record.waiting} planned` : ""}`,
    text: notes.join(" ") || "No more emails are planned.", open: "Open campaign", waits: false,
  };
}

export function researchLine(record: ResearchRecord): string {
  if (record.status === "queued" || record.status === "reading") return "Reading the website…";
  if (record.status === "failed") return problemOf(record.problem)?.title ?? "The website could not be read";
  return [plural(record.pages, "page") + " read", plural(record.factCount, "fact"), record.contacts ? plural(record.contacts, "person", "people") : null].filter(Boolean).join(", ");
}

/** Where the newest email to this company is now. */
export function draftLine(name: string, standing: ResearchRecord["drafts"][number]["standing"]): string {
  const to = `Email to ${name}`;
  switch (standing) {
    case "draft": return `${to} is written. Nothing has been sent.`;
    case "in_campaign": return `${to} waits for your approval. Nothing has been sent.`;
    case "planned": return `${to} is approved and has not left yet.`;
    case "sending": return `${to} is leaving now.`;
    case "sent": return `${to} was sent.`;
    case "returned": return `${to} came back. Their mail server did not take it.`;
    case "unconfirmed": return `${to} may have been sent. Open the campaign to check.`;
    case "not_sent": return `${to} was not sent. The campaign shows why.`;
  }
}

/** Shown in the empty message box, to suit what is open. */
export function hint(open: "application" | "campaign" | "research" | "cv" | null, question: boolean): string {
  if (open === "campaign") return "Ask for a change, such as a shorter email";
  if (open === "research") return "Ask about this company";
  return question ? "Answer in your own words, or ask anything" : "Message Karera";
}
