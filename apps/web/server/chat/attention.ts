import { sql } from "drizzle-orm";

import type { Database } from "../db/client";
import type { Attention, AttentionItem } from "./contract";

type Row = { kind: "application" | "campaign"; id: string; title: string | null; company: string | null; state: string; people: number; unknown: number };

const details: Record<string, string> = {
  ready_for_preview: "Ready for you to check. Nothing has been sent.",
  needs_user: "Needs an answer or a step from you.",
  outcome_unknown: "Karera could not confirm the result.",
  draft: "Ready for you to review. Nothing has been sent.",
  paused: "Stopped until you take a look.",
};

/** Every record that waits for this person now. The orange dots, the status tool and the start page all use it. */
export async function readAttention(db: Pick<Database, "execute">, userId: string, limit = 30): Promise<AttentionItem[]> {
  const { rows } = await db.execute<Row>(sql`
    select * from (
      select 'application' as kind, a.id, a.form_snapshot ->> 'title' as title, a.form_snapshot ->> 'company' as company, a.status::text as state,
        0 as people, 0 as unknown, a.updated_at
      from applications a where a.user_id = ${userId} and a.status in ('ready_for_preview', 'needs_user', 'outcome_unknown')
      union all
      select 'campaign', c.id, c.name, null, c.status::text, count(distinct m.contact_id)::int,
        (count(*) filter (where m.status = 'outcome_unknown'))::int, c.updated_at
      from campaigns c join messages m on m.campaign_id = c.id where c.user_id = ${userId}
      group by c.id
      having c.status in ('draft', 'waiting_approval') or (c.status = 'paused' and c.stop_reason is distinct from 'user')
        or count(*) filter (where m.status = 'outcome_unknown') > 0
    ) waiting order by updated_at desc, id desc limit ${limit}`);
  return rows.map((row) => ({
    kind: row.kind, id: row.id,
    title: row.kind === "application" ? [row.title ?? "Application", row.company].filter(Boolean).join(", ") : row.title ?? "Campaign",
    detail: row.unknown > 0 ? "Karera could not confirm that an email was sent." : details[row.state === "waiting_approval" ? "draft" : row.state] ?? "Needs a look from you.",
  }));
}

export const countAttention = (items: readonly AttentionItem[]): Attention => ({
  applications: items.filter(({ kind }) => kind === "application").length,
  campaigns: items.filter(({ kind }) => kind === "campaign").length,
});
