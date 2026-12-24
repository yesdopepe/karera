import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { defaultFollowUps, maxRecipients } from "../campaigns/contract";
import { lockUserCampaigns } from "../campaigns/state";
import type { Database } from "../db/client";
import { auditEvents, campaigns, companyResearch, evidenceChunks, messageClaims, messages, outreachDrafts, sourceSnapshots } from "../db/schema";
import type { Llm } from "../llm/client";
import type { Evidence } from "./claim-check";
import { ownContact } from "./contacts";
import { checkDraft, writeDraft, type DraftContext, type DraftOptions } from "./draft";
import { listFacts, ownsApprovedFacts } from "./facts";
import { ownResearch } from "./research";

export type DraftProblem = "not_found" | "not_ready" | "contact_unusable" | "changed" | "already_saved" | "no_subject" | "facts_changed"
  | "campaign_not_found" | "already_in_campaign" | "campaign_full";
type Result<T> = { ok: true; value: T } | { ok: false; problem: DraftProblem };
const problem = (value: DraftProblem) => ({ ok: false, problem: value }) as const;

export type DraftOwner = { id: string; name: string };

async function draftContext(db: Database, owner: DraftOwner, researchId: string, contactId: string, language: "en" | "tr"): Promise<Result<DraftContext>> {
  const row = await ownResearch(db, owner.id, researchId);
  if (!row) return problem("not_found");
  if (row.research.status !== "ready" || !row.research.companyId || !row.company) return problem("not_ready");
  const contact = await ownContact(db, owner.id, contactId);
  if (!contact || contact.companyId !== row.research.companyId) return problem("not_found");
  if (contact.blocked || contact.verification === "invalid") return problem("contact_unusable");

  const evidence: Evidence[] = row.research.claims.map((claim) => ({ kind: "company", text: claim.quote, evidenceChunkId: claim.evidenceChunkId }));
  const jobPage = row.research.pages.find(({ kind }) => kind === "job");
  if (jobPage) {
    const chunks = await db.select({ id: evidenceChunks.id, text: evidenceChunks.text }).from(evidenceChunks)
      .where(eq(evidenceChunks.sourceSnapshotId, jobPage.snapshotId)).orderBy(evidenceChunks.ordinal).limit(6);
    evidence.push(...chunks.map((chunk) => ({ kind: "company" as const, text: chunk.text, evidenceChunkId: chunk.id, posting: true })));
  }
  const facts = await listFacts(db, owner.id);
  evidence.push(...facts.map((fact) => ({ kind: "candidate" as const, text: fact.fromCv ? `${fact.label}: ${fact.text}` : fact.text, portfolioRecordId: fact.id })));
  return { ok: true, value: {
    company: row.company, roleTitle: row.research.roleTitle, language, evidence, sender: owner.name,
    // A mailbox is not a person, and its printed form is not a name to greet.
    contactName: contact.discoverySource === "company_official" ? null : contact.name,
  } };
}

export async function createDraft(db: Database, llm: Llm, owner: DraftOwner, input: { researchId: string; contactId: string; options: DraftOptions }): Promise<Result<string>> {
  const { researchId, contactId, options } = input;
  const context = await draftContext(db, owner, researchId, contactId, options.language);
  if (!context.ok) return context;
  const checked = await writeDraft(llm, context.value, options);
  const values = { ...options, ...checked, revision: randomUUID(), campaignId: null, updatedAt: new Date() };
  return db.transaction(async (tx) => {
    // The model call took a while. Make sure this is still the person's to write.
    if (!await ownResearch(tx, owner.id, researchId) || !await ownContact(tx, owner.id, contactId, { lock: true })) return problem("not_found");
    const [draft] = await tx.insert(outreachDrafts).values({ researchId, contactId, ...values })
      .onConflictDoUpdate({ target: [outreachDrafts.researchId, outreachDrafts.contactId], set: values }).returning({ id: outreachDrafts.id });
    if (!draft) throw new Error("Draft was not saved");
    return { ok: true, value: draft.id } as const;
  });
}

const ownDraft = (db: Pick<Database, "select">, userId: string, draftId: string) =>
  db.select({ draft: outreachDrafts, companyId: companyResearch.companyId }).from(outreachDrafts)
    .innerJoin(companyResearch, eq(companyResearch.id, outreachDrafts.researchId))
    .where(and(eq(outreachDrafts.id, draftId), eq(companyResearch.userId, userId)));

/** Every edit is checked again from the start. Old support is never carried over. */
export async function editDraft(db: Database, llm: Llm, owner: DraftOwner, input: { draftId: string; revision: string; subject: string; body: string }): Promise<Result<{ removed: number }>> {
  const [row] = await ownDraft(db, owner.id, input.draftId);
  if (!row) return problem("not_found");
  if (row.draft.revision !== input.revision) return problem("changed");
  if (row.draft.campaignId) return problem("already_saved");
  const context = await draftContext(db, owner, row.draft.researchId, row.draft.contactId, row.draft.language);
  if (!context.ok) return context;
  const checked = await checkDraft(llm, context.value, input);
  if (!checked.subject || !checked.body) return problem("no_subject");
  const [saved] = await db.update(outreachDrafts).set({ ...checked, revision: randomUUID(), updatedAt: new Date() })
    .where(and(eq(outreachDrafts.id, input.draftId), eq(outreachDrafts.revision, input.revision), isNull(outreachDrafts.campaignId)))
    .returning({ id: outreachDrafts.id });
  if (saved) return { ok: true, value: { removed: checked.removed.length } };
  // Another tab won while the sentences were checked. Say which way.
  const [now] = await ownDraft(db, owner.id, input.draftId);
  return problem(now?.draft.campaignId && now.draft.revision === input.revision ? "already_saved" : "changed");
}

/**
 * Hands a checked draft to a campaign draft. Nothing is approved or sent here:
 * the campaign page owns both. Evidence, ownership and the recipient are read
 * again under a lock, because the draft may be days old.
 */
export async function saveToCampaign(db: Database, userId: string, input: {
  draftId: string; revision: string; campaign: { id: string } | { name: string };
}): Promise<Result<{ campaignId: string }>> {
  return db.transaction(async (tx) => {
    await lockUserCampaigns(tx, userId);
    const [row] = await ownDraft(tx, userId, input.draftId).for("update", { of: outreachDrafts });
    if (!row) return problem("not_found");
    const { draft } = row;
    if (draft.revision !== input.revision) return problem("changed");
    if (draft.campaignId) return problem("already_saved");
    const contact = await ownContact(tx, userId, draft.contactId, { lock: true });
    if (!contact) return problem("not_found");
    if (contact.blocked || contact.verification === "invalid") return problem("contact_unusable");

    // Two quotes may come from one passage; the campaign needs it once per sentence.
    const support = draft.sentences.map(({ text, sources }) => ({
      text,
      chunks: [...new Set(sources.flatMap((source) => source.kind === "company" ? [source.evidenceChunkId] : []))],
      facts: [...new Set(sources.flatMap((source) => source.kind === "candidate" ? [source.portfolioRecordId] : []))],
    }));
    const chunkIds = [...new Set(support.flatMap((sentence) => sentence.chunks))];
    const factIds = [...new Set(support.flatMap((sentence) => sentence.facts))];
    const chunks = chunkIds.length ? await tx.select({ id: evidenceChunks.id }).from(evidenceChunks)
      .innerJoin(sourceSnapshots, eq(sourceSnapshots.id, evidenceChunks.sourceSnapshotId))
      .where(and(inArray(evidenceChunks.id, chunkIds), inArray(sourceSnapshots.type, ["company_official", "job_board"])))
      .for("share", { of: evidenceChunks }) : [];
    if (chunks.length !== chunkIds.length || !await ownsApprovedFacts(tx, userId, factIds)) return problem("facts_changed");

    let campaignId: string;
    if ("id" in input.campaign) {
      const [campaign] = await tx.select({ id: campaigns.id, status: campaigns.status }).from(campaigns)
        .where(and(eq(campaigns.id, input.campaign.id), eq(campaigns.userId, userId))).for("update");
      // Only a draft may grow: later states are covered by an approval.
      if (campaign?.status !== "draft") return problem("campaign_not_found");
      campaignId = campaign.id;
      const people = await tx.select({ recipient: messages.recipient }).from(messages)
        .where(and(eq(messages.campaignId, campaignId), eq(messages.kind, "initial")));
      if (people.some(({ recipient }) => recipient.toLowerCase() === contact.email.toLowerCase())) return problem("already_in_campaign");
      if (people.length >= maxRecipients) return problem("campaign_full");
      await tx.update(campaigns).set({ updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
    } else {
      const [campaign] = await tx.insert(campaigns).values({
        userId, name: input.campaign.name, status: "draft", followUpConfig: { steps: [defaultFollowUps[draft.language]], startAt: null },
      }).returning({ id: campaigns.id });
      if (!campaign) throw new Error("Campaign was not saved");
      campaignId = campaign.id;
    }

    const [message] = await tx.insert(messages).values({
      campaignId, contactId: contact.id, kind: "initial", sequence: 0, status: "draft", recipient: contact.email,
      subject: draft.subject, body: draft.body, idempotencyKey: `campaign:${campaignId}:${contact.id}:0`,
    }).returning({ id: messages.id });
    if (!message) throw new Error("Message was not saved");
    const claims = support.flatMap((sentence) => [
      ...sentence.chunks.map((evidenceChunkId) => ({ messageId: message.id, claimText: sentence.text, evidenceChunkId })),
      ...sentence.facts.map((portfolioRecordId) => ({ messageId: message.id, claimText: sentence.text, portfolioRecordId })),
    ]);
    if (claims.length) await tx.insert(messageClaims).values(claims);
    await tx.update(outreachDrafts).set({ campaignId, updatedAt: new Date() }).where(eq(outreachDrafts.id, draft.id));
    await tx.insert(auditEvents).values({
      userId, eventType: "outreach.draft.added_to_campaign", outcome: "success", metadata: { campaignId, messageId: message.id, claims: claims.length },
    });
    return { ok: true, value: { campaignId } } as const;
  });
}
