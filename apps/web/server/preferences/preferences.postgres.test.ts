import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { openTestDatabase } from "../jobs/test-database";
import { LlmError, type Llm } from "../llm/client";
import type { TRPCContext } from "../trpc/context";
import type { Evidence } from "./evidence";
import { PreferenceServiceError, type PlayRound } from "./service";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const bank = [
  [{ work_mode: "remote" }, { work_mode: "on_site" }], [{ seniority: "mid" }, { seniority: "senior" }], [{ company_type: "startup" }, { company_type: "enterprise" }],
] as const;

/** A small stand-in for the HTTP service: chosen values get weight 1 and the others -1. */
const play: PlayRound = async ({ answers, candidates = [] }) => {
  const weights: Record<string, { mean: number; sd: number }> = {};
  const add = (facts: object, amount: number) => Object.entries(facts).forEach(([key, value]) => {
    const name = `${key}:${value}`;
    weights[name] = { mean: (weights[name]?.mean ?? 0) + amount, sd: 1 };
  });
  for (const item of answers) {
    if (item.kind === "text") item.statements.forEach((said) => said.value && add({ [said.dimension]: said.value }, said.stance === "prefer" ? 2 : -2));
    else if (typeof item.answer === "number") item.options.forEach((option, index) => add(option, index === item.answer ? 1 : -1));
  }
  const asked = answers.map((item) => JSON.stringify(item.options));
  const open = [...candidates.map((item) => ({ ...item, source: "candidate" as const, text: null })), ...bank.map((options, index) => ({ id: "bank:" + index, options, source: "built_in" as const, text: "Which do you prefer?" }))]
    .filter((item) => !asked.includes(JSON.stringify(item.options)));
  const next = open[0];
  return {
    model_version: "test", evidence_count: answers.length, weights, importance: {}, stop_suggested: answers.length >= 3, max_gain_bits: 0.8, stop_threshold_bits: 0.5,
    question: next ? { id: next.id, source: next.source, text: next.text, options: next.options.map((features) => ({ features })), gain_bits: 0.8 } : null,
  };
};
const blank = { work_mode: null, task_family: null, seniority: null, location_market: null, company_type: null };
const llm = (json: () => Promise<unknown>): Llm => ({ model: "test", json: json as Llm["json"] });
const proposing = llm(async () => ({ questions: [{ text: "Where would you like to work?", why: "This moves remote jobs up or down.",
  options: [{ ...blank, work_mode: "remote" }, { ...blank, work_mode: "hybrid" }] }] }));
const silent = llm(async () => { throw new LlmError("not_configured"); });

describe.skipIf(!enabled)("preferences and ranked jobs on PostgreSQL", () => {
  let db: typeof import("../db/client").db;
  let schema: typeof import("../db/schema");
  let learn: typeof import("./learn");
  let search: typeof import("../jobs/search");
  let overview: typeof import("../jobs/overview");
  let extractionVersion: string;
  const users: string[] = [];
  const boards: string[] = [];
  let me: string;
  let close: () => Promise<void>;

  const newUser = async () => {
    const id = "prefs-" + randomUUID();
    users.push(id);
    await db.insert(schema.user).values({ id, name: "Test", email: id + "@example.com" });
    return id;
  };
  beforeAll(async () => {
    ({ db, close } = await openTestDatabase());
    [schema, learn, search, overview] = await Promise.all([import("../db/schema"), import("./learn"), import("../jobs/search"), import("../jobs/overview")]);
    extractionVersion = (await import("../jobs/extract")).extractionVersion;
  }, 60_000);
  beforeEach(async () => { me = await newUser(); });
  afterAll(async () => {
    if (!db) return;
    if (boards.length) {
      await db.delete(schema.jobs).where(inArray(schema.jobs.boardId, boards));
      await db.delete(schema.jobBoards).where(inArray(schema.jobBoards.id, boards));
    }
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await close();
  });

  const weightsOf = async (user: string) => (await db.select({ weights: schema.preferenceStates.weights }).from(schema.preferenceStates)
    .innerJoin(schema.candidateProfiles, eq(schema.candidateProfiles.id, schema.preferenceStates.candidateProfileId)).where(eq(schema.candidateProfiles.userId, user)))[0]?.weights;

  it("asks the model's question, keeps it on reload, and learns from the answer", async () => {
    const first = await learn.nextQuestion(db, me, { play, llm: proposing });
    expect(first.question).toMatchObject({ source: "model", text: "Where would you like to work?", why: "This moves remote jobs up or down.", options: ["Remote", "Hybrid"] });
    const writer = vi.fn();
    expect((await learn.nextQuestion(db, me, { play, llm: llm(writer) })).question).toEqual(first.question);
    expect(writer).not.toHaveBeenCalled();

    const answered = await learn.answerQuestion(db, me, { questionId: first.question!.id, answer: 0 }, { play });
    expect(answered.question).toBeNull();
    expect(answered.upToDate).toBe(true);
    expect(answered.answers).toMatchObject([{ question: "Where would you like to work?", answer: "Remote", chosen: 0 }]);
    expect(await weightsOf(me)).toEqual({ "work_mode:remote": 1, "work_mode:hybrid": -1 });
  });

  it("says when it falls back to the built-in questions", async () => {
    const view = await learn.nextQuestion(db, me, { play, llm: silent });
    expect(view).toMatchObject({ notice: "not_configured", question: { source: "built_in", why: null } });
  });

  it("records a double click once and gives two tabs the same question", async () => {
    const [a, b] = await Promise.all([learn.nextQuestion(db, me, { play, llm: silent }), learn.nextQuestion(db, me, { play, llm: proposing })]);
    const shown = (await learn.getPreferences(db, me, { play })).question!;
    expect([a.question!.id, b.question!.id]).toContain(shown.id);
    const input = { questionId: shown.id, answer: 1 as const };
    const results = await Promise.allSettled([learn.answerQuestion(db, me, input, { play }), learn.answerQuestion(db, me, input, { play })]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await learn.getPreferences(db, me, { play })).answers).toHaveLength(1);
  });

  it("learns again after an answer is changed or removed", async () => {
    const { question } = await learn.nextQuestion(db, me, { play, llm: silent });
    const { answers } = await learn.answerQuestion(db, me, { questionId: question!.id, answer: 0 }, { play });
    const id = answers[0]!.id;
    const changed = await learn.changeAnswer(db, me, { id, answer: 1 }, { play });
    expect(changed.answers[0]).toMatchObject({ answer: "On site", chosen: 1 });
    expect(await weightsOf(me)).toEqual({ "work_mode:remote": -1, "work_mode:on_site": 1 });
    await expect(learn.changeAnswer(db, me, { id, answer: 5 }, { play })).rejects.toMatchObject({ code: "outdated" });
    expect((await learn.removeAnswer(db, me, id, { play })).answers).toEqual([]);
    expect(await weightsOf(me)).toEqual({});
  });

  it("keeps answers private to their owner", async () => {
    const { question } = await learn.nextQuestion(db, me, { play, llm: silent });
    const { answers } = await learn.answerQuestion(db, me, { questionId: question!.id, answer: 0 }, { play });
    const other = await newUser();
    await expect(learn.changeAnswer(db, other, { id: answers[0]!.id, answer: 1 }, { play })).rejects.toMatchObject({ code: "not_found" });
    await expect(learn.removeAnswer(db, other, answers[0]!.id, { play })).rejects.toMatchObject({ code: "not_found" });
    expect((await learn.getPreferences(db, other, { play })).answers).toEqual([]);
    expect((await learn.getPreferences(db, me, { play })).answers).toHaveLength(1);
  });

  it("keeps the answer when the service is away, and catches up later", async () => {
    const { question } = await learn.nextQuestion(db, me, { play, llm: silent });
    const away: PlayRound = async () => { throw new PreferenceServiceError("unavailable"); };
    const view = await learn.answerQuestion(db, me, { questionId: question!.id, answer: 0 }, { play: away });
    expect(view).toMatchObject({ upToDate: false, serviceDown: true });
    expect(view.answers).toHaveLength(1);
    expect(await learn.nextQuestion(db, me, { play: away, llm: silent })).toMatchObject({ question: null, serviceDown: true });
    expect(await learn.getPreferences(db, me, { play })).toMatchObject({ upToDate: true, serviceDown: false });
    expect(await weightsOf(me)).toMatchObject({ "work_mode:remote": 1 });
  });

  it("saves free text only as the person confirmed it, in place of the question", async () => {
    const { question } = await learn.nextQuestion(db, me, { play, llm: silent });
    const reading = await learn.readText(db, me, { text: "No startups please", questionId: question!.id }, { llm: llm(async () => ({
      statements: [{ quote: "No startups", dimension: "company_type", value: "startup", stance: "avoid", strength: "strong" }], not_covered: null,
    })) });
    expect(reading.statements).toHaveLength(1);
    expect((await learn.getPreferences(db, me, { play })).answers).toEqual([]);
    const saved = await learn.saveText(db, me, {
      text: "No startups please", questionId: question!.id, statements: [{ dimension: "company_type", value: "startup", stance: "avoid", strength: "mild" }],
    }, { play });
    expect(saved.question).toBeNull();
    expect(saved.answers).toMatchObject([{ kind: "text", answer: "No startups please", labels: ["Would rather not have: Startup"] }]);
    expect(await weightsOf(me)).toEqual({ "company_type:startup": -2 });
    expect((await learn.nextQuestion(db, me, { play, llm: silent })).question!.options).not.toEqual(question!.options);
  });

  it("suggests stopping, and goes on when asked", async () => {
    let view = await learn.nextQuestion(db, me, { play, llm: silent });
    for (let count = 0; count < 3; count += 1) {
      await learn.answerQuestion(db, me, { questionId: view.question!.id, answer: 0 }, { play });
      view = await learn.nextQuestion(db, me, { play, llm: silent });
    }
    expect(view).toMatchObject({ question: null, stopSuggested: true });
    expect((await learn.nextQuestion(db, me, { play, llm: proposing, more: true })).question?.source).toBe("model");
  });

  describe("the list", () => {
    let word: string;
    const ids: Record<string, string> = {};
    const add = async (name: string, facts: Partial<Record<"workMode" | "companyType", string>> | null, postedDay: number) => {
      const [job] = await db.insert(schema.jobs).values({
        source: "lever", sourceJobId: `${word}:${name}`, canonicalUrl: `https://jobs.lever.co/${word}/${name}`, boardId: boards.at(-1), title: name, companyName: "Acme",
        location: "İstanbul", searchText: `${word} ${name} acme istanbul`, postedAt: new Date(Date.UTC(2026, 0, postedDay)),
      }).returning();
      const [version] = await db.insert(schema.jobVersions).values({ jobId: job!.id, contentHash: name, rawContent: "", normalized: { description: "Text of " + name } }).returning();
      await db.update(schema.jobs).set({ currentVersionId: version!.id }).where(eq(schema.jobs.id, job!.id));
      if (facts) await db.insert(schema.jobFeatures).values({ jobVersionId: version!.id, extractionVersion, model: "test", status: "ok", evidence: { work_mode: "remote team" }, ...facts });
      ids[name] = job!.id;
    };
    const list = (user: string, input: object = {}) => search.listJobs(db, user, search.jobListInput.parse({ text: word, ...input }));
    const titles = async (user: string, input: object = {}) => (await list(user, input)).jobs.map((job) => job.title);
    const answer = (user: string, evidence: Evidence) => learn.saveText(db, user, { text: "test", questionId: null, statements: evidence.kind === "text" ? evidence.statements : [] }, { play });

    beforeEach(async () => {
      word = "w" + randomUUID().slice(0, 8);
      const [board] = await db.insert(schema.jobBoards).values({ provider: "lever", slug: word, company: "Acme", lastStatus: "ok" }).returning();
      boards.push(board!.id);
      await add("office", { workMode: "on_site" }, 5);
      await add("remote", { workMode: "remote" }, 1);
      await add("unread", null, 3);
    });

    it("starts with the newest and moves after an answer, with the reason", async () => {
      expect(await titles(me)).toEqual(["office", "unread", "remote"]);
      await answer(me, { v: 1, kind: "text", options: null, statements: [{ dimension: "work_mode", value: "remote", stance: "prefer", strength: "strong" }, { dimension: "work_mode", value: "on_site", stance: "avoid", strength: "strong" }] });
      const { jobs } = await list(me);
      expect(jobs.map((job) => job.title)).toEqual(["remote", "unread", "office"]);
      expect(jobs[0]!.reasons).toMatchObject([{ tone: "for", text: "Remote: you said you want this" }]);
      expect(jobs[1]!.reasons).toEqual([]);
      expect(await titles(await newUser())).toEqual(["office", "unread", "remote"]);
    });

    it("uses closeness to the approved profile before any answer", async () => {
      const profileId = await (await import("./store")).profileIdFor(db, me);
      await db.insert(schema.profileMatches).values([["office", 0.1], ["remote", 0.2], ["unread", 0.9]].map(([name, score]) => ({ candidateProfileId: profileId, jobId: ids[name as string]!, score: score as number })));
      expect((await titles(me))[0]).toBe("unread");
    });

    it("pages without gaps or repeats, also among equal scores and dates", async () => {
      for (let index = 0; index < 5; index += 1) await add("same" + index, null, 9);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await list(me, { limit: 3, cursor });
        expect(page.total).toBe(8);
        seen.push(...page.jobs.map((job) => job.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toHaveLength(8);
      expect(new Set(seen).size).toBe(8);
    });

    it("filters by facts and says how many jobs are not read yet", async () => {
      const page = await list(me, { work_mode: "remote" });
      expect(page).toMatchObject({ total: 1, unread: 1, factFilter: true });
      expect(page.jobs.map((job) => job.title)).toEqual(["remote"]);
      expect(await titles(me, { text: word + " İSTANBUL remote" })).toEqual(["remote"]);
      expect(await titles(me, { text: word + " 100%_" })).toEqual([]);
    });

    it("saves and hides for one person only, and keeps a closed saved job", async () => {
      const other = await newUser();
      expect(await search.markJob(db, me, ids.office!, "hidden")).toBe(true);
      expect(await search.markJob(db, me, ids.remote!, "saved")).toBe(true);
      expect(await search.markJob(db, me, randomUUID(), "saved")).toBe(false);
      expect(await titles(me)).toEqual(["unread", "remote"]);
      expect(await titles(me, { view: "hidden" })).toEqual(["office"]);
      expect(await titles(other)).toHaveLength(3);
      await db.update(schema.jobs).set({ isActive: false }).where(eq(schema.jobs.id, ids.remote!));
      expect((await list(me, { view: "saved" })).jobs).toMatchObject([{ title: "remote", active: false, mark: "saved" }]);
      expect(await titles(me)).toEqual(["unread"]);
      await search.markJob(db, me, ids.office!, null);
      expect(await titles(me)).toEqual(["office", "unread"]);
    });

    it("shows one job with its text, source and quotes", async () => {
      expect(await search.readJob(db, me, ids.remote!)).toMatchObject({
        title: "remote", description: "Text of remote", url: `https://jobs.lever.co/${word}/remote`, boardUrl: `https://jobs.lever.co/${word}`,
        evidence: { work_mode: "remote team" }, missing: expect.arrayContaining(["Level"]),
      });
      expect(await search.readJob(db, me, randomUUID())).toBeNull();
    });
  });

  it("adds a pasted board with its jobs, once", async () => {
    const slug = "b" + randomUUID().slice(0, 8);
    const read = vi.fn(async (url: string) => ({
      url, status: 200, contentType: "application/json", sha256: "", fetchedAt: new Date().toISOString(),
      text: url.includes("api.lever.co") ? JSON.stringify([{ id: randomUUID(), text: "Engineer" }]) : "<title>Beta Works</title>",
    }));
    const start = vi.fn(async () => null);
    expect(await overview.addBoard(db, me, `https://jobs.lever.co/${slug}/some-job`, { read, start })).toEqual({ status: "added", company: "Beta Works", openJobs: 1 });
    expect(start).toHaveBeenCalledWith("jobs.enrich", {}, { key: "enrich" });
    const calls = read.mock.calls.length;
    expect(await overview.addBoard(db, await newUser(), `jobs.lever.co/${slug}`, { read, start })).toMatchObject({ status: "known", openJobs: 1 });
    expect(read).toHaveBeenCalledTimes(calls);
    const [board] = await db.select().from(schema.jobBoards).where(eq(schema.jobBoards.slug, slug));
    boards.push(board!.id);
    await expect(overview.addBoard(db, me, "https://example.com/jobs", { read, start })).rejects.toMatchObject({ code: "bad_link" });
    await expect(overview.addBoard(db, me, "https://jobs.lever.co/" + slug + "x", { read: vi.fn(async () => { throw new Error("down"); }), start })).rejects.toMatchObject({ code: "unavailable" });
  });

  it("compares the profile again only when its approved text changed", async () => {
    const start = vi.fn(async () => null);
    expect(await overview.profileFit(db, me, start)).toBe("no_facts");
    expect(start).not.toHaveBeenCalled();
    await db.update(schema.candidateProfiles).set({ headline: "Data engineer" }).where(eq(schema.candidateProfiles.userId, me));
    expect(await overview.profileFit(db, me, start)).toBe("updating");
    const { matchProfile } = await import("../jobs/match");
    const profileId = await (await import("./store")).profileIdFor(db, me);
    await matchProfile(db, profileId, async () => [Array.from({ length: 384 }, () => 0.05)]);
    expect(await overview.profileFit(db, me, start)).toBe("ready");
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("stops using withdrawn profile facts at once, without waiting for the worker", async () => {
    const start = vi.fn(async () => null);
    const profileId = await (await import("./store")).profileIdFor(db, me);
    await db.insert(schema.profileEmbeddings).values({ candidateProfileId: profileId, model: "test", textHash: "old", embedding: [1] });
    const [job] = await db.insert(schema.jobs).values({ source: "lever", sourceJobId: "withdrawn:" + randomUUID(), canonicalUrl: "https://jobs.lever.co/x/y" }).returning();
    await db.insert(schema.profileMatches).values({ candidateProfileId: profileId, jobId: job!.id, score: 0.9 });
    expect(await overview.profileFit(db, me, start)).toBe("no_facts");
    expect(await db.select().from(schema.profileMatches).where(eq(schema.profileMatches.candidateProfileId, profileId))).toEqual([]);
    expect(await db.select().from(schema.profileEmbeddings).where(eq(schema.profileEmbeddings.candidateProfileId, profileId))).toEqual([]);
    expect(start).not.toHaveBeenCalled();
    await db.delete(schema.jobs).where(eq(schema.jobs.id, job!.id));
  });

  it("requires a session and hides other people's ids behind the same answer", async () => {
    const [{ createCallerFactory, router }, { jobsRouter }, { preferencesRouter }] = await Promise.all([import("../trpc/init"), import("../trpc/routers/jobs"), import("../trpc/routers/preferences")]);
    const caller = (userId: string | null) => createCallerFactory(router({ jobs: jobsRouter, preferences: preferencesRouter }))({ db, requestId: "test", session: (userId ? { user: { id: userId } } : null) as TRPCContext["session"] });
    await expect(caller(null).jobs.list({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(null).preferences.next({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(me).preferences.remove({ id: randomUUID() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(me).preferences.answer({ questionId: "old", answer: 0 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(caller(me).jobs.get({ jobId: randomUUID() })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(me).jobs.list({ userId: "someone" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller(me).preferences.saveText({ text: "no value", questionId: null, statements: [{ dimension: "work_mode", value: "moon", stance: "prefer", strength: "mild" }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
