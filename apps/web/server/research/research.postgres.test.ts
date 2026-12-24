import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { TRPCContext } from "../trpc/context";
import { createHunter } from "./hunter";
import { agreeWithAll, fakeLlm, items } from "./test-fixtures/fake-llm";
import { fakeSite, html, type FakePage } from "./test-fixtures/fake-site";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const fact = "We build robot arms for bakeries in Izmir.";
const letter = "You build robot arms for bakeries. Could we talk?";

/** Finds the facts, writes the letter and approves only sentences about bakeries or a job queue. */
const model = (letterText = letter) => fakeLlm(({ schema, data }) => {
  if (schema === "company_claims") {
    return { claims: items(data.chunks).flatMap(({ id, text }) => text?.includes(fact) ? [{ chunk: id, quote: fact, claim: "Example Robotics builds robot arms for bakeries in Izmir." }] : []) };
  }
  if (schema === "claim_support") return agreeWithAll(data);
  if (schema === "outreach_email") return { subject: "A question about your team", paragraphs: [letterText] };
  const evidence = items(data.evidence);
  return { results: items(data.sentences).map(({ id, text }) => {
    const source = text?.includes("bakeries") ? evidence.find((item) => item.text?.includes("bakeries")) : text?.includes("job queue") ? evidence.find((item) => item.text?.includes("job queue")) : null;
    return { id, verdict: source ? "supported" : text?.includes("market leader") ? "unsupported" : "no_fact", evidence: source ? [source.id] : [] };
  }) };
});

describe.skipIf(!enabled)("company research on PostgreSQL", () => {
  let db: typeof import("../db/client")["db"];
  let pool: typeof import("../db/client")["pool"];
  let schema: typeof import("../db/schema");
  let research: typeof import("./research");
  let runner: typeof import("./run");
  let contacts: typeof import("./contacts");
  let drafts: typeof import("./drafts");
  let facts: typeof import("./facts");
  let router: typeof import("../trpc/routers/outreach")["outreachRouter"];
  let owner: { id: string; name: string };
  let peer: { id: string; name: string };
  let host: string;
  const people: string[] = [];

  async function person() {
    const id = randomUUID();
    await db.insert(schema.user).values({ id, name: "Synthetic Candidate", email: id + "@example.invalid" });
    people.push(id);
    return { id, name: "Synthetic Candidate" };
  }
  const caller = (who: { id: string; name: string }) =>
    router.createCaller({ db, requestId: randomUUID(), session: { user: who } } as unknown as TRPCContext);
  const start = async (who = owner, input: object = {}) => {
    const result = await research.startResearch(db, who.id, { website: host, ...input }, () => Promise.resolve());
    if (!result.ok) throw new Error(result.problem);
    return result.researchId;
  };
  const pages = (extra: Record<string, FakePage> = {}): Record<string, FakePage> => ({
    [`https://${host}/`]: html(`<main><p>${fact}</p></main><footer>jobs@${host}</footer>`), ...extra,
  });
  async function ready(who = owner, input: object = {}) {
    const id = await start(who, input);
    await runner.runResearch(db, id, { fetcher: fakeSite(pages()).fetcher, llm: model().llm, pauseMs: 0 });
    const view = await research.viewResearch(db, who.id, id);
    if (!view) throw new Error("Research is missing");
    return view;
  }
  async function drafted(who = owner, text?: string) {
    const view = await ready(who);
    const contactId = view.contacts[0]!.id;
    const result = await drafts.createDraft(db, model(text).llm, who, { researchId: view.id, contactId, options: { language: "en", tone: "direct", length: "short" } });
    if (!result.ok) throw new Error(result.problem);
    const [draft] = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.id, result.value));
    return { view, contactId, draft: draft! };
  }

  beforeAll(async () => {
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "8");
    vi.stubEnv("KARERA_HUNTER_API_KEY", "");
    vi.stubEnv("KARERA_ASSISTANT_TOGETHER_API_KEY", "");
    ({ db, pool } = await import("../db/client"));
    schema = await import("../db/schema");
    research = await import("./research");
    runner = await import("./run");
    contacts = await import("./contacts");
    drafts = await import("./drafts");
    facts = await import("./facts");
    ({ outreachRouter: router } = await import("../trpc/routers/outreach"));
  }, 60_000);
  beforeEach(async () => {
    owner = await person();
    peer = await person();
    host = "r" + randomUUID().slice(0, 8) + ".example.com";
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    if (!pool) return;
    for (const id of people) await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  });

  it("stores the page, its passages, a checked fact and the printed address", async () => {
    const view = await ready();
    expect(view).toMatchObject({ status: "ready", problem: null, claims: [{ quote: fact }], contacts: [{ email: "jobs@" + host, verification: "verified", verifiedBy: "company_official" }] });
    const [stored] = await db.select().from(schema.evidenceChunks).innerJoin(schema.sourceSnapshots, eq(schema.sourceSnapshots.id, schema.evidenceChunks.sourceSnapshotId))
      .where(eq(schema.evidenceChunks.id, view.claims[0]!.evidenceChunkId));
    expect(stored).toMatchObject({ evidence_chunks: { text: fact }, source_snapshots: { url: `https://${host}/`, type: "company_official" } });
    expect(stored?.source_snapshots.contentHash).toMatch(/^[a-f0-9]{64}$/);
    const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, view.contacts[0]!.id));
    const days = (contact!.expiresAt!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThan(90.1);
  });

  it("keeps research, contacts and drafts private to their owner", async () => {
    const { view, contactId, draft } = await drafted();
    const other = caller(peer);
    const target = { researchId: view.id };
    const refused = [
      other.get(target), other.remove(target), other.findContacts(target), other.addContact({ ...target, email: "a@" + host, name: "A" }),
      other.verifyContact({ ...target, contactId }), other.addFact({ ...target, text: "I built a job queue." }),
      other.createDraft({ ...target, contactId, options: { language: "en", tone: "direct", length: "short" } }),
      other.saveDraft({ ...target, draftId: draft.id, revision: draft.revision, campaign: { name: "Mine" } }),
      other.updateDraft({ ...target, draftId: draft.id, revision: draft.revision, subject: "x", body: "y" }),
    ];
    for (const attempt of await Promise.allSettled(refused)) expect(attempt).toMatchObject({ status: "rejected", reason: { code: "NOT_FOUND" } });
    expect(await other.list()).toEqual([]);
    expect(await other.pending()).toEqual({ items: [], hasMore: false });
    expect(await caller(owner).pending()).toEqual({ items: [{ researchId: view.id, title: draft.subject }], hasMore: false });
    // The same company researched by someone else shows none of the owner's contacts.
    const added = await caller(owner).addContact({ ...target, email: "deniz@" + host, name: "Deniz Example" });
    expect(added.contacts).toHaveLength(2);
    expect((await ready(peer)).contacts.map(({ email }) => email)).toEqual(["jobs@" + host]);
  });
  it.each([["en", "Hello,"], ["tr", "Merhaba,"]] as const)("starts a campaign from the page with a reminder in the language of the email: %s", async (language, greeting) => {
    const { view, draft } = await drafted();
    await db.update(schema.outreachDrafts).set({ language }).where(eq(schema.outreachDrafts.id, draft.id));
    const { campaignId } = await caller(owner).saveDraft({ researchId: view.id, draftId: draft.id, revision: draft.revision, campaign: { name: "From the page" } });
    const [campaign] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
    expect(campaign).toMatchObject({ followUpEnabled: true, followUpConfig: { steps: [{ delayDays: 5, body: expect.stringMatching(new RegExp("^" + greeting)) as string }] } });
  });
  it("requires a session", async () => {
    await expect(router.createCaller({ db, requestId: "x", session: null } as unknown as TRPCContext).list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("opens one reading for a double click and enforces the daily limit", async () => {
    const send = vi.fn(() => Promise.resolve());
    const twice = await Promise.all([1, 2].map(() => research.startResearch(db, owner.id, { website: host }, send)));
    expect(twice[0]).toEqual(twice[1]);
    expect(send).toHaveBeenCalledTimes(1);
    for (let index = 1; index < 15; index += 1) await start(owner, { website: `n${index}.${host}` });
    expect(await research.startResearch(db, owner.id, { website: "last." + host }, send)).toEqual({ ok: false, problem: "limit_reached" });
    expect(await research.startResearch(db, peer.id, { website: host }, send)).toMatchObject({ ok: true });
  });
  it("saves nothing when the work cannot be queued", async () => {
    await expect(research.startResearch(db, owner.id, { website: host }, () => Promise.reject(new Error("queue is down")))).rejects.toThrow();
    expect(await research.listResearch(db, owner.id)).toEqual([]);
  });

  it("runs a reading once, even when it is delivered twice", async () => {
    const id = await start();
    const site = fakeSite(pages());
    await Promise.all([1, 2].map(() => runner.runResearch(db, id, { fetcher: site.fetcher, llm: model().llm, pauseMs: 0 })));
    expect(site.requested.filter((url) => url === `https://${host}/`)).toHaveLength(1);
  });
  it("keeps pages and contacts when the model fails, and says so", async () => {
    const id = await start();
    await runner.runResearch(db, id, { fetcher: fakeSite(pages()).fetcher, llm: fakeLlm(() => undefined).llm, pauseMs: 0 });
    expect(await research.viewResearch(db, owner.id, id)).toMatchObject({ status: "ready", problem: "claims_unavailable", claims: [], contacts: [{ email: "jobs@" + host }] });
  });
  it("records a refusal by the site and a reading that never finished", async () => {
    const id = await start();
    await runner.runResearch(db, id, { fetcher: fakeSite({ [`https://${host}/`]: { status: 403 } }).fetcher, llm: model().llm, pauseMs: 0 });
    expect(await research.viewResearch(db, owner.id, id)).toMatchObject({ status: "failed", problem: "blocked_by_site" });
    const stuck = await start();
    await db.update(schema.companyResearch).set({ status: "reading", updatedAt: new Date(Date.now() - 10 * 60_000) }).where(eq(schema.companyResearch.id, stuck));
    expect(await research.viewResearch(db, owner.id, stuck)).toMatchObject({ status: "failed", problem: "stopped" });
  });
  it("stops quietly when the research is deleted while pages are read", async () => {
    const id = await start();
    const site = fakeSite(pages());
    await runner.runResearch(db, id, { llm: model().llm, pauseMs: 0, fetcher: async (url, options) => {
      const document = await site.fetcher(url, options);
      if (!url.endsWith("robots.txt")) await research.removeResearch(db, owner.id, id);
      return document;
    } });
    expect(await research.viewResearch(db, owner.id, id)).toBeNull();
  });

  describe("contacts", () => {
    const hunterReply = (status: number, result = "valid") => {
      const send = vi.fn<typeof fetch>(() => Promise.resolve(status === 200 ? Response.json({ data: { status: result, score: 90 } }) : new Response(null, { status })));
      return { send, hunter: createHunter({ env: { KARERA_HUNTER_API_KEY: "test-only" }, claim: () => Promise.resolve(true), send }) };
    };
    const typed = async (email = "deniz@" + host) => {
      const view = await ready();
      const next = await caller(owner).addContact({ researchId: view.id, email, name: "Deniz Example", title: "Recruiter" });
      return { view: next, contact: next.contacts.find((item) => item.email === email)! };
    };

    it("leaves a typed address unverified until a check says valid", async () => {
      const { view, contact } = await typed();
      expect(contact).toMatchObject({ verification: "unverified", verifiedBy: null, source: "user" });
      expect(await contacts.verifyContact(db, hunterReply(200, "accept_all").hunter, owner.id, contact.id)).toBe("risky");
      expect(await contacts.verifyContact(db, hunterReply(200).hunter, owner.id, contact.id)).toBe("verified");
      const again = hunterReply(200);
      await contacts.verifyContact(db, again.hunter, owner.id, contact.id);
      expect(again.send).not.toHaveBeenCalled();
      // Typing it again does not undo the check.
      const typedAgain = await caller(owner).addContact({ researchId: view.id, email: contact.email, name: "Someone" });
      expect(typedAgain.contacts.find(({ id }) => id === contact.id)).toMatchObject({ verification: "verified", verifiedBy: "hunter" });
    });
    it("accepts a personal address only while it is on this server's test list", async () => {
      const mine = "test.inbox@gmail.com";
      const view = await ready();
      const add = () => caller(owner).addContact({ researchId: view.id, email: "Test.Inbox@gmail.com", name: "Test inbox" });
      vi.stubEnv("DEMO_ALLOWED_RECIPIENTS", mine);
      vi.stubEnv("KARERA_DELIVERY_MODE", "live");
      await expect(add()).rejects.toMatchObject({ code: "BAD_REQUEST" });
      vi.stubEnv("KARERA_DELIVERY_MODE", "allowlist");
      expect((await add()).contacts.find(({ email }) => email === mine)).toMatchObject({ verification: "verified", verifiedBy: "test_address" });
      await expect(caller(owner).addContact({ researchId: view.id, email: "someone.else@gmail.com", name: "Someone" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      vi.unstubAllEnvs();
    });
    it("refuses personal mail addresses", async () => {
      const view = await ready();
      await expect(caller(owner).addContact({ researchId: view.id, email: "deniz@gmail.com", name: "Deniz" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
    it("deletes the address of someone who opted out at the provider", async () => {
      const { view, contact } = await typed();
      expect(await contacts.verifyContact(db, hunterReply(451).hunter, owner.id, contact.id)).toBe("removed");
      expect((await research.viewResearch(db, owner.id, view.id))?.contacts.some(({ id }) => id === contact.id)).toBe(false);
    });
    it("hides expired contacts and marks blocked ones", async () => {
      const { view, contact } = await typed();
      await db.insert(schema.suppressions).values({ userId: owner.id, email: contact.email, reason: "opted_out" });
      expect((await research.viewResearch(db, owner.id, view.id))?.contacts.at(-1)).toMatchObject({ id: contact.id, blocked: true });
      await db.update(schema.contacts).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(schema.contacts.id, contact.id));
      expect((await research.viewResearch(db, owner.id, view.id))?.contacts.some(({ id }) => id === contact.id)).toBe(false);
      expect(await contacts.verifyContact(db, hunterReply(200).hunter, owner.id, contact.id)).toBeNull();
    });
    it("limits the people of each company on its own", async () => {
      const [large, small] = await db.insert(schema.companies).values(["large-", "small-"].map((name) => ({ name, normalizedDomain: name + host, websiteUrl: `https://${name}${host}/` }))).returning();
      const person = (companyId: string, email: string) => ({ userId: owner.id, companyId, name: email, email });
      await db.insert(schema.contacts).values([...Array.from({ length: 205 }, (_, index) => person(large!.id, `p${index}@large-${host}`)), person(small!.id, `one@small-${host}`)]);
      const of = await contacts.contactsOf(db, owner.id, [large!.id, small!.id]);
      expect(of(large!.id, null)).toHaveLength(100);
      expect(of(small!.id, null)).toMatchObject([{ email: `one@small-${host}` }]);
    });
    it("does not trust an old check when an expired contact is found again", async () => {
      const { view, contact } = await typed();
      await contacts.verifyContact(db, hunterReply(200).hunter, owner.id, contact.id);
      await db.update(schema.contacts).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(schema.contacts.id, contact.id));
      const next = await caller(owner).addContact({ researchId: view.id, email: contact.email, name: "Ada Example" });
      expect(next.contacts.find(({ email }) => email === contact.email)).toMatchObject({ name: "Ada Example", title: null, verification: "unverified", verifiedBy: null });
    });
    it("gives each person their own daily Hunter budget", async () => {
      const { claimHunter } = await import("./hunter");
      // The budget for everyone lasts a day, so an earlier run would still count.
      await pool.query(`delete from "rateLimit" where "key" like 'karera:usage:hunter\\_%'`);
      const used = await Promise.all(Array.from({ length: 7 }, () => claimHunter(db, owner.id, "search")));
      expect(used.filter(Boolean)).toHaveLength(5);
      expect(await claimHunter(db, peer.id, "search")).toBe(true);
    });
  });

  describe("drafts and campaigns", () => {
    const save = (draft: { id: string; revision: string }, campaign: { id: string } | { name: string } = { name: "First letters" }) =>
      drafts.saveToCampaign(db, owner.id, { draftId: draft.id, revision: draft.revision, campaign });

    it("creates a campaign draft with the exact text, recipient and evidence", async () => {
      const { draft, contactId, view } = await drafted();
      const result = await save(draft);
      if (!result.ok) throw new Error(result.problem);
      const [campaign] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, result.value.campaignId));
      expect(campaign).toMatchObject({ userId: owner.id, name: "First letters", status: "draft" });
      const rows = await db.select().from(schema.messages).where(eq(schema.messages.campaignId, campaign!.id));
      expect(rows).toMatchObject([{ contactId, kind: "initial", sequence: 0, status: "draft", recipient: "jobs@" + host, subject: draft.subject, body: draft.body }]);
      expect(await db.select().from(schema.messageClaims).where(eq(schema.messageClaims.messageId, rows[0]!.id)))
        .toMatchObject([{ claimText: "You build robot arms for bakeries.", evidenceChunkId: view.claims[0]!.evidenceChunkId, portfolioRecordId: null }]);
      expect(await caller(owner).pending()).toEqual({ items: [], hasMore: false });
    });
    it("adds a draft once when it is saved twice at the same time", async () => {
      const { draft } = await drafted();
      const results = await Promise.all([save(draft), save(draft)]);
      expect(results.map(({ ok }) => ok).sort()).toEqual([false, true]);
      expect(results.find(({ ok }) => !ok)).toEqual({ ok: false, problem: "already_saved" });
      expect(await db.select().from(schema.campaigns).where(eq(schema.campaigns.userId, owner.id))).toHaveLength(1);
    });
    it("puts several companies in one campaign, but no address twice", async () => {
      const first = await drafted();
      const saved = await save(first.draft);
      if (!saved.ok) throw new Error(saved.problem);
      const again = await drafts.createDraft(db, model().llm, owner, { researchId: first.view.id, contactId: first.contactId, options: { language: "en", tone: "warm", length: "short" } });
      if (!again.ok) throw new Error(again.problem);
      const [rewritten] = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.id, again.value));
      expect(await save(rewritten!, { id: saved.value.campaignId })).toEqual({ ok: false, problem: "already_in_campaign" });
      host = "s" + host;
      const second = await drafted();
      expect(await save(second.draft, { id: saved.value.campaignId })).toEqual(saved);
      expect(await db.select().from(schema.messages).where(eq(schema.messages.campaignId, saved.value.campaignId))).toHaveLength(2);
    });
    it("refuses another person's campaign and one that left draft", async () => {
      const { draft } = await drafted();
      const [foreign] = await db.insert(schema.campaigns).values({ userId: peer.id, name: "Peer" }).returning();
      const [active] = await db.insert(schema.campaigns).values({ userId: owner.id, name: "Active", status: "active" }).returning();
      for (const campaign of [foreign!, active!]) expect(await save(draft, { id: campaign.id })).toEqual({ ok: false, problem: "campaign_not_found" });
    });
    it("refuses a contact that was blocked or found dead after the draft was written", async () => {
      const { draft, contactId } = await drafted();
      await db.insert(schema.contactVerifications).values({ contactId, provider: "hunter", status: "invalid", checkedAt: new Date(Date.now() + 1_000) });
      expect(await save(draft)).toEqual({ ok: false, problem: "contact_unusable" });
      await db.delete(schema.contactVerifications).where(and(eq(schema.contactVerifications.contactId, contactId), eq(schema.contactVerifications.status, "invalid")));
      await db.insert(schema.suppressions).values({ userId: owner.id, email: "jobs@" + host, reason: "user" });
      expect(await save(draft)).toEqual({ ok: false, problem: "contact_unusable" });
      expect(await db.select().from(schema.campaigns).where(eq(schema.campaigns.userId, owner.id))).toEqual([]);
    });
    it("refuses a draft that uses a fact the person has since removed", async () => {
      const factId = await facts.addFact(db, owner.id, "I built a job queue in Go.");
      const { draft, view } = await drafted(owner, letter + " I built a job queue in Go.");
      expect(draft.sentences).toContainEqual({ text: "I built a job queue in Go.", sources: [expect.objectContaining({ kind: "candidate", portfolioRecordId: factId })] });
      await caller(owner).removeFact({ researchId: view.id, factId: factId! });
      expect(await save(draft)).toEqual({ ok: false, problem: "facts_changed" });
    });

    it("refuses a draft whose CV fact changed in another tab", async () => {
      await facts.saveCvFacts(db, owner.id, [{ kind: "project", text: "I built a job queue in Go.", quote: "a job queue in Go" }]);
      const { draft } = await drafted(owner, letter + " I built a job queue in Go.");
      expect(draft.sentences.some(({ sources }) => sources.some(({ kind }) => kind === "candidate"))).toBe(true);
      const [saved] = await facts.listFacts(db, owner.id);
      expect(await facts.editFact(db, owner.id, saved!.id, "I tested a print service.")).toBe(true);
      expect(await save(draft)).toEqual({ ok: false, problem: "facts_changed" });
    });
    it("does not change a draft that reached a campaign while the edit was being checked", async () => {
      const { draft } = await drafted();
      const { llm } = model();
      const slow: typeof llm = { ...llm, json: async (request) => {
        expect((await save(draft)).ok).toBe(true);
        return llm.json(request);
      } };
      expect(await drafts.editDraft(db, slow, owner, { draftId: draft.id, revision: draft.revision, subject: "New subject", body: draft.body }))
        .toEqual({ ok: false, problem: "already_saved" });
      const [kept] = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.id, draft.id));
      expect(kept?.subject).toBe(draft.subject);
    });
    it("uses the chosen job posting as evidence and files it under the job's own company", async () => {
      const [employer] = await db.insert(schema.companies).values({ name: "Employer", normalizedDomain: "employer-" + host, websiteUrl: `https://employer-${host}/` }).returning();
      const [job] = await db.insert(schema.jobs).values({
        source: "lever", sourceJobId: randomUUID(), canonicalUrl: `https://jobs.example.com/${randomUUID()}`, title: "Backend engineer", companyId: employer!.id,
      }).returning();
      const view = await ready(owner, { jobId: job!.id });
      expect(view).toMatchObject({ roleTitle: "Backend engineer", jobUrl: job!.canonicalUrl });
      const posting = view.pages.find(({ kind }) => kind === "job");
      const [snapshot] = await db.select().from(schema.sourceSnapshots).where(eq(schema.sourceSnapshots.id, posting!.snapshotId));
      expect(snapshot).toMatchObject({ type: "job_board", jobId: job!.id, companyId: employer!.id });
    });

    it("checks an edit again, removes what has no source and refuses a stale tab", async () => {
      const { draft } = await drafted();
      const edit = { draftId: draft.id, revision: draft.revision, subject: draft.subject, body: draft.body.replace("Could we talk?", "You are the market leader. Could we talk?") };
      expect(await drafts.editDraft(db, model().llm, owner, edit)).toEqual({ ok: true, value: { removed: 1 } });
      const [saved] = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.id, draft.id));
      expect(saved?.body).toBe(draft.body);
      expect(saved?.removed).toEqual([{ text: "You are the market leader.", reason: "no_evidence" }]);
      expect(await drafts.editDraft(db, model().llm, owner, edit)).toEqual({ ok: false, problem: "changed" });
      expect(await save(draft)).toEqual({ ok: false, problem: "changed" });
    });
    it("keeps the saved text when the check cannot run", async () => {
      const { draft } = await drafted();
      await expect(drafts.editDraft(db, fakeLlm(() => undefined).llm, owner, { draftId: draft.id, revision: draft.revision, subject: "New", body: "You are the market leader." }))
        .rejects.toMatchObject({ code: "unavailable" });
      const [saved] = await db.select().from(schema.outreachDrafts).where(eq(schema.outreachDrafts.id, draft.id));
      expect(saved).toEqual(draft);
    });
    it("lets a person delete their profile and account after using their facts", async () => {
      await facts.addFact(db, owner.id, "I built a job queue in Go.");
      const { draft } = await drafted(owner, letter + " I built a job queue in Go.");
      expect((await save(draft)).ok).toBe(true);
      await db.delete(schema.candidateProfiles).where(eq(schema.candidateProfiles.userId, owner.id));
      await db.delete(schema.user).where(eq(schema.user.id, owner.id));
      expect(await db.select().from(schema.companyResearch).where(eq(schema.companyResearch.userId, owner.id))).toEqual([]);
    });
  });
});
