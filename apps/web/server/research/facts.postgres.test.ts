import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { applicationContactKey, applicationCvKey } from "../../app/account/application-preview/profile/private-keys";
import { maxFacts, type CvFactInput } from "./fact-rules";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const found: CvFactInput[] = [
  { kind: "experience", text: "Backend Engineer, Kuzey Lojistik (Jul 2024 – Present)", quote: "Backend Engineer, Kuzey Lojistik", currentRole: "Backend Engineer" },
  { kind: "project", text: "Job queue in TypeScript with retries.", quote: "Job queue in TypeScript" },
  { kind: "skill", text: "Go, SQL", quote: "Go, SQL" },
  { kind: "education", text: "BSc Computer Engineering, Example University (2020 – 2024)", quote: "BSc Computer Engineering" },
];

describe.skipIf(!enabled)("facts about a person on PostgreSQL", () => {
  let db: typeof import("../db/client")["db"];
  let pool: typeof import("../db/client")["pool"];
  let schema: typeof import("../db/schema");
  let facts: typeof import("./facts");
  let owner: string;
  let peer: string;
  const people: string[] = [];

  async function person() {
    const id = randomUUID();
    await db.insert(schema.user).values({ id, name: "Synthetic Candidate", email: id + "@example.invalid" });
    people.push(id);
    return id;
  }
  const texts = async (userId = owner) => (await facts.listFacts(db, userId)).map(({ text }) => text);

  beforeAll(async () => {
    ({ db, pool } = await import("../db/client"));
    schema = await import("../db/schema");
    facts = await import("./facts");
  });
  beforeEach(async () => { owner = await person(); peer = await person(); });
  afterAll(async () => {
    for (const id of people) await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  });

  it("saves each fact as its own record, which job ranking, forms, the chat and the export all read", async () => {
    expect(await facts.saveCvFacts(db, owner, found)).toEqual({ ok: true, saved: 4 });
    expect((await facts.listFacts(db, owner)).map(({ kind, label, text, fromCv, quote }) => ({ kind, label, text, fromCv, quote }))).toEqual(found.map(({ kind, text, quote }, index) =>
      ({ kind, text, quote, fromCv: true, label: ["Work experience", "Project", "Skills", "Education"][index] })));
    const [profile] = await db.select().from(schema.candidateProfiles).where(eq(schema.candidateProfiles.userId, owner));

    const { approvedProfileText } = await import("../jobs/profile-text");
    const ranking = (await approvedProfileText(db, profile!.id))!.text;
    const { readApprovedFacts } = await import("../applications/facts");
    const { draftFacts } = await import("../applications/drafts");
    const approved = await readApprovedFacts(db, owner);
    expect(approved.work?.role).toBe("Backend Engineer");
    const form = draftFacts(approved).map(({ text }) => text);
    const { readProfile } = await import("../chat/tools/profile");
    const read = readProfile.read("{}");
    const chat = read.ok ? await read.run({ db, userId: owner, caller: { preferences: { get: () => Promise.resolve({ answers: [] }) } } } as unknown as Parameters<typeof read.run>[0]) : null;
    const { exportChunks } = await import("../account/export");
    let file = "";
    await db.transaction(async (tx) => { for await (const chunk of exportChunks(tx, owner)) file += chunk; });
    for (const { text } of found) {
      expect(ranking).toContain(text);
      expect(form).toContain(text);
      expect(JSON.stringify(chat)).toContain(text);
      expect(file).toContain(text);
    }
    expect(await texts(peer)).toEqual([]);
    await db.delete(schema.user).where(eq(schema.user.id, owner));
    expect((await pool.query("select 1 from portfolio_records where candidate_profile_id = $1", [profile!.id])).rowCount).toBe(0);
  });

  it("does not save a fact twice, also after an edit and from two tabs at once", async () => {
    await Promise.all([facts.saveCvFacts(db, owner, found), facts.saveCvFacts(db, owner, found)]);
    expect(await texts()).toHaveLength(4);
    const [job] = await facts.listFacts(db, owner);
    expect(await facts.editFact(db, owner, job!.id, "Backend Engineer at Kuzey Lojistik since July 2024")).toBe(true);
    expect(await facts.newFacts(db, owner, found)).toEqual([]);
    expect(await facts.saveCvFacts(db, owner, found.map((fact) => ({ ...fact, text: fact.text.toUpperCase() })))).toEqual({ ok: true, saved: 0 });
    // The edited fact keeps its place, its quote and the job title it still names.
    const after = await facts.listFacts(db, owner);
    expect(after[0]).toMatchObject({ text: "Backend Engineer at Kuzey Lojistik since July 2024", quote: found[0]!.quote, kind: "experience" });
    expect((await facts.readWorkFacts(db, owner)).role).toBe("Backend Engineer");
    await facts.editFact(db, owner, after[0]!.id, "I work at Kuzey Lojistik");
    expect((await facts.readWorkFacts(db, owner)).role).toBeNull();
  });

  it("offers a fact again once it was removed, and only its owner can change it", async () => {
    await facts.saveCvFacts(db, owner, found);
    const [job] = await facts.listFacts(db, owner);
    expect(await facts.removeFact(db, peer, job!.id)).toBe(false);
    expect(await facts.editFact(db, peer, job!.id, "Something else")).toBe(false);
    expect(await facts.removeFact(db, owner, job!.id)).toBe(true);
    expect(await facts.removeFact(db, owner, job!.id)).toBe(false);
    expect(await texts()).toEqual(found.slice(1).map(({ text }) => text));
    expect(await facts.newFacts(db, owner, found)).toEqual([found[0]]);
    expect(await db.transaction((tx) => facts.ownsApprovedFacts(tx, owner, [job!.id]))).toBe(false);
  });

  it("saves all or nothing at the limit", async () => {
    const many = Array.from({ length: maxFacts - 2 }, (_, index): CvFactInput => ({ kind: "project", text: `Project number ${index}`, quote: "" }));
    expect((await facts.saveCvFacts(db, owner, many)).ok).toBe(true);
    expect(await facts.saveCvFacts(db, owner, found)).toEqual({ ok: false, room: 2 });
    expect(await texts()).toHaveLength(maxFacts - 2);
    expect((await facts.saveCvFacts(db, owner, found.slice(0, 2))).ok).toBe(true);
    expect(await facts.addFact(db, owner, "One fact too many")).toBeNull();
  });

  it("moves the three facts people saved before, keeps the ids drafts point at, and does it once", async () => {
    const old = { v: 1, approvedAt: new Date().toISOString(), facts: { role: "Data analyst", skills: "Python, SQL", project: "" } };
    const [profile] = await db.insert(schema.candidateProfiles).values({ userId: owner, profileData: { [applicationCvKey]: old, [applicationContactKey]: { kept: true } } }).returning();
    const copy = (kind: string, description: string) => ({ candidateProfileId: profile!.id, kind, title: "Skills", description, userApproved: true });
    const [current, stale] = await db.insert(schema.portfolioRecords).values([copy("cv_skills", "Python, SQL"), copy("cv_project", "Removed later"), copy("statement", "Typed by hand")]).returning();
    const [untouched] = await db.insert(schema.candidateProfiles).values({ userId: peer, profileData: { note: "x" } }).returning();

    const statements = (await readFile(new URL("../../drizzle/0006_move_cv_facts.sql", import.meta.url), "utf8")).split("--> statement-breakpoint");
    for (let run = 0; run < 2; run++) for (const statement of statements) await pool.query(statement);

    const moved = await facts.listFacts(db, owner);
    expect(moved.map(({ kind, text }) => [kind, text]).sort()).toEqual([["experience", "Data analyst"], ["skill", "Python, SQL"], ["statement", "Typed by hand"]]);
    expect(moved.find(({ kind }) => kind === "skill")?.id).toBe(current!.id);
    expect(moved.some(({ id }) => id === stale!.id)).toBe(false);
    expect((await facts.readWorkFacts(db, owner)).role).toBe("Data analyst");
    const [after] = await db.select().from(schema.candidateProfiles).where(eq(schema.candidateProfiles.id, profile!.id));
    expect(after!.profileData).toEqual({ [applicationContactKey]: { kept: true } });
    expect((await db.select().from(schema.candidateProfiles).where(eq(schema.candidateProfiles.id, untouched!.id)))[0]!.profileData).toEqual({ note: "x" });
  });
});
