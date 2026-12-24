import type { Tone } from "@/app/ui";
import type { ApplicationSummary } from "@/server/applications/view";

export const providerNames = { greenhouse: "Greenhouse", lever: "Lever" } as const;
type Stand = Pick<ApplicationSummary, "status" | "reason" | "missing">;

export function statusTag({ status, reason, missing }: Stand): { tone: Tone; text: string } {
  switch (status) {
    case "preparing": return { tone: "info", text: "Preparing" };
    case "queued": case "submitting": return { tone: "info", text: "Submitting" };
    case "ready_for_preview": return { tone: "success", text: "Ready to review" };
    case "submitted": return { tone: "success", text: "Submitted" };
    case "outcome_unknown": return { tone: "warning", text: "Check the result" };
    case "failed": return { tone: "danger", text: reason === "posting_closed" ? "Job closed" : "Not prepared" };
    case "cancelled": return { tone: "neutral", text: "Removed" };
    case "draft": return { tone: "neutral", text: "Draft" };
    case "needs_user": return { tone: "warning", text: reason === "form_changed" ? "Review again" : missing ? `${missing} ${missing === 1 ? "answer" : "answers"} needed` : "Finish it yourself" };
  }
}

export type Group = "needs" | "ready" | "working" | "submitted" | "failed";
export const groups: { id: Group; title: string; description?: string }[] = [
  { id: "needs", title: "Needs you" },
  { id: "ready", title: "Ready to review", description: "The form is filled in. Nothing has been sent." },
  { id: "working", title: "In progress" },
  { id: "submitted", title: "Submitted" },
  { id: "failed", title: "Could not be prepared", description: "Nothing was sent for these." },
];
export function groupOf({ status }: Pick<ApplicationSummary, "status">): Group {
  if (status === "ready_for_preview") return "ready";
  if (status === "preparing" || status === "queued" || status === "submitting") return "working";
  if (status === "submitted") return "submitted";
  return status === "failed" ? "failed" : "needs";
}

/** False once an attempt may have reached the employer, even if it was turned down. */
export const nothingSent = ({ status, reason }: Pick<ApplicationSummary, "status" | "reason">) =>
  ["preparing", "ready_for_preview", "needs_user", "failed"].includes(status) && reason !== "refused" && reason !== "not_received";

type Message = { tone: Tone; title: string; text: string };
/** What happened, whether anything left Karera, and what to do next. */
export function explain({ status, reason, missing }: Stand, company: string, provider: string): Message | null {
  const still = missing ? ` First add the ${missing === 1 ? "answer that is" : `${missing} answers that are`} still missing.` : "";
  if (status === "preparing") return { tone: "info", title: "Filling in the form", text: `Karera is opening ${company}’s form and filling in what you approved. This can take a minute or two. Nothing is submitted.` };
  if (status === "queued") return { tone: "info", title: "Waiting to submit", text: "You approved this application. Karera submits it in a moment." };
  if (status === "submitting") return { tone: "info", title: "Submitting", text: `Karera is submitting your application to ${company}. Keep this page open or come back later.` };
  if (status === "submitted") return reason === "submitted_by_person"
    ? { tone: "success", title: "You submitted this application", text: "You told Karera you sent it on the employer’s page." }
    : { tone: "success", title: `Submitted to ${company}`, text: `${provider} confirmed that it received your application.` };
  if (status === "outcome_unknown") return { tone: "warning", title: "Karera could not confirm the result",
    text: `Your application may have reached ${company}, but no confirmation came back. Karera will not send it again. Look for a confirmation email, then tell Karera what happened.` };
  switch (reason) {
    case "captcha": return { tone: "warning", title: "This form checks that you are a person", text: `Karera does not get past that check, so the last step is yours. Nothing was sent.${still} Then open the form, copy your answers and submit it there.` };
    case "login": return { tone: "warning", title: "This form asks you to sign in", text: "Karera does not sign in for you. Nothing was sent. Open the form and apply there." };
    case "unknown_form": return { tone: "warning", title: "Karera cannot read this form", text: `${company} may use its own page for applications. Nothing was sent. Open the form and apply there.` };
    case "unknown_field": return { tone: "warning", title: "One required question needs you", text: `Karera cannot fill every required part of this form. Nothing was sent.${still} Then open the form, copy your answers and submit it there.` };
    case "form_changed": return { tone: "warning", title: "The form changed", text: "The employer’s form no longer matches what you reviewed, so Karera stopped. Nothing was sent. Update the preview and review it again." };
    case "refused": return { tone: "warning", title: "The form was not accepted", text: `${provider} did not take the application. Open the form, copy your answers and submit it yourself.` };
    case "not_received": return { tone: "warning", title: "Not received", text: "You told Karera the employer did not get this application. Open the form and submit it yourself, or update the preview to try again." };
    case "missing_answers": return missing
      ? { tone: "warning", title: "Karera needs your help", text: `Add the missing ${missing === 1 ? "answer" : "answers"} below. Nothing has been sent.` }
      : { tone: "warning", title: "Your CV is missing", text: "This form needs a CV. Save one in your settings, then update the preview. Nothing has been sent." };
    case "posting_closed": return { tone: "danger", title: "This job is closed", text: "The posting is no longer on the job site. Nothing was sent." };
    case "browser_unavailable": return { tone: "danger", title: "The form could not be opened", text: "Karera’s browser did not start. Nothing was sent. Try again in a few minutes." };
    case "already_applied": return { tone: "danger", title: "You already applied for this job", text: "Karera has another application for it, so this one was not sent." };
    case "unreachable": return status === "ready_for_preview"
      ? { tone: "warning", title: "Not submitted", text: "The job site did not answer, so nothing was sent. You can submit again." }
      : { tone: "danger", title: "The form could not be opened", text: "The job site did not answer. Nothing was sent. Try again." };
    case "submit_off": return { tone: "warning", title: "Not submitted", text: "Submitting is switched off on this server. Nothing was sent." };
    case "approval_expired": return { tone: "warning", title: "Not submitted", text: "Your approval was more than a day old. Nothing was sent. Review the answers and submit again." };
    case "approval_stale": return { tone: "warning", title: "Not submitted", text: "Your answers or CV changed after you approved. Nothing was sent. Review and submit again." };
    case "unexpected": case "interrupted": return { tone: "danger", title: "The form was not prepared", text: "Karera stopped before it finished. Nothing was sent. Try again." };
    case "submitted_by_person": case null: break;
  }
  if (status === "ready_for_preview") return { tone: "info", title: "Nothing has been sent", text: "Check every answer and the filled form. Karera submits it only after you approve." };
  return null;
}
