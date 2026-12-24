import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { LlmError, type Llm } from "../llm/client";
import type { BoardFeed } from "./feed";
import type { JobPosting } from "./posting";
import { openTestDatabase } from "./test-database";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

describe.skipIf(!enabled)("job store on PostgreSQL", () => {
  let db: typeof import("../db/client").db;
  let schema: typeof import("../db/schema");
  let store: typeof import("./store");
  let enrich: typeof import("./enrich");
  let match: typeof import("./match");
  let slug: string;
  let close: () => Promise<void>;
  let boardId: string;
  const slugs: string[] = [];
  const users: string[] = [];

  beforeAll(async () => {
    ({ db, close } = await openTestDatabase());
    [schema, store, enrich, match] = await Promise.all([import("../db/schema"), import("./store"), import("./enrich"), import("./match")]);
    // Enrichment looks at every open job, so leftovers from other runs would leak in.
    await db.update(schema.jobs).set({ isActive: false });
  }, 60_000);
  beforeEach(async () => {
    slug = "t" + randomUUID().slice(0, 8);
    slugs.push(slug);
    const [board] = await db.insert(schema.jobBoards).values({ provider: "lever", slug, company: "Acme" }).returning();
    boardId = board!.id;
    await db.update(schema.jobs).set({ isActive: false }).where(eq(schema.jobs.isActive, true));
  });
  afterAll(async () => {
    if (!db) return;
    const boards = db.select({ id: schema.jobBoards.id }).from(schema.jobBoards).where(inArray(schema.jobBoards.slug, slugs));
    await db.delete(schema.jobs).where(inArray(schema.jobs.boardId, boards));
    await db.delete(schema.jobBoards).where(inArray(schema.jobBoards.slug, slugs));
    if (users.length) await db.delete(schema.user).where(inArray(schema.user.id, users));
    await close();
  });

  const posting = (name: string, title = "Engineer"): JobPosting => ({
    sourceJobId: `${slug}:${name}`, url: `https://jobs.lever.co/${slug}/${name}`, postedAt: null, contentHash: `${name}:${title}`,
    content: { company: "Acme", title, location: "İstanbul", department: null, team: null, commitment: null, workplaceType: null, description: "A hybrid team" },
  });
  const feed = (minute: number, postings: JobPosting[], extraIds: string[] = []): BoardFeed => ({
    status: "ok", endpoint: "https://api.lever.co/v0/postings/" + slug, fetchedAt: at(minute), postings,
    listedIds: [...postings.map((item) => item.sourceJobId), ...extraIds.map((id) => `${slug}:${id}`)], rejected: extraIds.length,
  });
  const openJobs = async () => (await db.select().from(schema.jobs).where(eq(schema.jobs.boardId, boardId)))
    .filter((job) => job.isActive).map((job) => job.sourceJobId.split(":")[1]).sort();

  it("stores a repeated or concurrent read once", async () => {
    const results = await Promise.all([store.storeFeed(db, boardId, feed(1, [posting("a"), posting("b")])), store.storeFeed(db, boardId, feed(1, [posting("a"), posting("b")]))]);
    expect(results.map((result) => result.status).sort()).toEqual(["stale", "stored"]);
    expect(await store.storeFeed(db, boardId, feed(2, [posting("a"), posting("b")]))).toEqual({ status: "stored", seen: 2, newVersions: 0, closed: 0 });
  });

  it("adds a version when the text changes, returns to an old one, and ignores an older read", async () => {
    await store.storeFeed(db, boardId, feed(1, [posting("a")]));
    expect((await store.storeFeed(db, boardId, feed(3, [posting("a", "Senior Engineer")]))).newVersions).toBe(1);
    expect((await store.storeFeed(db, boardId, feed(2, [posting("a")]))).status).toBe("stale");
    const current = async () => (await db.select({ title: schema.jobs.title, hash: schema.jobVersions.contentHash }).from(schema.jobs)
      .innerJoin(schema.jobVersions, eq(schema.jobVersions.id, schema.jobs.currentVersionId)).where(eq(schema.jobs.boardId, boardId)))[0];
    expect(await current()).toEqual({ title: "Senior Engineer", hash: "a:Senior Engineer" });
    expect((await store.storeFeed(db, boardId, feed(4, [posting("a")]))).newVersions).toBe(0);
    expect(await current()).toEqual({ title: "Engineer", hash: "a:Engineer" });
  });

  it("closes jobs that left the feed, keeps unreadable rows, and reopens a returning job", async () => {
    await store.storeFeed(db, boardId, feed(1, [posting("a"), posting("b"), posting("c")]));
    expect((await store.storeFeed(db, boardId, feed(2, [posting("a")], ["b"]))).closed).toBe(1);
    expect(await openJobs()).toEqual(["a", "b"]);
    await store.storeFeed(db, boardId, feed(3, [posting("c")]));
    expect(await openJobs()).toEqual(["c"]);
  });

  it("keeps jobs open during an outage and closes them once the board stays gone", async () => {
    await store.storeFeed(db, boardId, feed(1, [posting("a")]));
    for (const minute of [2, 3, 4, 5]) await store.storeFeed(db, boardId, { status: "unavailable", fetchedAt: at(minute) });
    for (const minute of [6, 7]) await store.storeFeed(db, boardId, { status: "not_found", fetchedAt: at(minute) });
    expect(await openJobs()).toEqual(["a"]);
    expect((await store.storeFeed(db, boardId, { status: "not_found", fetchedAt: at(8) })).closed).toBe(1);
    expect(await openJobs()).toEqual([]);
  });

  it("keeps the other boards when one fails", async () => {
    const { ingestBoards } = await import("./ingest");
    const { SafeFetchError } = await import("../security/safe-fetch");
    const disabled = await db.update(schema.jobBoards).set({ enabled: false }).where(sql`${schema.jobBoards.slug} <> ${slug}`).returning({ id: schema.jobBoards.id });
    const broken = "t" + randomUUID().slice(0, 8);
    slugs.push(broken);
    await db.insert(schema.jobBoards).values({ provider: "lever", slug: broken, company: "Broken" });
    const id = randomUUID();
    // The default boards are added by the first run, so answer only for the two under test.
    const read = vi.fn(async (url: string) => {
      if (!url.includes("/" + slug + "?")) throw new SafeFetchError("timeout");
      return { url, status: 200, contentType: "application/json", text: JSON.stringify([{ id, text: "Engineer" }]), sha256: "", fetchedAt: at(1) };
    });
    const summary = await ingestBoards(db, { read });
    expect(summary).toMatchObject({ ok: 1, seen: 1, newVersions: 1 });
    expect(summary.failed).toBeGreaterThanOrEqual(1);
    expect(await openJobs()).toEqual([id]);
    if (disabled.length) await db.update(schema.jobBoards).set({ enabled: true }).where(inArray(schema.jobBoards.id, disabled.map((row) => row.id)));
  });

  it("reads the boards at start only when nobody read them lately", async () => {
    const { ingestOverdue } = await import("./ingest");
    await db.update(schema.jobBoards).set({ lastCheckedAt: null });
    expect(await ingestOverdue(db, {})).toBe(true);
    expect(await ingestOverdue(db, { KARERA_JOBS_ON_START: "0" })).toBe(false);
    await db.update(schema.jobBoards).set({ lastCheckedAt: new Date(Date.now() - 7 * 3_600_000) }).where(eq(schema.jobBoards.id, boardId));
    expect(await ingestOverdue(db, {})).toBe(true);
    await db.update(schema.jobBoards).set({ lastCheckedAt: new Date(Date.now() - 60_000) }).where(eq(schema.jobBoards.id, boardId));
    expect(await ingestOverdue(db, {})).toBe(false);
  });

  describe("reading and matching", () => {
    const embed = vi.fn(async (texts: string[]) => texts.map((text) => Array.from({ length: 384 }, (_, index) => Number(index === (text.includes("Data") ? 0 : 1)))));
    const fact = <T>(quote: string, value: T) => ({ quote, value });
    const answer = {
      work_mode: fact("hybrid team", "hybrid"), task_family: fact("Engineer", "backend"), seniority: fact("Principal", "lead"),
      location_market: fact("İstanbul", "turkiye"), company_type: { quote: null, value: null }, language: fact("A hybrid", "en"),
    };
    const llm = (json: Llm["json"]): Llm => ({ model: "test-model", json });
    const features = () => db.select().from(schema.jobFeatures)
      .innerJoin(schema.jobs, eq(schema.jobs.currentVersionId, schema.jobFeatures.jobVersionId)).where(eq(schema.jobs.boardId, boardId));

    it("reads each version once and drops a value without a real quote", async () => {
      await store.storeFeed(db, boardId, feed(1, [posting("a")]));
      const json = vi.fn(async () => answer as never);
      expect(await enrich.extractJobs(db, { llm: llm(json) })).toMatchObject({ read: 1 });
      expect(await enrich.extractJobs(db, { llm: llm(json) })).toMatchObject({ read: 0 });
      expect(json).toHaveBeenCalledTimes(1);
      const [row] = await features();
      expect(row!.job_features).toMatchObject({ status: "ok", workMode: "hybrid", seniority: null, locationMarket: "turkiye", companyType: null, language: "en" });
      expect(row!.job_features.evidence).not.toHaveProperty("seniority");
    });

    it("stops at the daily cap", async () => {
      await store.storeFeed(db, boardId, feed(1, ["a", "b", "c"].map((name) => posting(name))));
      let left = 2;
      const json = vi.fn(async () => { if (left-- <= 0) throw new LlmError("limit_reached"); return answer as never; });
      expect(await enrich.extractJobs(db, { llm: llm(json), concurrency: 1 })).toMatchObject({ read: 2, stopped: "limit_reached" });
      expect(await features()).toHaveLength(2);
    });

    it("does not blame postings for an outage, and does not repeat a bad answer at once", async () => {
      await store.storeFeed(db, boardId, feed(1, [posting("a"), posting("b")]));
      const down = vi.fn(async () => { throw new LlmError("unavailable"); });
      expect(await enrich.extractJobs(db, { llm: llm(down as never), concurrency: 1 })).toMatchObject({ read: 0, failed: 0, stopped: "unavailable" });
      expect(await features()).toHaveLength(0);
      const bad = vi.fn(async () => { throw new LlmError("invalid_output"); });
      expect(await enrich.extractJobs(db, { llm: llm(bad as never), concurrency: 1 })).toMatchObject({ failed: 2, stopped: null });
      await enrich.extractJobs(db, { llm: llm(bad as never), concurrency: 1 });
      expect(bad).toHaveBeenCalledTimes(2);
    });

    it("scores open jobs against approved facts only, and forgets them when the facts go", async () => {
      await store.storeFeed(db, boardId, feed(1, [posting("a", "Data Engineer"), posting("b", "Designer")]));
      expect(await enrich.embedJobs(db, embed)).toBe(2);
      expect(await enrich.embedJobs(db, embed)).toBe(0);
      const userId = "job-store-" + randomUUID();
      users.push(userId);
      await db.insert(schema.user).values({ id: userId, name: "Test", email: userId + "@example.com" });
      const [profile] = await db.insert(schema.candidateProfiles).values({ userId, headline: "Data person" }).returning();
      await db.insert(schema.portfolioRecords).values({ candidateProfileId: profile!.id, kind: "project", title: "Unapproved secret", userApproved: false });
      embed.mockClear();
      expect(await match.matchProfile(db, profile!.id, embed)).toBe(2);
      expect(embed).toHaveBeenCalledWith(["Data person"], "query");
      const scores = async () => (await db.select({ title: schema.jobs.title, score: schema.profileMatches.score }).from(schema.profileMatches)
        .innerJoin(schema.jobs, eq(schema.jobs.id, schema.profileMatches.jobId)).where(eq(schema.profileMatches.candidateProfileId, profile!.id))
        .orderBy(schema.jobs.title));
      expect(await scores()).toEqual([{ title: "Data Engineer", score: 1 }, { title: "Designer", score: 0 }]);
      // A new job makes the stored match incomplete, which the scheduled pass repairs.
      await store.storeFeed(db, boardId, feed(2, [posting("a", "Data Engineer"), posting("b", "Designer"), posting("c", "Data Analyst")]));
      await enrich.embedJobs(db, embed);
      expect(await enrich.refreshMatches(db, embed)).toBe(1);
      expect(await scores()).toHaveLength(3);
      expect(await enrich.refreshMatches(db, embed)).toBe(0);
      await db.update(schema.candidateProfiles).set({ headline: null }).where(eq(schema.candidateProfiles.id, profile!.id));
      expect(await match.matchProfile(db, profile!.id, embed)).toBe(0);
      expect(await scores()).toEqual([]);
    });
  });
});
