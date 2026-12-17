import { randomUUID } from "node:crypto";

import { and, desc, eq, sql } from "drizzle-orm";

import { db } from "../db/client";
import { campaigns } from "../db/schema";
import { campaignPlanWrite, type CampaignPlan, type CampaignPlanWrite } from "./campaign-plan-contract";

const marker = "campaign-plan/v1";
const columns = { id: campaigns.id, name: campaigns.name, config: campaigns.followUpConfig };
type Candidate = { id: string; name: string; config: Record<string, unknown> };

function filter(ownerId: string, id?: string) {
  return and(
    eq(campaigns.userId, ownerId), eq(campaigns.status, "draft"), eq(campaigns.followUpEnabled, false),
    sql`${campaigns.followUpConfig}->>'kind' = ${marker}`,
    id ? eq(campaigns.id, id) : undefined,
  );
}

function present(row: Candidate): CampaignPlan | null {
  const value = campaignPlanWrite.safeParse({
    id: row.id, revision: row.config.revision, plan: { name: row.name, audience: row.config.audience, days: row.config.days },
  });
  const revision = value.success ? value.data.revision : null;
  return value.success && revision ? { id: row.id, revision, ...value.data.plan } : null;
}

export async function listCampaignPlans(ownerId: string) {
  const rows = await db.select(columns).from(campaigns).where(filter(ownerId))
    .orderBy(desc(campaigns.updatedAt), desc(campaigns.id)).limit(8);
  return rows.flatMap((row) => {
    const draft = present(row);
    return draft ? [draft] : [];
  });
}

export async function readCampaignPlan(ownerId: string, id: string) {
  const [row] = await db.select(columns).from(campaigns).where(filter(ownerId, id)).limit(1);
  return row ? present(row) : null;
}

export async function writeCampaignPlan(ownerId: string, input: CampaignPlanWrite): Promise<CampaignPlan | null> {
  const { id, revision, plan } = input;
  // Follow-up preferences are planning notes, never scheduler configuration.
  const next = { name: plan.name, followUpConfig: { kind: marker, revision: randomUUID(), audience: plan.audience, days: plan.days } };
  const [saved] = revision
    ? await db.update(campaigns).set({ ...next, updatedAt: new Date() })
      .where(and(filter(ownerId, id), sql`${campaigns.followUpConfig}->>'revision' = ${revision}`)).returning(columns)
    : await db.insert(campaigns).values({
        ...next, id, userId: ownerId, status: "draft", followUpEnabled: false,
      }).onConflictDoNothing({ target: campaigns.id }).returning(columns);
  if (saved) return present(saved);
  // Retrying the same write after a dropped response is safe. A changed value
  // or row owned by another account never returns a peer's draft.
  const [existing] = await db.select(columns).from(campaigns).where(filter(ownerId, id)).limit(1);
  const current = existing && present(existing);
  return current && current.name === plan.name && current.audience === plan.audience &&
    current.days.length === plan.days.length && current.days.every((day, i) => day === plan.days[i]) ? current : null;
}
