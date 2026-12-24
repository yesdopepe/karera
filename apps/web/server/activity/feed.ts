import { sql } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "../db/client";

export const activityInput = z.object({
  /** "left" keeps only what went out of Karera: emails and submitted forms. */
  show: z.enum(["all", "left"]).default("all"),
  cursor: z.string().max(200).nullable().default(null),
  limit: z.number().int().min(1).max(100).default(25),
}).strict();
export type ActivityEntry = { id: string; at: string; text: string; href: string | null; left: boolean };
export type ActivityPage = { items: ActivityEntry[]; nextCursor: string | null };

type Row = {
  id: string; event_type: string; outcome: string; at: string; reason: string | null; reported: string | null; sequence: string | null; sent: string | null; emails: string | null;
  application: string | null; job: string | null; employer: string | null; campaign: string | null; campaign_name: string | null; person: string | null; research: string | null; company: string | null;
};

const many = (count: string | null) => count === null ? "emails" : count === "1" ? "1 email" : `${count} emails`;

/** One sentence per event, in the words of the person who reads it. Events without a sentence are internal. */
const sentences: Record<string, (row: Row, job: string, person: string, campaign: string) => string | null> = {
  "application.started": (_row, job) => `Started an application for ${job}.`,
  "application.prepared": (row, job) => row.outcome === "success" ? `Filled in the form for ${job}. Nothing was sent.` : `Could not fill in the form for ${job}. Nothing was sent.`,
  "application.approved": (_row, job) => `You approved the application for ${job}.`,
  "application.approval_withdrawn": (_row, job) => `You took back the approval for ${job}. Nothing was sent.`,
  "application.submit_finished": (row, job) => row.outcome === "success" ? `Submitted your application for ${job}.`
    : row.outcome === "unknown" ? `Tried to submit your application for ${job}, but could not confirm the result.` : `Did not submit your application for ${job}. Nothing was sent.`,
  "application.submit_stopped": (_row, job) => `Stopped before submitting ${job}. Nothing was sent.`,
  "application.cancelled": (_row, job) => `You removed the application for ${job}.`,
  "application.outcome_reported": (row, job) => row.reported === "submitted_by_person" ? `You said you submitted the application for ${job}.` : `You said the application for ${job} was not received.`,
  "research.started": (row) => `Started reading ${row.company ?? "a company's website"}.`,
  "outreach.draft.added_to_campaign": (_row, _job, person, campaign) => `Added an email to ${person} to ${campaign}. Nothing was sent.`,
  "outreach.campaign.combined": (_row, _job, _person, campaign) => `Combined drafts into ${campaign}. Nothing was sent.`,
  "outreach.campaign.approved": (row, _job, _person, campaign) => `You approved ${many(row.emails)} in ${campaign}.`,
  "outreach.campaign.paused": (row, _job, _person, campaign) => row.reason === "user" ? `You paused ${campaign}.` : `Paused ${campaign} until you take a look.`,
  "outreach.campaign.resumed": (_row, _job, _person, campaign) => `You continued ${campaign}.`,
  "outreach.campaign.completed": (_row, _job, _person, campaign) => `Finished ${campaign}.`,
  "outreach.campaign.cancelled": (_row, _job, _person, campaign) => `Cancelled ${campaign}.`,
  "outreach.campaign.failed": (_row, _job, _person, campaign) => `Stopped ${campaign}.`,
  "outreach.message.sent": (row, _job, person) => Number(row.sequence) > 0 ? `Sent follow-up ${row.sequence} to ${person}.` : `Sent an email to ${person}.`,
  "outreach.message.reply": (_row, _job, person) => `${person} replied. Any follow-ups to them were cancelled.`,
  "outreach.message.bounce": (_row, _job, person) => `The email to ${person} came back. Karera will not write there again.`,
  "outreach.message.opt_out": (_row, _job, person) => `${person} asked for no more email. Karera will not write to them again.`,
  "outreach.message.unknown": (_row, _job, person) => `Could not confirm that an email to ${person} was sent.`,
  "outreach.message.failed": (_row, _job, person) => `An email to ${person} was not accepted. It was not sent.`,
  "outreach.message.skipped": (_row, _job, person) => `Skipped an email to ${person}. It was not sent.`,
  "outreach.message.resolved": (row, _job, person) => row.sent === "true" ? `You confirmed that the email to ${person} was sent.` : `You said the email to ${person} was not sent.`,
  "outreach.recipient.blocked": (_row, _job, person) => `You asked Karera not to contact ${person} again.`,
  "outreach.gmail.disconnected": () => "You disconnected Gmail.",
};

const hasLeft = (row: Pick<Row, "event_type" | "outcome">) =>
  row.event_type === "outreach.message.sent" || (row.event_type === "application.submit_finished" && row.outcome === "success");

export function describeActivity(row: Row): ActivityEntry | null {
  const job = row.job ? [row.job, row.employer].filter(Boolean).join(", ") : "a job";
  const text = sentences[row.event_type]?.(row, job, row.person ?? "someone", row.campaign_name ? `the campaign “${row.campaign_name}”` : "a campaign");
  if (!text) return null;
  const href = row.application ? `/account/applications/${row.application}` : row.campaign ? `/account/campaigns/${row.campaign}` : row.research ? `/account/outreach/${row.research}` : null;
  return { id: row.id, at: new Date(row.at).toISOString(), text, href, left: hasLeft(row) };
}

const readCursor = (value: string | null) => {
  const [at, id] = value ? Buffer.from(value, "base64url").toString("utf8").split("|") : [];
  return at && id && /^[\d :.+-]{10,40}$/.test(at) && /^[0-9a-f-]{36}$/.test(id) ? { at, id } : null;
};

/** Reads an id from the event. A cast in the join itself would fail on one bad row and could not use the primary key. */
const idIn = (key: string) => sql`case when e.metadata ->> ${key} ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then (e.metadata ->> ${key})::uuid end`;

/** What Karera and the person did, newest first. Built from the audit trail, so nothing here is written by a model. */
export async function readActivity(db: Pick<Database, "execute">, userId: string, input: z.output<typeof activityInput>): Promise<ActivityPage> {
  const cursor = readCursor(input.cursor);
  const known = sql.param(Object.keys(sentences));
  const { rows } = await db.execute<Row>(sql`
    with page as (
      select e.id, e.event_type, e.outcome, e.metadata, e.created_at, ${idIn("applicationId")} as application_id, ${idIn("messageId")} as message_id,
        ${idIn("campaignId")} as campaign_id, ${idIn("contactId")} as contact_id, ${idIn("researchId")} as research_id
      from audit_events e
      where e.user_id = ${userId} and e.event_type = any(${known}::text[])
        ${input.show === "left" ? sql`and (e.event_type = 'outreach.message.sent' or (e.event_type = 'application.submit_finished' and e.outcome = 'success'))` : sql``}
        ${cursor ? sql`and (e.created_at, e.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)` : sql``}
      order by e.created_at desc, e.id desc limit ${input.limit + 1}
    )
    select e.id, e.event_type, e.outcome, e.created_at::text as at, e.metadata ->> 'reason' as reason, e.metadata ->> 'reported' as reported,
      e.metadata ->> 'sequence' as sequence, e.metadata ->> 'sent' as sent, e.metadata ->> 'emails' as emails,
      case when a.status <> 'cancelled' then a.id end as application, coalesce(a.form_snapshot ->> 'title', v.normalized ->> 'title') as job,
      coalesce(a.form_snapshot ->> 'company', v.normalized ->> 'company') as employer,
      c.id as campaign, c.name as campaign_name, p.name as person, r.id as research, coalesce(o.name, r.website) as company
    from page e
    left join applications a on a.user_id = ${userId} and a.id = e.application_id
    left join jobs j on j.id = a.job_id left join job_versions v on v.id = j.current_version_id
    left join messages m on m.id = e.message_id
    left join campaigns c on c.user_id = ${userId} and c.id = coalesce(m.campaign_id, e.campaign_id)
    left join contacts p on p.user_id = ${userId} and p.id = coalesce(m.contact_id, e.contact_id)
    left join company_research r on r.user_id = ${userId} and r.id = e.research_id
    left join companies o on o.id = r.company_id
    order by e.created_at desc, e.id desc`);
  const page = rows.slice(0, input.limit);
  const last = rows.length > input.limit ? page.at(-1) : undefined;
  return {
    items: page.flatMap((row) => describeActivity(row) ?? []),
    nextCursor: last ? Buffer.from(`${last.at}|${last.id}`).toString("base64url") : null,
  };
}
