import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { FormSnapshot } from "./form";
import type { Posting } from "./posting";
import type { Prepared } from "./record";
import { startProviderServer } from "./browser/test-fixtures/provider-server";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
process.env.KARERA_BROWSER_CHANNEL ??= "chrome";
// The first test that needs the browser also pays for starting it.
vi.setConfig({ testTimeout: 60_000 });
const never = AbortSignal.timeout(2 ** 31 - 1);

describe.skipIf(!enabled)("applications on PostgreSQL", () => {
  let store: typeof import("./store");
  let views: typeof import("./view");
  let work: { prepare: typeof import("./prepare").prepareApplication; submit: typeof import("./submit").submitApplication };
  let tables: typeof import("../db/schema");
  let database: typeof import("../db/client");
  let queue: typeof import("../queue/client");
  let boss: ReturnType<typeof import("../queue/client").createBoss>;
  let server: Awaited<ReturnType<typeof startProviderServer>>;
  let owner = "";
  let other = "";
  let posting: Posting;

  beforeAll(async () => {
    [store, views, tables, database, queue] = await Promise.all([import("./store"), import("./view"), import("../db/schema"), import("../db/client"), import("../queue/client")]);
    work = { prepare: (await import("./prepare")).prepareApplication, submit: (await import("./submit")).submitApplication };
    server = await startProviderServer();
    boss = queue.createBoss({ worker: true });
    await boss.start();
    for (const name of ["application.prepare", "application.submit"]) await boss.createQueue(name, { policy: "exclusive", retryLimit: 0 });
  }, 60_000);
  beforeEach(async () => {
    delete process.env.KARERA_APPLICATION_SUBMIT;
    posting = { provider: "lever", region: "global", board: "examplecompany", id: randomUUID() };
    owner = "owner-" + randomUUID();
    other = "other-" + randomUUID();
    await database.db.insert(tables.user).values([owner, other].map((id) => ({ id, name: "Test Person", email: id + "@example.invalid" })));
    await database.db.insert(tables.candidateResumes).values({ userId: owner, filename: "cv.pdf", mimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4 synthetic") });
  });
  afterEach(async () => {
    server.reset();
    for (const id of [owner, other]) await database.db.delete(tables.user).where(eq(tables.user.id, id));
  });
  afterAll(async () => {
    await server?.close();
    if (!database) return;
    await (await queue.queueClient()).stop({ graceful: false });
    await boss.stop({ graceful: false });
    await database.pool.end();
  });

  const start = (user = owner) => store.startApplication(database.db, user, {
    posting, draftWithAi: false, details: { title: "Analyst", company: "Example Company", location: "Istanbul", url: `https://jobs.lever.co/${posting.board}/${posting.id}`, description: null },
  });
  const row = async (id: string) => (await database.db.select().from(tables.applications).where(eq(tables.applications.id, id)))[0]!;
  const view = (id: string) => views.applicationView(database.db, owner, id);
  const deps = () => ({ db: database.db, browser: server.settings, llm: () => null });
  const failure = (promise: Promise<unknown>) => promise.then(() => "ok", (error: unknown) => (error as { code?: string }).code ?? "error");

  /** A reviewed application, without a browser visit. */
  async function ready(answers: Prepared["answers"] = { name: { value: "Deniz", source: { kind: "person" } } }, cv = true) {
    const id = await start();
    const [resume] = await database.db.select().from(tables.candidateResumes).where(eq(tables.candidateResumes.userId, owner));
    const formSnapshot: FormSnapshot = {
      ...(await row(id)).formSnapshot as unknown as FormSnapshot, adapter: "lever-v1", openHash: "a", filledHash: "b",
      fields: [{ key: "name", label: "Full name", kind: "text", required: true, section: "main" }, ...(cv ? [{ key: "resume", label: "CV", kind: "file" as const, required: true, section: "main" as const }] : [])],
    };
    const mappedFields: Prepared = { answers, notTaken: [], resume: { revision: resume!.revision, filename: "cv.pdf" }, resumeAttached: true, draftWithAi: false, draftsUnavailable: false };
    await database.db.update(tables.applications).set({ status: "ready_for_preview", formSnapshot, mappedFields }).where(eq(tables.applications.id, id));
    return id;
  }
  const approve = async (id: string, user = owner) => store.approveApplication(database.db, user, id, { expectedHash: (await view(id)).approvalHash ?? "none" });

  it("starts one application for two clicks and creates the job once", async () => {
    const [first, second] = await Promise.all([start(), start()]);
    expect(first).toBe(second);
    const job = (await row(first)).jobId;
    expect(await start(other)).not.toBe(first);
    expect(await database.db.select().from(tables.jobs).where(and(eq(tables.jobs.source, "lever"), eq(tables.jobs.sourceJobId, `examplecompany:${posting.id}`)))).toHaveLength(1);
    expect(await database.db.select().from(tables.jobVersions).where(eq(tables.jobVersions.jobId, job))).toHaveLength(1);
  });

  it("shows and changes nothing for another account", async () => {
    const id = await ready();
    const { approvalHash } = await view(id);
    expect(await views.applicationList(database.db, other)).toEqual([]);
    expect(await store.readScreenshot(database.db, other, id)).toBeNull();
    const tries = [
      () => views.applicationView(database.db, other, id), () => store.saveAndPrepare(database.db, other, id, { changes: [] }),
      () => store.approveApplication(database.db, other, id, { expectedHash: approvalHash! }), () => store.withdrawApproval(database.db, other, id),
      () => store.cancelApplication(database.db, other, id), () => store.recordOwnSubmission(database.db, other, id, true),
    ];
    for (const attempt of tries) expect(await failure(attempt())).toBe("not_found");
    expect((await row(id)).status).toBe("ready_for_preview");
  });

  it("does not record a form as filled in when the browser could not read it", async () => {
    server.state.variant = { login: true };
    const id = await start();
    await work.prepare(id, never, deps());
    expect(await row(id)).toMatchObject({ status: "needs_user", handoffReason: "login" });
    const [event] = await database.db.select().from(tables.auditEvents).where(and(eq(tables.auditEvents.userId, owner), eq(tables.auditEvents.eventType, "application.prepared")));
    expect(event).toMatchObject({ outcome: "failure" });
  });

  it("refuses an approval of answers that are no longer the ones shown", async () => {
    const id = await ready();
    const { approvalHash } = await view(id);
    await ready({ name: { value: "Someone else", source: { kind: "person" } } });
    expect(await failure(store.approveApplication(database.db, owner, id, { expectedHash: approvalHash! }))).toBe("changed");
    await database.db.update(tables.candidateResumes).set({ revision: randomUUID() }).where(eq(tables.candidateResumes.userId, owner));
    // A replaced CV also removes the button.
    expect((await view(id)).approvalHash).toBeNull();
    expect((await row(id)).approvalId).toBeNull();
  });

  it.each([
    ["the answers changed", "approval_stale", async (id: string) => {
      const mappedFields = (await row(id)).mappedFields as unknown as Prepared;
      await database.db.update(tables.applications).set({ mappedFields: { ...mappedFields, answers: { name: { value: "Changed", source: { kind: "person" } } } } }).where(eq(tables.applications.id, id));
    }],
    ["the CV changed", "approval_stale", () => database.db.update(tables.candidateResumes).set({ revision: randomUUID() }).where(eq(tables.candidateResumes.userId, owner))],
    ["the approval ran out", "approval_expired", () => database.db.update(tables.approvals).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(tables.approvals.userId, owner))],
    ["submitting is off", "submit_off", () => { process.env.KARERA_APPLICATION_SUBMIT = "off"; return Promise.resolve(); }],
  ] as const)("opens no form when %s after approval", async (_name, reason, change) => {
    const id = await ready();
    await approve(id);
    expect((await row(id)).status).toBe("queued");
    await change(id);
    await work.submit(id, never, deps());
    expect(await row(id)).toMatchObject({ status: "ready_for_preview", handoffReason: reason, approvalId: null, claimedAt: null });
    expect(server.state.requested).toEqual([]);
  });

  it("stops a withdrawn or removed application before it is sent", async () => {
    const id = await ready();
    await approve(id);
    await store.withdrawApproval(database.db, owner, id);
    await work.submit(id, never, deps());
    expect((await row(id)).status).toBe("ready_for_preview");
    await store.cancelApplication(database.db, owner, id);
    expect(await row(id)).toMatchObject({ status: "cancelled", mappedFields: {}, formSnapshot: {} });
    expect(server.state.requested).toEqual([]);
  });

  it("erases the copy of the answers in earlier approvals when an application is removed", async () => {
    const id = await ready();
    await approve(id);
    await store.withdrawApproval(database.db, owner, id);
    const mine = () => database.db.select().from(tables.approvals).where(eq(tables.approvals.userId, owner));
    expect(JSON.stringify((await mine())[0]!.payload)).toContain("Deniz");
    await store.cancelApplication(database.db, owner, id);
    const [approval] = await mine();
    expect(approval!.payload).toEqual({});
    expect(approval).toMatchObject({ status: "expired", payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/) as string });
  });

  it("lists what is missing, and can approve a form that has no place for a CV", async () => {
    const id = await ready({});
    await database.db.update(tables.applications).set({ status: "needs_user", handoffReason: "missing_answers" }).where(eq(tables.applications.id, id));
    expect(await views.applicationList(database.db, owner)).toMatchObject([{ id, company: "Example Company", title: "Analyst", location: "Istanbul", missing: 1 }]);
    await ready(undefined, false);
    const mappedFields = (await row(id)).mappedFields as unknown as Prepared;
    await database.db.update(tables.applications).set({ mappedFields: { ...mappedFields, resume: null, resumeAttached: false } }).where(eq(tables.applications.id, id));
    expect(await view(id)).toMatchObject({ takesResume: false, resume: null });
    await approve(id);
    expect((await row(id)).status).toBe("queued");
  });

  it("does not submit a second application for a job that already has one", async () => {
    const id = await ready();
    await approve(id);
    const { jobId } = await row(id);
    await database.db.insert(tables.applications).values({ userId: owner, jobId, provider: "lever", status: "submitted", claimedAt: new Date() });
    await work.submit(id, never, deps());
    expect(await row(id)).toMatchObject({ status: "failed", handoffReason: "already_applied", approvalId: null });
    const [approval] = await database.db.select().from(tables.approvals).where(eq(tables.approvals.userId, owner));
    expect(approval!.status).toBe("expired");
    expect(server.state.requested).toEqual([]);
  });

  it("never sends again after a worker stopped in the middle", async () => {
    const id = await ready();
    await approve(id);
    const old = new Date(Date.now() - store.staleAfterMs - 1_000);
    await database.db.update(tables.applications).set({ status: "submitting", claimedAt: old, updatedAt: old }).where(eq(tables.applications.id, id));
    await work.submit(id, never, deps());
    expect((await row(id)).status).toBe("outcome_unknown");
    expect(await failure(store.saveAndPrepare(database.db, owner, id, { changes: [] }))).toBe("changed");
    expect(await failure(store.cancelApplication(database.db, owner, id))).toBe("changed");
    // The same job cannot be started a second time either.
    expect(await start()).toBe(id);
    await store.recordOwnSubmission(database.db, owner, id, true);
    expect(await row(id)).toMatchObject({ status: "submitted", handoffReason: "submitted_by_person" });
    expect(server.state.requested).toEqual([]);
  });

  it("remembers an answer only when asked, and never an agreement", async () => {
    const id = await ready();
    const snapshot = (await row(id)).formSnapshot as unknown as FormSnapshot;
    const fields: FormSnapshot["fields"] = [...snapshot.fields, { key: "ok", label: "I agree to the privacy notice", kind: "select", options: ["Yes"], required: true, section: "main" },
      { key: "city", label: "Preferred office", kind: "text", required: false, section: "main" }];
    await database.db.update(tables.applications).set({ formSnapshot: { ...snapshot, fields } }).where(eq(tables.applications.id, id));
    await store.saveAndPrepare(database.db, owner, id, { changes: [
      { key: "name", value: "Deniz", remember: false }, { key: "ok", value: "Yes", remember: true }, { key: "city", value: "Istanbul", remember: true },
    ] });
    const saved = await database.db.select().from(tables.savedAnswers).where(eq(tables.savedAnswers.userId, owner));
    expect(saved.map(({ question, answer }) => [question, answer])).toEqual([["Preferred office", "Istanbul"]]);
  });

  describe("with the real form in Chrome", () => {
    /** Prepares, answers whatever is still required, and prepares again, as a person would. */
    async function review(): Promise<string> {
      const id = await start();
      await work.prepare(id, never, deps());
      const first = await view(id);
      expect(first.status).toBe("needs_user");
      const changes = first.fields.filter((field) => field.required && field.kind !== "file" && !field.value).map((field) => ({
        key: field.key, remember: false,
        value: field.kind === "checkboxes" || field.kind === "multiselect" ? [field.options![0]!] : field.options ? field.options[0]!
          : { email: "deniz.karera@example.invalid", phone: "+90 555 010 0203", location: "Istanbul", name: "Deniz KareraDemo" }[field.key] ?? (field.kind === "url" ? "https://example.com/" : "Synthetic answer"),
      }));
      await store.saveAndPrepare(database.db, owner, id, { changes });
      await work.prepare(id, never, deps());
      expect(await view(id)).toMatchObject({ status: "ready_for_preview", missing: 0 });
      return id;
    }

    it("prepares, waits for approval and submits once although two workers try", async () => {
      const id = await review();
      expect(server.state.submissions).toEqual([]);
      expect((await store.readScreenshot(database.db, owner, id))!.length).toBeGreaterThan(10_000);
      await work.submit(id, never, deps());
      expect(server.state.submissions).toEqual([]);
      await approve(id);
      expect(await failure(approve(id))).toBe("busy");
      await Promise.all([work.submit(id, never, deps()), work.submit(id, never, deps())]);
      await work.submit(id, never, deps());
      expect(server.state.submissions).toHaveLength(1);
      expect(await view(id)).toMatchObject({ status: "submitted", confirmation: expect.stringMatching(/submitted/i) as string });
    }, 180_000);

    it("keeps an unclear result and does not send it again", async () => {
      const id = await review();
      await approve(id);
      server.state.reply = "lost";
      await work.submit(id, never, deps());
      await work.submit(id, never, deps());
      expect(server.state.submissions).toHaveLength(1);
      expect((await row(id)).status).toBe("outcome_unknown");
      expect(await failure(approve(id))).toBe("not_ready");
    }, 180_000);

    it("hands over when a CAPTCHA appears after approval and frees the claim", async () => {
      const id = await review();
      await approve(id);
      server.state.variant = { captcha: true };
      await work.submit(id, never, deps());
      expect(server.state.submissions).toEqual([]);
      expect(await row(id)).toMatchObject({ status: "needs_user", handoffReason: "captcha", claimedAt: null, approvalId: null });
    }, 180_000);
  });
});
