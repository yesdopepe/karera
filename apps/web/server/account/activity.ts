import { sql, type SQL } from "drizzle-orm";

import type { Database } from "../db/client";
import { activityWords, leftEvents, type ActivityFacts, type ActivityFilter, type ActivityGroup, type LeftKarera } from "./activity-words";
import { removedContactName } from "./purge";

export type ActivityItem = {
  id: string; at: string; group: ActivityGroup; text: string; detail: string | null; left: LeftKarera; attention: boolean; href: string | null;
};
export type ActivityPage = { items: ActivityItem[]; nextCursor: string | null };

const typesOf = (filter: ActivityFilter) => Object.entries(activityWords).filter(([, { group }]) => filter === "all" || filter === group).map(([type]) => type);

function matching(filter: ActivityFilter | "replies"): SQL {
  if (filter === "replies") return sql`e.event_type = 'outreach.message.reply'`;
  if (filter === "left") {
    return sql`(${sql.join(leftEvents.map(({ type, outcome }) => outcome
      ? sql`(e.event_type = ${type} and e.outcome = ${outcome})` : sql`e.event_type = ${type}`), sql` or `)})`;
  }
  return sql`e.event_type in (${sql.join(typesOf(filter).map((type) => sql`${type}`), sql`, `)})`;
}

const idIn = (key: string) => sql`case when e.metadata->>${key} ~ '^[0-9a-fA-F-]{36}$' then (e.metadata->>${key})::uuid end`;

type Row = {
  id: string; cursor: string; at: string; type: string; outcome: string; reason: string | null; count: number | null;
  company: string | null; role: string | null; person: string | null; address: string | null; subject: string | null; campaign: string | null;
  applicationId: string | null; campaignId: string | null; researchId: string | null;
};

/** `before` is "timestamp|id" from the last item, so new events never shift the pages. */
export async function readActivity(db: Pick<Database, "execute">, userId: string, { filter = "all", before, limit = 25 }: {
  filter?: ActivityFilter | "replies"; before?: string | null; limit?: number;
} = {}): Promise<ActivityPage> {
  const [at, id] = before?.split("|") ?? [];
  const { rows } = await db.execute<Row>(sql`
    with page as (
      select e.id, e.created_at, e.event_type, e.outcome, e.metadata,
        ${idIn("applicationId")} as application_id, ${idIn("researchId")} as research_id, ${idIn("messageId")} as message_id,
        ${idIn("campaignId")} as campaign_id, ${idIn("contactId")} as contact_id
      from audit_events e
      where e.user_id = ${userId} and ${matching(filter)}
        ${at && id ? sql`and (e.created_at, e.id) < (${at}::timestamptz, ${id}::uuid)` : sql``}
      order by e.created_at desc, e.id desc limit ${limit + 1}
    )
    select p.id, p.created_at::text || '|' || p.id as "cursor", p.created_at as "at", p.event_type as "type", p.outcome,
      coalesce(p.metadata->>'reason', p.metadata->>'reported') as "reason",
      case when coalesce(p.metadata->>'emails', p.metadata->>'followUpsCancelled') ~ '^[0-9]{1,6}$'
        then coalesce(p.metadata->>'emails', p.metadata->>'followUpsCancelled')::int end as "count",
      coalesce(nullif(a.form_snapshot->>'company', ''), rc.name, regexp_replace(r.website, '^https?://(www\\.)?|/.*$', '', 'g')) as "company",
      nullif(a.form_snapshot->>'title', '') as "role",
      person.name as "person", coalesce(m.recipient, person.email) as "address", m.subject, c.name as "campaign",
      a.id as "applicationId", c.id as "campaignId", r.id as "researchId"
    from page p
    left join applications a on a.id = p.application_id and a.user_id = ${userId}
    left join company_research r on r.id = p.research_id and r.user_id = ${userId}
    left join companies rc on rc.id = r.company_id
    left join messages m on m.id = p.message_id
    left join campaigns c on c.id = coalesce(m.campaign_id, p.campaign_id) and c.user_id = ${userId}
    left join contacts person on person.id = coalesce(m.contact_id, p.contact_id) and person.user_id = ${userId}
    order by p.created_at desc, p.id desc`);
  const shown = rows.slice(0, limit);
  return { items: shown.flatMap(describe), nextCursor: rows.length > limit ? shown.at(-1)?.cursor ?? null : null };
}

function describe(row: Row): ActivityItem[] {
  const entry = activityWords[row.type];
  if (!entry) return [];
  // A message row without this person's campaign is not theirs to read.
  const mine = row.campaignId !== null;
  // After its storage time a contact is only a placeholder. See purge.ts.
  const removed = row.person === removedContactName;
  const facts: ActivityFacts = {
    ...row, person: removed ? "a removed contact" : row.person,
    address: !removed && (mine || row.person) ? row.address : null, subject: mine && !removed ? row.subject : null,
  };
  const said = entry.say(facts);
  const href = row.applicationId ? `/account/applications/${row.applicationId}` : row.campaignId ? `/account/campaigns/${row.campaignId}`
    : row.researchId ? `/account/outreach/${row.researchId}` : null;
  return [{
    id: row.id, at: new Date(row.at).toISOString(), group: entry.group, text: said.text, detail: said.detail ?? null,
    left: said.left ?? "no", attention: said.attention ?? false, href,
  }];
}
