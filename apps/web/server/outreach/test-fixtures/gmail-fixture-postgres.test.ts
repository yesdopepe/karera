import { describe, expect, it } from "vitest";

import { gmailFixturePoolOptions } from "./gmail-fixture-postgres";

const fixtureEnv = {
  KARERA_DISPOSABLE_TEST_DB: "1",
  KARERA_RUN_GMAIL_DISPATCH_FIXTURE_TEST: "1",
  KARERA_GMAIL_DISPATCH_FIXTURE_DB_PORT: "36544",
};
const target = "postgresql://fixture:synthetic@127.0.0.1:36544/karera_test";
const expected = { host: "127.0.0.1", port: 36544, database: "karera_test", user: "fixture", password: "synthetic", ssl: false };

describe("the disposable Gmail fixture connection policy (no network)", () => {
  it("projects the two loopback literals and ignores ambient PG target and TLS preferences", () => {
    expect(gmailFixturePoolOptions({ ...fixtureEnv, DATABASE_URL: target, PGPORT: "5432", PGSSLMODE: "require" }))
      .toEqual(expected);
    expect(gmailFixturePoolOptions({ ...fixtureEnv, DATABASE_URL: target.replace("127.0.0.1", "[::1]") }))
      .toEqual({ ...expected, host: "::1" });
    expect(gmailFixturePoolOptions({ ...fixtureEnv, DATABASE_URL: target.replace("postgresql:", "postgres:") }))
      .toEqual(expected);
  });

  it.each([
    ["different scheme", target.replace("postgresql:", "http:")],
    ["hostname instead of a literal", target.replace("127.0.0.1", "localhost")],
    ["non-local hostname", target.replace("127.0.0.1", "db.example.invalid")],
    ["no port", target.replace(":36544", "")],
    ["different port", target.replace(":36544", ":36545")],
    ["different database", target.replace("karera_test", "karera")],
    ["missing credentials", target.replace("fixture:synthetic@", "")],
    ["URL parameters", target + "?application_name=fixture"],
    ["empty URL parameters", target + "?"],
    ["fragment", target + "#fixture"],
    ["trailing whitespace", target + "\n"],
  ])("rejects %s without creating a connection", (_description, DATABASE_URL) => {
    expect(() => gmailFixturePoolOptions({ ...fixtureEnv, DATABASE_URL })).toThrow(/disposable loopback PostgreSQL/);
  });

  it("requires both opt-ins and a local port declared separately", () => {
    for (const override of [{ KARERA_DISPOSABLE_TEST_DB: "0" }, { KARERA_RUN_GMAIL_DISPATCH_FIXTURE_TEST: "0" },
      { KARERA_GMAIL_DISPATCH_FIXTURE_DB_PORT: undefined }, { KARERA_GMAIL_DISPATCH_FIXTURE_DB_PORT: "65536" }]) {
      expect(() => gmailFixturePoolOptions({ ...fixtureEnv, DATABASE_URL: target, ...override })).toThrow();
    }
  });

  it("admits only the exact disposable service database and port in CI", () => {
    const ci = { ...fixtureEnv, CI: "true" };
    const DATABASE_URL = "postgresql://fixture:synthetic@127.0.0.1:5432/karera";
    expect(gmailFixturePoolOptions({ ...ci, DATABASE_URL })).toEqual({ ...expected, port: 5432, database: "karera" });
    expect(() => gmailFixturePoolOptions({ ...ci, DATABASE_URL: target })).toThrow();
    expect(() => gmailFixturePoolOptions({ ...ci, DATABASE_URL: DATABASE_URL.replace("5432", "36544") })).toThrow();
  });
});
