import { z } from "zod";

import { explain } from "../../../app/account/applications/status-text";
import type { ApplicationView } from "../../applications/view";
import { pastedLink } from "../typed";
import { count, defineTool, follow, short, ToolProblem } from "./tool";

const provider = { greenhouse: "Greenhouse", lever: "Lever" } as const;
const nameOf = (view: Pick<ApplicationView, "title" | "company">) => `${short(view.title)} at ${short(view.company)}`;

function standing(view: ApplicationView) {
  const message = explain(view, short(view.company), provider[view.provider]);
  return {
    application_id: view.id, job: nameOf(view), status: view.status, meaning: message && `${message.title}. ${message.text}`,
    // Labels only. The answers themselves stay in the form the person checks.
    unanswered_questions: view.fields.filter(({ required, value, kind }) => required && kind !== "file" && (value === null || value.length === 0)).slice(0, 20).map(({ label }) => short(label, 160)),
    cv_attached: Boolean(view.resume?.attached), can_be_approved: Boolean(view.approvalHash) && view.submitEnabled,
  };
}

function label(view: ApplicationView): string {
  if (view.status === "preparing") return `Still filling in the form for ${nameOf(view)}`;
  if (view.status === "ready_for_preview") return `Filled in the form for ${nameOf(view)}`;
  if (view.status === "needs_user" && view.missing) return `Filled in the form for ${nameOf(view)}. ${count(view.missing, "answer")} missing`;
  return `Checked the application for ${nameOf(view)}`;
}

export const prepareApplication = defineTool({
  name: "prepare_application",
  description: "Open a job's application form and fill it in with what the person approved. Nothing is submitted. Give the job_id of a stored job, or posting_url when the person pasted a Greenhouse or Lever link. "
    + "The filled form is shown to the person as a card they can open.",
  input: z.object({ job_id: z.uuid().optional(), posting_url: z.string().max(2_048).optional() }).strict()
    .refine(({ job_id, posting_url }) => Boolean(job_id) !== Boolean(posting_url), "Give either job_id or posting_url"),
  // Starting the same job again returns the application that is already there.
  repeatable: true,
  running: () => "Opening the application form",
  async run(context, { job_id, posting_url }) {
    if (posting_url && !pastedLink(context.said, posting_url)) throw new ToolProblem("A link can only be used when the person pasted it in this chat.");
    const { id } = await context.caller.application.start({ ...(job_id ? { jobId: job_id } : { url: posting_url }), draftWithAi: true });
    const card = { card: { type: "application" as const, id } };
    await context.progress("Filling in the application form", card);
    const view = await follow(context, () => context.caller.application.get({ id }), ({ status }) => status !== "preparing", { forMs: 40_000, everyMs: 1_500 });
    return {
      label: label(view), shown: card,
      output: {
        ...standing(view), nothing_sent: view.status !== "submitted",
        next_step: view.status === "preparing" ? "The form is still being filled in. The card updates by itself; do not call this again now."
          : view.approvalHash ? "Offer to ask for approval with request_submission." : "The person opens the card, adds what is missing and checks the form.",
      },
    };
  },
});

export const readApplication = defineTool({
  name: "read_application",
  description: "Check where one application stands and which required questions have no answer yet.",
  input: z.object({ application_id: z.uuid() }).strict(),
  repeatable: true,
  running: () => "Checking the application",
  async run({ caller }, { application_id }) {
    const view = await caller.application.get({ id: application_id });
    return { label: label(view), output: standing(view), shown: { card: { type: "application", id: view.id } } };
  },
});

export const requestSubmission = defineTool({
  name: "request_submission",
  description: "Ask the person to check a filled application and approve it. You cannot submit it yourself: only their click in the review does. Call this when they want to apply and the form is filled in. The answer comes back after they decide.",
  input: z.object({ application_id: z.uuid() }).strict(),
  repeatable: true,
  running: () => "Getting the application ready for you to check",
  async run({ caller }, { application_id }) {
    const view = await caller.application.get({ id: application_id });
    const shown = { card: { type: "application" as const, id: view.id } };
    if (["queued", "submitting", "submitted", "outcome_unknown", "preparing", "failed"].includes(view.status)) {
      return { label: label(view), output: { ...standing(view), asked: false }, shown };
    }
    if (!view.submitEnabled) return { label: label(view), output: { ...standing(view), asked: false, note: "Submitting is switched off on this server. The person can open the form and send it themselves." }, shown };
    return { ask: { kind: "application", recordId: view.id, hash: view.approvalHash }, label: `Asked you to check the application for ${nameOf(view)}`, shown };
  },
});
