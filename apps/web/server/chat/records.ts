import { sql } from "drizzle-orm";
import { z } from "zod";

import { missingAnswers } from "../applications/answers";
import { readPrepared, readReason, readSnapshot } from "../applications/record";
import type { ApplicationStatus } from "../applications/store";
import { settleInterrupted } from "../applications/store";
import { readFollowUpConfig } from "../campaigns/contract";
import type { Database } from "../db/client";
import type { ApplicationRecord, CampaignRecord, ChatRecords, ChatTurn, ResearchRecord } from "./contract";

const uuids = (ids: Iterable<string>) => sql`${sql.param([...new Set(ids)])}::uuid[]`;
const iso = (value: string | Date) => new Date(value).toISOString();

export async function readApplications(db: Database, userId: string, ids: string[]): Promise<ApplicationRecord[]> {
  if (!ids.length) return [];
  await settleInterrupted(db, userId);
  const { rows } = await db.execute<{ id: string; status: ApplicationStatus; provider: "greenhouse" | "lever"; form_snapshot: unknown; mapped_fields: unknown; handoff_reason: string | null }>(sql`
    select id, status, provider, form_snapshot, mapped_fields, handoff_reason from applications where user_id = ${userId} and id = any(${uuids(ids)})`);
  return rows.map((row) => {
    const snapshot = readSnapshot(row.form_snapshot);
    return {
      id: row.id, company: snapshot?.company ?? "", title: snapshot?.title ?? "Application", status: row.status, provider: row.provider,
      reason: readReason(row.handoff_reason), missing: snapshot ? missingAnswers(snapshot.fields, readPrepared(row.mapped_fields).answers).length : 0,
    };
  });
}

type CampaignRow = Omit<CampaignRecord, "stopReason" | "followUps" | "firstRecipient" | "replies"> & {
  stop_reason: string | null; follow_up_enabled: boolean; follow_up_config: unknown; follow_ups: number; first_recipient: string | null; replies: { name: string; at: string }[] | null;
};
export async function readCampaigns(db: Database, userId: string, ids: string[]): Promise<CampaignRecord[]> {
  if (!ids.length) return [];
  const { rows } = await db.execute<CampaignRow>(sql`
    select c.id, c.name, c.status, c.stop_reason, c.follow_up_enabled, c.follow_up_config,
      count(distinct m.contact_id)::int as people, (count(*) filter (where m.sequence > 0))::int as follow_ups,
      (count(*) filter (where m.status = 'sent'))::int as sent, (count(*) filter (where m.status in ('queued', 'sending')))::int as waiting,
      (count(*) filter (where m.status = 'outcome_unknown'))::int as unknown, count(m.replied_at)::int as replied, count(m.bounced_at)::int as bounced,
      (array_agg(p.name order by m.created_at, m.id))[1] as first_recipient,
      jsonb_agg(jsonb_build_object('name', p.name, 'at', m.replied_at) order by m.replied_at) filter (where m.replied_at is not null) as replies
    from campaigns c join messages m on m.campaign_id = c.id join contacts p on p.id = m.contact_id
    where c.user_id = ${userId} and c.id = any(${uuids(ids)}) group by c.id`);
  return rows.map((row) => {
    const draft = row.status === "draft" || row.status === "waiting_approval";
    return {
      id: row.id, name: row.name, status: row.status, stopReason: row.stop_reason, people: row.people,
      // Follow-ups become rows of their own only when the campaign is approved.
      followUps: draft ? row.follow_up_enabled ? row.people * readFollowUpConfig(row.follow_up_config).steps.length : 0 : row.follow_ups,
      sent: row.sent, waiting: row.waiting, unknown: row.unknown, replied: row.replied, bounced: row.bounced, firstRecipient: row.first_recipient,
      replies: (row.replies ?? []).map(({ name, at }) => ({ name, at: iso(at) })),
    };
  });
}

const claims = z.array(z.object({ text: z.string(), url: z.string() })).catch([]);
type ResearchRow = {
  id: string; website: string; company: string | null; role_title: string | null; status: string; problem: string | null; stale: boolean;
  claims: unknown; pages: number; contacts: number; drafts: ResearchRecord["drafts"] | null;
};
export async function readResearch(db: Database, userId: string, ids: string[]): Promise<ResearchRecord[]> {
  if (!ids.length) return [];
  const { rows } = await db.execute<ResearchRow>(sql`
    select r.id, r.website, c.name as company, r.role_title, r.status, r.problem, r.claims, jsonb_array_length(r.pages) as pages,
      r.status in ('queued', 'reading', 'checking') and r.updated_at < now() - interval '6 minutes' as stale,
      (select count(*)::int from contacts p where p.company_id = r.company_id and p.user_id = ${userId} and (p.expires_at is null or p.expires_at > now())) as contacts,
      (select jsonb_agg(jsonb_build_object('id', d.id, 'subject', d.subject, 'contact', p.name, 'campaignId', d.campaign_id) order by d.updated_at desc)
        from outreach_drafts d join contacts p on p.id = d.contact_id where d.research_id = r.id) as drafts
    from company_research r left join companies c on c.id = r.company_id where r.user_id = ${userId} and r.id = any(${uuids(ids)})`);
  return rows.map((row) => {
    const facts = claims.parse(row.claims);
    return {
      id: row.id, company: row.company ?? new URL(row.website).hostname.replace(/^www\./, ""), website: row.website, roleTitle: row.role_title,
      status: row.stale || row.status === "failed" ? "failed" : row.status === "ready" ? "ready" : row.status === "queued" ? "queued" : "reading",
      problem: row.stale ? "stopped" : row.problem, facts: facts.slice(0, 5), factCount: facts.length, pages: row.pages, contacts: row.contacts, drafts: row.drafts ?? [],
    };
  });
}

const byId = <T extends { id: string }>(rows: T[]): Record<string, T> => Object.fromEntries(rows.map((row) => [row.id, row]));

/** The current state of everything the cards in these turns point at. One query per kind, only for this person. */
export async function readRecords(db: Database, userId: string, turns: ChatTurn[]): Promise<ChatRecords> {
  const wanted = { application: new Set<string>(), campaign: new Set<string>(), research: new Set<string>() };
  for (const turn of turns) {
    if (turn.wait) wanted[turn.wait.kind].add(turn.wait.recordId);
    for (const { card } of turn.steps) {
      if (card?.type === "application" || card?.type === "campaign" || card?.type === "research") wanted[card.type].add(card.id);
      if (card?.type === "attention") for (const item of card.items) wanted[item.kind].add(item.id);
    }
  }
  return {
    applications: byId(await readApplications(db, userId, [...wanted.application])),
    campaigns: byId(await readCampaigns(db, userId, [...wanted.campaign])),
    research: byId(await readResearch(db, userId, [...wanted.research])),
  };
}
