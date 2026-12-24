import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { seedDraft, seedUser } from "../campaigns/test-fixtures/seed";
import { hashPayload } from "../security/payload-hash";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day);

describe.skipIf(!enabled)("deleting data past its date on PostgreSQL", () => {
  let db: typeof import("../db/client")["db"];
  let pool: typeof import("../db/client")["pool"];
  let schema: typeof import("../db/schema");
  let purge: typeof import("./purge");
  let userId: string;
  const people: string[] = [];

  beforeAll(async () => {
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "4");
    ({ db, pool } = await import("../db/client"));
    schema = await import("../db/schema");
    purge = await import("./purge");
  });
  afterEach(async () => {
    const { eraseUser } = await import("./erase");
    for (const id of people.splice(0)) await eraseUser(db, id);
  });
  afterAll(async () => {
    await pool.end();
    vi.unstubAllEnvs();
  });

  async function campaign(count: number) {
    ({ userId } = await seedUser(db));
    people.push(userId);
    const emails = Array.from({ length: count }, (_, index) => ({ email: `p${index}-${randomUUID().slice(0, 8)}@example.com` }));
    const seeded = await seedDraft(db, userId, emails);
    await db.update(schema.contacts).set({ expiresAt: ago(1) }).where(inArray(schema.contacts.id, seeded.contactIds));
    return { ...seeded, emails: emails.map(({ email }) => email) };
  }
  async function approve(campaignId: string, status: "active" | "completed", expiresAt: Date) {
    const [workflow] = await db.insert(schema.workflows).values({ userId, type: "outreach", status: "running" }).returning();
    const rows = await db.select().from(schema.messages).where(eq(schema.messages.campaignId, campaignId));
    const payload = { emails: rows.map(({ contactId, recipient, subject, body }) => ({ contactId, recipient, sequence: 0, subject, body, delayDays: 0 })) };
    const [approval] = await db.insert(schema.approvals).values({
      workflowId: workflow!.id, userId, actionType: "outreach.campaign.v1", status: "approved", payload, payloadHash: hashPayload(payload), expiresAt,
    }).returning();
    await db.update(schema.campaigns).set({ status, approvalId: approval!.id, workflowId: workflow!.id }).where(eq(schema.campaigns.id, campaignId));
    return approval!.id;
  }
  const contact = async (id: string) => (await db.select().from(schema.contacts).where(eq(schema.contacts.id, id)))[0];
  const everything = async () => JSON.stringify((await db.execute(sql`
    select (select json_agg(c) from contacts c where user_id = ${userId}) as contacts, (select json_agg(a) from approvals a where user_id = ${userId}) as approvals,
      (select json_agg(m) from messages m join campaigns c on c.id = m.campaign_id where c.user_id = ${userId}) as messages`)).rows);

  it("deletes a contact that was never written to, with its checks and unsent draft", async () => {
    const { contactIds: [expired, kept], emails } = await campaign(2);
    await db.update(schema.contacts).set({ expiresAt: new Date(Date.now() + day) }).where(eq(schema.contacts.id, kept!));
    await purge.purgeExpiredData(db);
    expect(await contact(expired!)).toBeUndefined();
    expect(await db.select().from(schema.contactVerifications).where(eq(schema.contactVerifications.contactId, expired!))).toEqual([]);
    expect(await everything()).not.toContain(emails[0]);
    expect((await contact(kept!))?.email).toBe(emails[1]);
  });

  it("keeps that an email was sent but forgets who received it, everywhere", async () => {
    const { campaignId, contactIds: [id], emails: [email] } = await campaign(1);
    await db.update(schema.messages).set({ status: "sent", claimedAt: ago(91), sentAt: ago(91), subject: "A question for Deniz" }).where(eq(schema.messages.campaignId, campaignId));
    const [sent] = await db.select().from(schema.messages).where(eq(schema.messages.campaignId, campaignId));
    await db.insert(schema.auditEvents).values({ userId, eventType: "outreach.message.sent", outcome: "success", metadata: { messageId: sent!.id } });
    await approve(campaignId, "completed", ago(30));
    await purge.purgeExpiredData(db);
    await purge.purgeExpiredData(db);
    expect(await contact(id!)).toMatchObject({ name: "Removed contact", email: null, title: null, sourceUrl: null });
    const [message] = await db.select().from(schema.messages).where(eq(schema.messages.campaignId, campaignId));
    expect(message).toMatchObject({ status: "sent", recipient: "removed" });
    const left = await everything();
    expect(left).not.toContain(email);
    expect(left).not.toContain("Deniz");
    const { readActivity } = await import("./activity");
    expect((await readActivity(db, userId)).items).toMatchObject([{ text: "Sent an email to a removed contact", detail: null, left: "yes" }]);
  });

  it("forgets an address in an approval even when the email was never sent", async () => {
    const { campaignId, contactIds: [expired, kept], emails } = await campaign(2);
    await db.update(schema.contacts).set({ expiresAt: new Date(Date.now() + day) }).where(eq(schema.contacts.id, kept!));
    await db.update(schema.messages).set({ status: "queued" }).where(eq(schema.messages.campaignId, campaignId));
    await approve(campaignId, "active", ago(1));
    await purge.purgeExpiredData(db);
    expect(await contact(expired!)).toBeUndefined();
    const left = await everything();
    expect(left).not.toContain(emails[0]);
    expect((await contact(kept!))?.email).toBe(emails[1]);
  });

  it("clears a removed contact out of the chats and leaves the rest of them", async () => {
    const { campaignId, contactIds: [id], emails: [email] } = await campaign(1);
    const [chat] = await db.insert(schema.conversations).values({ userId, title: "Write to Deniz Example" }).returning();
    const [named, step, other, waiting] = await db.insert(schema.conversationTurns).values([
      { conversationId: chat!.id, position: 0, message: `Add DENIZ EXAMPLE, ${email}`, reply: "Deniz is added.", status: "done" as const },
      { conversationId: chat!.id, position: 1, message: "Who can I write to?", reply: "Their engineering manager.", status: "done" as const },
      { conversationId: chat!.id, position: 2, message: "Find data jobs", reply: "Here are five.", status: "done" as const },
      { conversationId: chat!.id, position: 3, message: "Send it", status: "waiting" as const },
    ]).returning();
    await db.insert(schema.conversationSteps).values([
      { turnId: step!.id, position: 0, callId: "a", tool: "find_contacts", status: "done", label: "Found 1 person", output: { contacts: [{ contact_id: id }] } },
      { turnId: other!.id, position: 0, callId: "a", tool: "search_jobs", status: "done", label: "Found 5 jobs", output: { total: 5 } },
    ]);
    await db.insert(schema.conversationWaits).values({ turnId: waiting!.id, callId: "a", kind: "campaign", recordId: campaignId });
    await db.execute(sql`insert into karera_agent.checkpoints (thread_id, checkpoint_ns, checkpoint_id, checkpoint, metadata)
      values (${waiting!.id}, '', '1', ${JSON.stringify({ text: email })}::jsonb, '{}'::jsonb)`);
    const read = async () => ({
      chat: (await db.select().from(schema.conversations).where(eq(schema.conversations.id, chat!.id)))[0],
      turns: await db.select().from(schema.conversationTurns).where(eq(schema.conversationTurns.conversationId, chat!.id)).orderBy(schema.conversationTurns.position),
      steps: await db.select().from(schema.conversationSteps).where(inArray(schema.conversationSteps.turnId, [named!.id, step!.id, other!.id])),
      waits: await db.select().from(schema.conversationWaits).where(eq(schema.conversationWaits.turnId, waiting!.id)),
      saved: (await db.execute(sql`select checkpoint from karera_agent.checkpoints where thread_id = ${waiting!.id}`)).rows,
    });

    // While an answer is being written, nothing is removed yet.
    await db.update(schema.conversationTurns).set({ status: "running", leaseUntil: new Date(Date.now() + 60_000) }).where(eq(schema.conversationTurns.id, other!.id));
    await purge.purgeExpiredData(db);
    expect((await contact(id!))?.email).toBe(email);
    await db.update(schema.conversationTurns).set({ status: "done", leaseUntil: null }).where(eq(schema.conversationTurns.id, other!.id));

    await purge.purgeExpiredData(db);
    const left = await read();
    expect(JSON.stringify(left).toLowerCase()).not.toMatch(/deniz|engineering manager/);
    expect(JSON.stringify(left)).not.toContain(email);
    expect(JSON.stringify(left)).not.toContain(id);
    expect(left.turns[1]?.message).toBe("Who can I write to?");
    expect(left.turns[2]).toMatchObject({ message: "Find data jobs", reply: "Here are five.", status: "done" });
    expect(left.steps.find(({ turnId }) => turnId === other!.id)).toMatchObject({ label: "Found 5 jobs", output: { total: 5 } });
    expect(left.turns[3]?.status).toBe("stopped");
    expect(left.waits).toMatchObject([{ status: "expired", approvalId: null }]);
    expect(left.saved).toEqual([]);
  });

  it("finds a changed draft and an answer that was cut off, and does not take a short name for a part of another word", async () => {
    const { contactIds: [id] } = await campaign(1);
    const [person] = await db.update(schema.contacts).set({ name: "Ali" }).where(eq(schema.contacts.id, id!)).returning();
    const [research] = await db.insert(schema.companyResearch).values({ userId, companyId: person!.companyId!, website: "https://a.example/", status: "ready" }).returning();
    const [draft] = await db.insert(schema.outreachDrafts).values({ researchId: research!.id, contactId: id!, language: "en", tone: "warm", length: "short", subject: "Hi", body: "Hi" }).returning();
    const [chat] = await db.insert(schema.conversations).values({ userId, title: "Quality jobs" }).returning();
    const [edited, unrelated, cut] = await db.insert(schema.conversationTurns).values([
      { conversationId: chat!.id, position: 0, message: "Make it shorter", reply: "It is shorter now.", status: "done" as const },
      { conversationId: chat!.id, position: 1, message: "Find quality roles", reply: "I found quality roles.", status: "done" as const },
      { conversationId: chat!.id, position: 2, message: "Go on", status: "running" as const, runId: randomUUID(), leaseUntil: ago(1) },
    ]).returning();
    await db.insert(schema.conversationSteps).values({ turnId: edited!.id, position: 0, callId: "a", tool: "edit_draft", status: "done", label: "Changed the email", output: { input: "{}", result: { draft_id: draft!.id, body: "Hi there, a word about your team." } } });
    const saved = (thread: string) => db.execute(sql`insert into karera_agent.checkpoints (thread_id, checkpoint_ns, checkpoint_id, checkpoint, metadata) values (${thread}, '', '1', '{"text": "Hi Ali"}'::jsonb, '{}'::jsonb)`);
    const lost = randomUUID();
    await saved(cut!.id);
    await saved(lost);
    await saved(unrelated!.id);
    await purge.purgeExpiredData(db);
    const turns = await db.select().from(schema.conversationTurns).where(eq(schema.conversationTurns.conversationId, chat!.id)).orderBy(schema.conversationTurns.position);
    expect(turns).toMatchObject([{ reply: "Removed after the storage time ended." }, { message: "Find quality roles", reply: "I found quality roles." }, { status: "stopped" }]);
    expect(JSON.stringify(await db.select().from(schema.conversationSteps).where(eq(schema.conversationSteps.turnId, edited!.id)))).not.toContain("a word about your team");
    expect((await db.execute(sql`select 1 from karera_agent.checkpoints where thread_id in (${cut!.id}, ${lost}, ${unrelated!.id})`)).rows).toEqual([]);
  });

  it("does not touch a running campaign until its approval has run out", async () => {
    const { campaignId, contactIds, emails } = await campaign(2);
    // One person already has the email; the other is still waiting.
    await db.update(schema.messages).set({ status: "queued" }).where(eq(schema.messages.campaignId, campaignId));
    await db.update(schema.messages).set({ status: "sent", claimedAt: ago(1), sentAt: ago(1) }).where(eq(schema.messages.contactId, contactIds[0]!));
    const approvalId = await approve(campaignId, "active", new Date(Date.now() + day));
    await purge.purgeExpiredData(db);
    expect((await contact(contactIds[0]!))?.email).toBe(emails[0]);
    expect((await contact(contactIds[1]!))?.email).toBe(emails[1]);
    const [approval] = await db.select().from(schema.approvals).where(eq(schema.approvals.id, approvalId));
    expect(hashPayload(approval!.payload)).toBe(approval!.payloadHash);

    await db.update(schema.approvals).set({ expiresAt: ago(1) }).where(eq(schema.approvals.id, approvalId));
    await purge.purgeExpiredData(db);
    expect(await contact(contactIds[1]!)).toBeUndefined();
    const left = await everything();
    for (const email of emails) expect(left).not.toContain(email);
  });

  it("clears old history, closed approvals, counters and sessions, and keeps the current ones", async () => {
    ({ userId } = await seedUser(db));
    people.push(userId);
    const [workflow] = await db.insert(schema.workflows).values({ userId, type: "application" }).returning();
    const event = (days: number) => ({ userId, eventType: "research.started", outcome: "success", createdAt: ago(days) });
    await db.insert(schema.auditEvents).values([event(366), event(364)]);
    const approval = (status: "pending" | "rejected" | "approved", expiresAt: Date, updatedAt: Date) =>
      ({ workflowId: workflow!.id, userId, actionType: "test", status, payload: {}, payloadHash: "0", expiresAt, updatedAt });
    const [stale, live, old, recent, unused] = await db.insert(schema.approvals).values([
      approval("pending", ago(1), ago(40)), approval("pending", new Date(Date.now() + day), ago(40)),
      approval("rejected", ago(1), ago(31)), approval("rejected", ago(1), ago(1)),
      // Approved, but nothing refers to it any more, as after an application that turned out to be a repeat.
      approval("approved", ago(31), ago(40)),
    ]).returning({ id: schema.approvals.id });
    const key = "test:" + randomUUID();
    await db.insert(schema.rateLimit).values([
      { id: randomUUID(), key: key + ":old", count: 1, lastRequest: ago(3).getTime() }, { id: randomUUID(), key: key + ":new", count: 1, lastRequest: ago(1).getTime() },
    ]);
    const session = (expiresAt: Date) => ({ id: randomUUID(), token: randomUUID(), userId, expiresAt });
    await db.insert(schema.session).values([session(ago(1)), session(new Date(Date.now() + day))]);

    await purge.purgeExpiredData(db);

    expect(await db.select().from(schema.auditEvents).where(eq(schema.auditEvents.userId, userId))).toHaveLength(1);
    const approvals = await db.select().from(schema.approvals).where(eq(schema.approvals.userId, userId));
    expect(new Map(approvals.map(({ id, status }) => [id, status]))).toEqual(new Map([[stale!.id, "expired"], [live!.id, "pending"], [recent!.id, "rejected"]]));
    expect(approvals.some(({ id }) => id === old!.id || id === unused!.id)).toBe(false);
    expect((await db.select().from(schema.rateLimit).where(sql`${schema.rateLimit.key} like ${key + "%"}`)).map((row) => row.key)).toEqual([key + ":new"]);
    expect(await db.select().from(schema.session).where(eq(schema.session.userId, userId))).toHaveLength(1);
  });
});
