import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import type { OwnedTable } from "../account/ownership";
import { TableFiller } from "../account/test-fixtures/fill-tables";
import { defaultFollowUp } from "../campaigns/contract";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";

/** Ids of rows that belong to the other person. */
type Theirs = Record<"campaign" | "message" | "contact" | "application" | "research" | "draft" | "approval" | "workflow" | "answer" | "savedAnswer" | "session" | "job" | "chat" | "turn", string>;
type Rule =
  | { access: "public" }
  /** Works on the caller's own records only, so there is nothing of someone else's to name. */
  | { access: "own"; input?: unknown }
  /** Takes an id. Naming someone else's record must look the same as naming nothing. */
  | { access: "named"; input: (theirs: Theirs) => unknown };

const hash = "a".repeat(64);
const revision = randomUUID();
/** Every procedure must be listed. A new one fails the first test until someone decides what it may touch. */
const rules: Record<string, Rule> = {
  "system.ping": { access: "public" },
  "system.readiness": { access: "public" },

  "account.me": { access: "own" },
  "account.activity": { access: "own", input: {} },
  "account.sessions": { access: "own" },
  "account.endSession": { access: "named", input: ({ session }) => ({ sessionId: session }) },
  // Has its own tests. Here it must refuse without a password.
  "account.delete": { access: "own", input: { confirm: true } },

  "application.list": { access: "own" },
  "application.get": { access: "named", input: ({ application }) => ({ id: application }) },
  "application.start": { access: "own", input: { url: "https://jobs.example.com/not-supported", draftWithAi: false } },
  "application.save": { access: "named", input: ({ application }) => ({ id: application, changes: [{ key: "email", value: "mallory@example.com", remember: true }] }) },
  "application.approve": { access: "named", input: ({ application }) => ({ id: application, expectedHash: hash }) },
  "application.withdraw": { access: "named", input: ({ application }) => ({ id: application }) },
  "application.cancel": { access: "named", input: ({ application }) => ({ id: application }) },
  "application.reportOutcome": { access: "named", input: ({ application }) => ({ id: application, submitted: true }) },
  "application.savedAnswers": { access: "own" },
  "application.forgetAnswer": { access: "named", input: ({ savedAnswer }) => ({ id: savedAnswer }) },

  "approval.pending": { access: "own", input: {} },
  "approval.decide": { access: "named", input: ({ approval }) => ({ approvalId: approval, decision: "approve", expectedPayloadHash: hash }) },

  "campaign.list": { access: "own" },
  "campaign.get": { access: "named", input: ({ campaign }) => ({ campaignId: campaign }) },
  "campaign.updateSettings": { access: "named", input: ({ campaign }) => ({ campaignId: campaign, name: "Taken over", dailyLimit: 5,
    followUpEnabled: true, steps: [defaultFollowUp], startAt: null }) },
  "campaign.updateEmail": { access: "named", input: ({ campaign, message }) => ({ campaignId: campaign, messageId: message, subject: "Taken over", body: "Taken over" }) },
  "campaign.removeEmail": { access: "named", input: ({ campaign, message }) => ({ campaignId: campaign, messageId: message }) },
  "campaign.deleteDraft": { access: "named", input: ({ campaign }) => ({ campaignId: campaign }) },
  "campaign.combine": { access: "named", input: ({ campaign }) => ({ campaignIds: [campaign, randomUUID()] }) },
  "campaign.approve": { access: "named", input: ({ campaign }) => ({ campaignId: campaign, expectedHash: hash }) },
  "campaign.pause": { access: "named", input: ({ campaign }) => ({ campaignId: campaign }) },
  "campaign.resume": { access: "named", input: ({ campaign }) => ({ campaignId: campaign }) },
  "campaign.cancel": { access: "named", input: ({ campaign }) => ({ campaignId: campaign }) },
  "campaign.resolveUnknown": { access: "named", input: ({ campaign, message }) => ({ campaignId: campaign, messageId: message, sent: true }) },
  "campaign.blockRecipient": { access: "named", input: ({ campaign, contact }) => ({ campaignId: campaign, contactId: contact }) },

  "chat.list": { access: "own", input: {} },
  "chat.get": { access: "named", input: ({ chat }) => ({ conversationId: chat }) },
  "chat.rename": { access: "named", input: ({ chat }) => ({ conversationId: chat, title: "Taken over" }) },
  "chat.delete": { access: "named", input: ({ chat }) => ({ conversationId: chat }) },
  "chat.stop": { access: "named", input: ({ chat, turn }) => ({ conversationId: chat, turnId: turn }) },
  // Says that nothing was declined. The comparison of rows shows that this is true.
  "chat.decline": { access: "own", input: { conversationId: randomUUID(), turnId: randomUUID() } },
  "chat.attention": { access: "own" },

  "jobs.list": { access: "own", input: {} },
  // Postings are public and shared. What someone marked or prefers is not.
  "jobs.get": { access: "own", input: { jobId: randomUUID() } },
  "jobs.sources": { access: "own" },
  "jobs.profileFit": { access: "own" },
  "jobs.mark": { access: "own", input: { jobId: randomUUID(), mark: "saved" } },
  "jobs.addBoard": { access: "own", input: { link: "https://not-a-board.example.com" } },

  "mail.status": { access: "own" },
  "mail.disconnect": { access: "own" },

  "outreach.list": { access: "own" },
  "outreach.get": { access: "named", input: ({ research }) => ({ researchId: research }) },
  "outreach.jobs": { access: "own", input: { query: "engineer" } },
  "outreach.job": { access: "own", input: { jobId: randomUUID() } },
  "outreach.start": { access: "own", input: { website: "not a website" } },
  "outreach.remove": { access: "named", input: ({ research }) => ({ researchId: research }) },
  "outreach.findContacts": { access: "named", input: ({ research }) => ({ researchId: research }) },
  "outreach.addContact": { access: "named", input: ({ research }) => ({ researchId: research, email: "mallory@example.com", name: "Mallory" }) },
  "outreach.verifyContact": { access: "named", input: ({ research, contact }) => ({ researchId: research, contactId: contact }) },
  "outreach.addFact": { access: "named", input: ({ research }) => ({ researchId: research, text: "They were taken over" }) },
  "outreach.removeFact": { access: "named", input: ({ research }) => ({ researchId: research, factId: randomUUID() }) },
  "outreach.createDraft": { access: "named", input: ({ research, contact }) => ({ researchId: research, contactId: contact, options: { tone: "warm", language: "en", length: "short" } }) },
  "outreach.updateDraft": { access: "named", input: ({ research, draft }) => ({ researchId: research, draftId: draft, revision, subject: "Taken over", body: "Taken over" }) },
  "outreach.campaigns": { access: "own" },
  "outreach.saveDraft": { access: "named", input: ({ research, draft }) => ({ researchId: research, draftId: draft, revision, campaign: { name: "Taken over" } }) },
  "outreach.pending": { access: "own" },

  "preferences.get": { access: "own" },
  "preferences.next": { access: "own", input: {} },
  "preferences.answer": { access: "own", input: { questionId: "unknown", answer: 0 } },
  "preferences.readText": { access: "own", input: { text: "I want remote work", questionId: null } },
  "preferences.saveText": { access: "own", input: { text: "I want remote work", questionId: null, statements: [{ dimension: "work_mode", value: "remote", stance: "prefer", strength: "strong" }] } },
  "preferences.change": { access: "named", input: ({ answer }) => ({ id: answer, answer: 1 }) },
  "preferences.remove": { access: "named", input: ({ answer }) => ({ id: answer }) },

  "profile.get": { access: "own" },
  "profile.upsert": { access: "own", input: { headline: "Mallory" } },
  "profile.deleteProfile": { access: "own", input: { confirmation: "DELETE_PROFILE" } },
  "profile.deleteCareerData": { access: "own", input: { confirmation: "DELETE_PROFILE" } },

  "workflow.create": { access: "own", input: { type: "outreach", initialState: {} } },
  "workflow.list": { access: "own", input: {} },
  "workflow.get": { access: "named", input: ({ workflow }) => ({ workflowId: workflow }) },
  "workflow.cancel": { access: "named", input: ({ workflow }) => ({ workflowId: workflow }) },
};

describe.skipIf(!enabled)("who may call each procedure", () => {
  let database: typeof import("../db/client");
  let app: typeof import("../trpc/routers/_app");
  let init: typeof import("../trpc/init");
  let tables: OwnedTable[];
  let theirs: Theirs;
  let alice: { userId: string; mark: string };
  let mallory: string;
  const people: string[] = [];

  beforeAll(async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "access-tests-only-not-a-real-secret-value");
    for (const name of ["KARERA_ASSISTANT_TOGETHER_API_KEY", "KARERA_HUNTER_API_KEY", "PREFERENCE_SERVICE_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) vi.stubEnv(name, "");
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "6");
    vi.stubGlobal("fetch", () => Promise.reject(new Error("A test must not use the network")));
    database = await import("../db/client");
    app = await import("../trpc/routers/_app");
    init = await import("../trpc/init");
    const { foreignKeys, ownedTables } = await import("../account/ownership");
    tables = await ownedTables(database.db);
    const mark = "private-" + randomUUID().slice(0, 8);
    const filler = new TableFiller(database.pool, await foreignKeys(database.db));
    const person = await filler.person(tables, mark, [
      { table: "audit_events", values: (own) => ({ user_id: own("user").id }) }, { table: "session", values: () => ({ id: randomUUID() }) },
    ]);
    alice = { userId: person.userId, mark };
    const one = async (query: string) => {
      const { rows: [row] } = await database.pool.query<{ id: string }>(query, [person.userId]);
      if (!row) throw new Error("No row to try: " + query);
      return row.id;
    };
    theirs = {
      campaign: await one("select id from campaigns where user_id = $1"), contact: await one("select id from contacts where user_id = $1"),
      message: await one("select m.id from messages m join campaigns c on c.id = m.campaign_id where c.user_id = $1"),
      application: await one("select id from applications where user_id = $1"), research: await one("select id from company_research where user_id = $1"),
      draft: await one("select d.id from outreach_drafts d join company_research r on r.id = d.research_id where r.user_id = $1"),
      workflow: await one("select id from workflows where user_id = $1"),
      approval: await one("select a.id from approvals a join workflows w on w.id = a.workflow_id where w.user_id = $1"),
      answer: await one("select r.id from preference_responses r join candidate_profiles p on p.id = r.candidate_profile_id where p.user_id = $1"),
      savedAnswer: await one("select id from saved_answers where user_id = $1"),
      chat: await one("select id from conversations where user_id = $1"),
      turn: await one("select t.id from conversation_turns t join conversations c on c.id = t.conversation_id where c.user_id = $1"),
      session: await one("select id from session where \"userId\" = $1"), job: await one("select job_id as id from applications where user_id = $1"),
    };
    mallory = randomUUID();
    await database.pool.query('insert into "user" (id, name, email) values ($1, \'Mallory\', $2)', [mallory, mallory + "@example.invalid"]);
    people.push(alice.userId, mallory);
  }, 60_000);
  afterAll(async () => {
    const { eraseUser } = await import("../account/erase");
    for (const id of people) await eraseUser(database.db, id);
    await (await (await import("../queue/client")).queueClient().catch(() => null))?.stop({ graceful: false }).catch(() => undefined);
    await database.pool.end();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const names = () => Object.keys(app.appRouter._def.procedures);
  const inputOf = (rule: Rule) => rule.access === "named" ? rule.input(theirs) : rule.access === "own" ? rule.input : undefined;
  function call(name: string, userId: string | null, input: unknown): Promise<unknown> {
    // An hour old, so nothing that needs a fresh sign-in goes through.
    const now = new Date(Date.now() - 3_600_000);
    const session = userId === null ? null : {
      user: { id: userId, name: "Mallory", email: userId + "@example.invalid", emailVerified: false, image: null, createdAt: now, updatedAt: now },
      session: { id: randomUUID(), userId, token: "unused", createdAt: now, updatedAt: now, expiresAt: new Date(Date.now() + 60_000), ipAddress: null, userAgent: null },
    };
    const caller = init.createCallerFactory(app.appRouter)({ db: database.db, requestId: randomUUID(), session });
    const [area = "", procedure = ""] = name.split(".");
    const found = (caller as unknown as Record<string, Record<string, (input: unknown) => Promise<unknown>>>)[area]?.[procedure];
    if (!found) throw new Error("No procedure " + name);
    return found(input);
  }
  /** Everything that belongs to Alice, as it is stored. */
  async function aliceRows() {
    const saved: Record<string, unknown> = {};
    for (const table of tables) {
      const { rows } = await database.db.execute(sql`select to_jsonb(t) as row from ${sql.identifier(table.schema)}.${sql.identifier(table.table)} t where ${table.where(alice.userId)} order by to_jsonb(t)::text`);
      saved[table.name] = rows;
    }
    return saved;
  }

  it("knows a rule for every procedure", () => {
    expect(names().sort()).toEqual(Object.keys(rules).sort());
  });

  it("refuses every private procedure without a session", async () => {
    for (const name of names()) {
      const rule = rules[name];
      if (rule?.access === "public") continue;
      await expect(call(name, null, rule && inputOf(rule)), name).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
  });

  it("never shows or changes another person's records", async () => {
    const before = await aliceRows();
    expect(JSON.stringify(before)).toContain(alice.mark);
    for (const name of names()) {
      const rule = rules[name];
      if (!rule || rule.access === "public") continue;
      const outcome = await call(name, mallory, inputOf(rule)).then((value) => ({ value }), (error: unknown) => ({ error }));
      if ("error" in outcome) {
        const { error } = outcome;
        // A refused input means this test tried nothing, and a refused answer means the page would not load.
        expect(error instanceof TRPCError && error.cause instanceof ZodError, `${name} refused its input or answer: ${String(error)} ${error instanceof TRPCError ? String(error.cause) : ""}`).toBe(false);
        expect(String(error instanceof Error ? error.message : error), name).not.toContain(alice.mark);
        expect(error instanceof TRPCError && error.code !== "INTERNAL_SERVER_ERROR", `${name}: ${String(error)}`).toBe(true);
      } else {
        expect(rule.access, `${name} accepted someone else's id`).toBe("own");
        expect(JSON.stringify(outcome.value) ?? "", name).not.toContain(alice.mark);
      }
    }
    expect(await aliceRows()).toEqual(before);
  }, 60_000);

  it("answers for someone else's record exactly as for one that does not exist", async () => {
    const missing = Object.fromEntries(Object.keys(theirs).map((key) => [key, randomUUID()])) as Theirs;
    const answer = (name: string, input: unknown) => call(name, mallory, input).then((value) => ({ value }), (error: unknown) =>
      error instanceof TRPCError ? { code: error.code, message: error.message } : { error: String(error) });
    for (const [name, rule] of Object.entries(rules)) {
      if (rule.access !== "named") continue;
      expect(await answer(name, rule.input(theirs)), name).toEqual(await answer(name, rule.input(missing)));
    }
  }, 60_000);

  it("stops a flood of changes, for this person only", async () => {
    const { defaultMutationLimit } = await import("../trpc/limits");
    // Twice the limit, because the minute may turn over in the middle.
    const attempts = await Promise.allSettled(Array.from({ length: 2 * defaultMutationLimit.limit + 5 }, () => call("workflow.cancel", mallory, { workflowId: randomUUID() })));
    const codes = attempts.map((attempt) => attempt.status === "rejected" && attempt.reason instanceof TRPCError ? attempt.reason.code : "none");
    expect(codes.filter((code) => code === "TOO_MANY_REQUESTS").length).toBeGreaterThanOrEqual(5);
    expect(codes).toContain("NOT_FOUND");
    await expect(call("workflow.cancel", alice.userId, { workflowId: randomUUID() })).rejects.toMatchObject({ code: "NOT_FOUND" });
  }, 60_000);
});
