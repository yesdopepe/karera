import { randomUUID } from "node:crypto";
import { symmetricEncrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";

import type { Database } from "../../db/client";
import {
  account, campaigns, companies, contacts, contactVerifications, evidenceChunks, gmailConnections, messageClaims, messages, sourceSnapshots, user,
} from "../../db/schema";
import { gmailScopes } from "../../mail/rules";
import type { FakeGoogle } from "./fake-google";

/** Synthetic records in the shape the research step leaves behind. */
export async function seedUser(db: Database, label = "Synthetic Candidate") {
  const id = randomUUID();
  await db.insert(user).values({ id, name: label, email: id + "@example.invalid" });
  await db.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: "not-a-password" });
  return { userId: id, userName: label, requestId: randomUUID() };
}

export async function seedGmail(db: Database, google: FakeGoogle, userId: string, secret: string, email = userId.slice(0, 8) + ".sender@example.com") {
  const linked = google.addAccount(email);
  const rowId = randomUUID();
  await db.insert(account).values({
    id: rowId, accountId: linked.sub, providerId: "google", userId, scope: Object.values(gmailScopes).join(","),
    accessToken: await symmetricEncrypt({ key: secret, data: google.issueToken(email) }), accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
    refreshToken: await symmetricEncrypt({ key: secret, data: linked.refreshToken }),
  });
  await db.insert(gmailConnections).values({ userId, accountRowId: rowId, email });
  return { email, rowId, refreshToken: linked.refreshToken };
}

export async function seedDraft(db: Database, userId: string, people: { email: string; name?: string; status?: "verified" | "risky" | "unverified" }[], settings: Partial<typeof campaigns.$inferInsert> = {}) {
  const domain = randomUUID().slice(0, 8) + ".example.com";
  const [company] = await db.insert(companies).values({ name: "Example Robotics", normalizedDomain: domain, websiteUrl: "https://" + domain }).returning();
  const url = `https://${domain}/engineering`;
  const quote = "We build our scheduling service in TypeScript and PostgreSQL.";
  const [snapshot] = await db.insert(sourceSnapshots).values({
    companyId: company!.id, type: "company_official", url, title: "Engineering at Example Robotics", contentHash: randomUUID(), content: quote,
  }).returning();
  const [chunk] = await db.insert(evidenceChunks).values({ sourceSnapshotId: snapshot!.id, ordinal: 0, text: quote, contentHash: randomUUID() }).returning();
  const [campaign] = await db.insert(campaigns).values({
    userId, name: "Example Robotics", followUpEnabled: false, ...settings,
  }).returning();
  const claim = "Your engineering page says you build your scheduling service in TypeScript and PostgreSQL.";
  const contactIds: string[] = [];
  for (const [index, person] of people.entries()) {
    const [contact] = await db.insert(contacts).values({
      userId, companyId: company!.id, name: person.name ?? "Deniz Example", title: "Engineering manager", email: person.email,
      discoverySource: "company page", sourceUrl: url + "/team",
    }).returning();
    contactIds.push(contact!.id);
    await db.insert(contactVerifications).values({ contactId: contact!.id, provider: "hunter", status: person.status ?? "verified", confidence: "0.9700" });
    const [message] = await db.insert(messages).values({
      campaignId: campaign!.id, contactId: contact!.id, kind: "initial", recipient: person.email, subject: "Backend role at Example Robotics",
      body: `Hello ${person.name ?? "Deniz"},\n\n${claim} I built a job queue with the same tools at university. Could I ask you two questions about the team?\n\nKind regards,\nSynthetic Candidate`,
      idempotencyKey: randomUUID(), createdAt: new Date(Date.now() + index),
    }).returning();
    await db.insert(messageClaims).values({ messageId: message!.id, claimText: claim, evidenceChunkId: chunk!.id });
  }
  return { campaignId: campaign!.id, contactIds, companyId: company!.id };
}

export async function campaignRows(db: Database, campaignId: string) {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
  const rows = await db.select().from(messages).where(eq(messages.campaignId, campaignId)).orderBy(messages.recipient, messages.sequence);
  return { campaign: campaign!, rows };
}
