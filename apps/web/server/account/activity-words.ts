/**
 * Every event Karera records, in words for the person. A test reads the source
 * code and fails when an event has no sentence here.
 */
export type ActivityGroup = "applications" | "emails" | "research" | "account";
/** Whether something reached another person or company: yes, perhaps, or no. */
export type LeftKarera = "yes" | "maybe" | "no";

export type ActivityFacts = {
  outcome: string; reason: string | null; count: number | null;
  /** The other side: an employer, a researched company or the person written to. */
  company: string | null; role: string | null; person: string | null; address: string | null; subject: string | null; campaign: string | null;
};
type Said = { text: string; detail?: string; left?: LeftKarera; attention?: boolean };
type Entry = { group: ActivityGroup; say: (facts: ActivityFacts) => Said };

const role = ({ role: title, company }: ActivityFacts) => [title ?? "a job", company && `at ${company}`].filter(Boolean).join(" ");
const person = ({ person: name, address }: ActivityFacts) => name && address ? `${name} (${address})` : name ?? address ?? "a contact";
const campaign = ({ campaign: name }: ActivityFacts) => name ? `“${name}”` : "a campaign";
const emails = (count: number | null) => count === 1 ? "1 email" : count ? `${count} emails` : "the emails";
const subject = ({ subject: line }: ActivityFacts) => line ? { detail: `Subject: ${line}` } : {};
const plain = (group: ActivityGroup, say: (facts: ActivityFacts) => string): Entry => ({ group, say: (facts) => ({ text: say(facts) }) });

const paused: Record<string, string> = {
  user: "You paused it.", gmail_reconnect: "Gmail needs to be connected again.", gmail_disconnected: "Gmail was disconnected.",
  gmail_changed: "A different Gmail account was connected.", gmail_permission: "Google reported a missing permission.",
  gmail_refused: "Google refused an email several times.", approval_changed: "The emails no longer matched your approval.",
  approval_expired: "Your approval ran out.", workflow_cancelled: "It was cancelled from another page.",
};
const notSubmitted: Record<string, string> = {
  captcha: "The form asked for a check that only a person can do.", login: "The form asked for a sign-in.",
  form_changed: "The employer changed the form after you approved it.", posting_closed: "The job was closed.",
  unreachable: "The employer’s page did not answer.", unknown_form: "Karera could not read the employer’s form. You can fill it in yourself.", already_applied: "You already applied to this job.",
};

export const activityWords: Record<string, Entry> = {
  "application.started": plain("applications", (facts) => `Started an application for ${role(facts)}`),
  "application.answers_saved": plain("applications", (facts) => `You changed answers for ${role(facts)}`),
  "application.prepared": { group: "applications", say: (facts) => facts.outcome === "failure"
    ? { text: `Could not fill in the form for ${role(facts)}`, detail: notSubmitted[facts.reason ?? ""], attention: true }
    : { text: `Filled in the form for ${role(facts)}`, detail: "It was not submitted." } },
  "application.approved": plain("applications", (facts) => `You approved the application for ${role(facts)}`),
  "application.approval_withdrawn": plain("applications", (facts) => `You took back your approval for ${role(facts)}`),
  "application.cancelled": plain("applications", (facts) => `You removed the application for ${role(facts)}`),
  "application.outcome_reported": plain("applications", (facts) => facts.reason === "submitted_by_person"
    ? `You said you submitted the application for ${role(facts)}` : `You recorded what happened with the application for ${role(facts)}`),
  "application.submit_stopped": { group: "applications", say: (facts) => ({
    text: `Did not submit the application for ${role(facts)}`, detail: notSubmitted[facts.reason ?? ""] ?? "Something changed after you approved it. Nothing was sent.", attention: true,
  }) },
  "application.submit_finished": { group: "applications", say: (facts) => {
    if (facts.outcome === "success") return { text: `Submitted your application for ${role(facts)}`, detail: "The employer’s form confirmed it.", left: "yes" };
    if (facts.outcome === "unknown") return { text: `Could not confirm your application for ${role(facts)}`, detail: "It may have reached the employer. Karera will not send it again.", left: "maybe", attention: true };
    return { text: `Did not submit the application for ${role(facts)}`, detail: `${notSubmitted[facts.reason ?? ""] ?? "The form did not accept it."} Nothing was sent.`, attention: true };
  } },

  "outreach.message.sent": { group: "emails", say: (facts) => ({ text: `Sent an email to ${person(facts)}`, ...subject(facts), left: "yes" }) },
  "outreach.message.unknown": { group: "emails", say: (facts) => ({
    text: `Could not confirm an email to ${person(facts)}`, detail: "It may have been sent. Karera will not send it again. Check your Sent folder.", left: "maybe", attention: true,
  }) },
  "outreach.message.failed": { group: "emails", say: (facts) => ({ text: `Google refused an email to ${person(facts)}`, detail: "It was not sent.", attention: true }) },
  "outreach.message.skipped": { group: "emails", say: (facts) => ({ text: `Skipped an email to ${person(facts)}`, detail: "It was not sent, because it no longer met the sending rules." }) },
  "outreach.message.reply": { group: "emails", say: (facts) => ({ text: `${person(facts)} replied`, ...followUps(facts) }) },
  "outreach.message.bounce": { group: "emails", say: (facts) => ({ text: `An email to ${person(facts)} came back`, detail: "The address was added to your do-not-contact list." }) },
  "outreach.message.opt_out": { group: "emails", say: (facts) => ({ text: `${person(facts)} asked for no more email`, detail: "The address was added to your do-not-contact list." }) },
  "outreach.message.resolved": plain("emails", (facts) => `You recorded whether an email to ${person(facts)} was sent`),
  "outreach.recipient.blocked": plain("emails", (facts) => `You added ${person(facts)} to your do-not-contact list`),
  "outreach.campaign.approved": { group: "emails", say: (facts) => ({ text: `You approved ${emails(facts.count)} in ${campaign(facts)}`, detail: "Each one is listed here when it is sent." }) },
  "outreach.campaign.combined": plain("emails", (facts) => `You combined drafts into ${campaign(facts)}`),
  // The draft is gone, so there is no name to show.
  "outreach.campaign.deleted": plain("emails", () => "You deleted an email draft"),
  "outreach.campaign.resumed": plain("emails", (facts) => `You continued ${campaign(facts)}`),
  "outreach.campaign.paused": { group: "emails", say: (facts) => ({ text: `Paused ${campaign(facts)}`, detail: paused[facts.reason ?? ""], attention: facts.reason !== "user" }) },
  "outreach.campaign.completed": plain("emails", (facts) => `Finished ${campaign(facts)}`),
  "outreach.campaign.cancelled": plain("emails", (facts) => `Cancelled ${campaign(facts)}`),
  "outreach.campaign.failed": { group: "emails", say: (facts) => ({ text: `Stopped ${campaign(facts)}`, detail: paused[facts.reason ?? ""], attention: true }) },
  "outreach.draft.added_to_campaign": plain("emails", (facts) => `Added a draft for ${person(facts)} to ${campaign(facts)}`),
  "outreach.gmail.disconnected": plain("account", () => "You disconnected Gmail"),

  "research.started": { group: "research", say: (facts) => ({ text: `Read the website of ${facts.company ?? "a company"}`, detail: "Karera opened public pages. It did not tell the company who you are." }) },

  "approval.approved": plain("account", () => "You approved a request"),
  "approval.rejected": plain("account", () => "You declined a request"),
  "approval.edited": plain("account", () => "You changed a request before approving it"),
  "workflow.created": plain("account", () => "Started a task"),
  "workflow.cancelled": plain("account", () => "You cancelled a task"),
  "account.exported": plain("account", () => "You downloaded your data"),
  "account.session_ended": plain("account", () => "You signed out another device"),
};

function followUps({ count }: ActivityFacts) {
  return count ? { detail: `${count === 1 ? "The follow-up was" : `${count} follow-ups were`} cancelled.` } : {};
}

export const activityFilters = ["all", "left", "applications", "emails", "research", "account"] as const;
export type ActivityFilter = typeof activityFilters[number];
/** Event types and outcomes that describe something reaching someone outside Karera. */
export const leftEvents: readonly { type: string; outcome?: string }[] = [
  { type: "outreach.message.sent" }, { type: "outreach.message.unknown" },
  { type: "application.submit_finished", outcome: "success" }, { type: "application.submit_finished", outcome: "unknown" },
];
