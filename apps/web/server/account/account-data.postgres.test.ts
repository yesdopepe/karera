import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { TableFiller } from "./test-fixtures/fill-tables";
import { FakeGoogle } from "../campaigns/test-fixtures/fake-google";
import { seedGmail, seedUser } from "../campaigns/test-fixtures/seed";
import type { OwnedTable } from "./ownership";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const secret = "account-tests-only-not-a-real-secret-value";

describe.skipIf(!enabled)("a person's data on PostgreSQL", () => {
  let database: typeof import("../db/client");
  let ownership: typeof import("./ownership");
  let erase: typeof import("./erase");
  let exporting: typeof import("./export");
  let deletion: typeof import("./delete-account");
  let connection: typeof import("../mail/connection");
  let queue: typeof import("../queue/client");
  let boss: ReturnType<typeof import("../queue/client").createBoss>;
  let tables: OwnedTable[];

  beforeAll(async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", secret);
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    vi.stubEnv("DATABASE_MAX_CONNECTIONS", "6");
    database = await import("../db/client");
    ownership = await import("./ownership");
    erase = await import("./erase");
    exporting = await import("./export");
    deletion = await import("./delete-account");
    connection = await import("../mail/connection");
    queue = await import("../queue/client");
    boss = queue.createBoss({ worker: true });
    await boss.start();
    await boss.createQueue("outreach.send", { policy: "exclusive", retryLimit: 0 });
    tables = await ownership.ownedTables(database.db);
  }, 60_000);
  afterAll(async () => {
    await (await queue.queueClient()).stop({ graceful: false }).catch(() => undefined);
    await boss.stop({ graceful: false });
    await database.pool.end();
    vi.unstubAllEnvs();
  });

  /** Looks for a value in every row of every table in the database, whatever the table is called. */
  async function tablesMentioning(values: string[]) {
    const { rows } = await database.pool.query<{ schema: string; table: string }>(`
      select schemaname as schema, tablename as table from pg_tables where schemaname not in ('pg_catalog', 'information_schema')`);
    // jsonb writes binary columns as hex.
    const needles = values.flatMap((value) => [value, Buffer.from(value).toString("hex")]);
    const found: string[] = [];
    for (const { schema, table } of rows) {
      const { rowCount } = await database.pool.query(
        `select 1 from "${schema}"."${table}" t where exists (select 1 from unnest($1::text[]) needle where position(needle in to_jsonb(t)::text) > 0) limit 1`, [needles]);
      if (rowCount) found.push(schema === "public" ? table : `${schema}.${table}`);
    }
    return found.sort();
  }

  async function fullPerson(filler: TableFiller) {
    const person = await filler.person(tables, "mark-" + randomUUID().slice(0, 8), [
      { table: "audit_events", values: (own) => ({ user_id: own("user").id }) },
      ...["checkpoints", "checkpoint_blobs", "checkpoint_writes"].map((table) => ({
        table: "karera_agent." + table, values: (own: (name: string) => Record<string, unknown>) => ({ thread_id: own("karera_agent.application_run_owners").run_id }),
      })),
    ]);
    const messageId = (await database.pool.query<{ id: string }>(
      "select m.id from messages m join campaigns c on c.id = m.campaign_id where c.user_id = $1", [person.userId])).rows[0]!.id;
    await queue.enqueue("outreach.send", { messageId }, { key: messageId });
    const { claimUsage } = await import("../llm/usage");
    await claimUsage(database.db, person.userId, { purpose: "test", limit: 1, windowSeconds: 60 });
    await database.pool.query(`insert into verification (id, identifier, value, "expiresAt") values ($1, 'oauth-state', $2, now())`,
      [randomUUID(), JSON.stringify({ link: { email: person.email, userId: person.userId } })]);
    await database.pool.query("insert into job_boards (provider, slug, company, added_by_user_id) values ('lever', $1, 'Example', $2)", [randomUUID(), person.userId]);
    return { ...person, needles: [person.userId, person.email, person.email.split("@")[0]!, erase.usageHash(person.userId), ...person.ids] };
  }

  it("classifies every column that points at a person", async () => {
    const keys = await ownership.foreignKeys(database.db);
    const loose = keys.filter((key) => key.targetTable === "user" && !tables.some(({ schema, table }) => schema === key.schema && table === key.table));
    // A new entry here needs a decision: cascade with the account, or a shared record that only forgets the id.
    expect(loose.map((key) => `${key.table}.${key.column}`)).toEqual(ownership.sharedRecords);
    expect(loose.every((key) => key.onDelete === "set null")).toBe(true);
    const { rows } = await database.pool.query<{ column: string }>(`select table_name || '.' || column_name as column from information_schema.columns
      where table_schema in ('public', 'karera_agent') and lower(column_name) in ('user_id', 'userid', 'owner_id', 'ownerid', 'added_by_user_id')`);
    const linked = new Set(keys.map((key) => `${key.table}.${key.column}`));
    expect(rows.filter(({ column }) => !linked.has(column))).toEqual([]);
  });

  it("deletes one person from every table and leaves everyone else alone", async () => {
    const filler = new TableFiller(database.pool, await ownership.foreignKeys(database.db));
    const alice = await fullPerson(filler);
    const bob = await fullPerson(filler);
    const before = await tablesMentioning(bob.needles);
    // Proves that the search can find a row in each personal table, and in the shared ones.
    expect(await tablesMentioning(alice.needles)).toEqual(expect.arrayContaining(
      [...tables.map(({ name }) => name), "job_boards", "rateLimit", "verification"]));
    expect(before.some((name) => name.startsWith("karera_queue."))).toBe(true);

    expect(await erase.eraseUser(database.db, alice.userId)).toEqual({ deleted: true });

    expect(await tablesMentioning(alice.needles)).toEqual([]);
    expect(await tablesMentioning(bob.needles)).toEqual(before);
    expect(await erase.eraseUser(database.db, alice.userId)).toEqual({ deleted: false });
    await erase.eraseUser(database.db, bob.userId);
  }, 60_000);

  it("covers a personal table that did not exist when the code was written", async () => {
    await database.pool.query(`create table later_notes (id uuid primary key default gen_random_uuid(), user_id text not null references "user"(id) on delete cascade, note text);
      create table later_note_parts (id uuid primary key default gen_random_uuid(), note_id uuid not null references later_notes(id) on delete cascade, body text)`);
    try {
      const { userId } = await seedUser(database.db);
      await database.pool.query("with n as (insert into later_notes (user_id, note) values ($1, 'later-canary') returning id) insert into later_note_parts (note_id, body) select id, 'later-canary-part' from n", [userId]);
      const text = await new Response(exporting.exportStream(userId)).text();
      const { data } = JSON.parse(text) as { data: Record<string, unknown[]> };
      expect(data.later_note_parts).toMatchObject([{ body: "later-canary-part" }]);
      await erase.eraseUser(database.db, userId);
      expect(await tablesMentioning(["later-canary"])).toEqual([]);
    } finally {
      await database.pool.query("drop table later_note_parts, later_notes");
    }
  });

  it("exports every personal table, without keys to the account and without anyone else's rows", async () => {
    const filler = new TableFiller(database.pool, await ownership.foreignKeys(database.db));
    const alice = await fullPerson(filler);
    const bob = await fullPerson(filler);
    const text = await new Response(exporting.exportStream(alice.userId)).text();
    const file = JSON.parse(text) as { format: string; notIncluded: string[]; data: Record<string, Record<string, unknown>[]> };
    expect(file.format).toBe("karera-export");
    expect(Object.keys(file.data).sort()).toEqual(tables.map(({ name }) => name).sort());
    expect(Object.entries(file.data).filter(([, rows]) => rows.length !== 1).map(([name]) => name)).toEqual([]);
    for (const needle of bob.needles) expect(text).not.toContain(needle);
    expect(Object.keys(file.data.account![0]!)).not.toEqual(expect.arrayContaining(["password"]));
    for (const rows of Object.values(file.data)) for (const row of rows) {
      expect(Object.keys(row).filter((key) => /token|password|secret/i.test(key))).toEqual([]);
    }
    expect(Buffer.from(String(file.data.candidate_resumes![0]!.bytes_base64), "base64").toString()).toContain("mark-");
    await erase.eraseUser(database.db, alice.userId);
    await erase.eraseUser(database.db, bob.userId);
  }, 60_000);

  describe("asking to delete the account", () => {
    const verifyPassword = async ({ hash, password }: { hash: string; password: string }) => hash === "not-a-password" && password === "correct password";
    const exists = async (userId: string) => Boolean((await database.pool.query(`select 1 from "user" where id = $1`, [userId])).rowCount);
    const offline = { revokeAll: async () => "none" as const };

    it("needs the password, however fresh the session is, and limits guesses", async () => {
      const { userId } = await seedUser(database.db);
      const ask = (password?: string) => deletion.deleteAccount({ db: database.db, mail: offline, verifyPassword }, { userId, signedInAt: new Date(), password });
      expect(await ask()).toEqual({ status: "password_required" });
      for (let guess = 0; guess < 5; guess += 1) expect(await ask("wrong " + guess)).toEqual({ status: "wrong_password" });
      expect(await ask("correct password")).toEqual({ status: "too_many_attempts" });
      expect(await exists(userId)).toBe(true);
      await database.pool.query(`delete from "rateLimit" where right("key", 64) = $1`, [erase.usageHash(userId)]);
      expect(await ask("correct password")).toEqual({ status: "deleted", googleAccess: "none" });
      expect(await exists(userId)).toBe(false);
    });

    it("asks a Google-only person to sign in again when the session is old", async () => {
      const { userId } = await seedUser(database.db);
      await database.pool.query(`update account set password = null, "providerId" = 'google', "accountId" = $2 where "userId" = $1`, [userId, randomUUID()]);
      const ask = (signedInAt: Date) => deletion.deleteAccount({ db: database.db, mail: offline, verifyPassword }, { userId, signedInAt });
      expect(await ask(new Date(Date.now() - deletion.recentSignInMs - 1_000))).toEqual({ status: "sign_in_again" });
      expect(await exists(userId)).toBe(true);
      expect(await ask(new Date())).toEqual({ status: "deleted", googleAccess: "none" });
    });

    it("ends Google's permission, and still deletes when Google does not answer", async () => {
      const google = await new FakeGoogle().start();
      try {
        const mail = connection.createGmailProvider(database.db, google.http);
        const ask = (userId: string) => deletion.deleteAccount({ db: database.db, mail, verifyPassword }, { userId, signedInAt: new Date(), password: "correct password" });
        const first = await seedUser(database.db);
        const linked = await seedGmail(database.db, google, first.userId, secret);
        expect(await ask(first.userId)).toEqual({ status: "deleted", googleAccess: "revoked" });
        expect(google.revokedTokens).toContain(linked.refreshToken);
        const second = await seedUser(database.db);
        await seedGmail(database.db, google, second.userId, secret);
        await google.stop();
        expect(await ask(second.userId)).toEqual({ status: "deleted", googleAccess: "unconfirmed" });
        expect(await exists(second.userId)).toBe(false);
      } finally {
        await google.stop().catch(() => undefined);
      }
    });
  });
});
