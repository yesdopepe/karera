import { describe, expect, it } from "vitest";

import { onboardingFixturePoolOptions } from "./fixture-postgres";

const flags = { KARERA_DISPOSABLE_TEST_DB: "1", KARERA_RUN_ONBOARDING_STORE_TEST: "1" };
const local = { ...flags, KARERA_ONBOARDING_TEST_DB_PORT: "36655", DATABASE_URL: "postgresql://fixture:synthetic@127.0.0.1:36655/karera_test" };
const ci = { ...flags, CI: "true", GITHUB_ACTIONS: "true", DATABASE_URL: "postgresql://fixture:synthetic@127.0.0.1:5432/karera" };

describe("onboarding test DB connection policy", () => {
  it("accepts only the locally pinned port and explicit test database", () => {
    expect(onboardingFixturePoolOptions(local)).toEqual({
      host: "127.0.0.1", port: 36655, database: "karera_test", user: "fixture", password: "synthetic", ssl: false,
    });
    expect(() => onboardingFixturePoolOptions({ ...local, KARERA_ONBOARDING_TEST_DB_PORT: undefined })).toThrow();
    expect(() => onboardingFixturePoolOptions({ ...local, KARERA_ONBOARDING_TEST_DB_PORT: "36656" })).toThrow();
    expect(() => onboardingFixturePoolOptions({ ...local, DATABASE_URL: ci.DATABASE_URL })).toThrow();
  });

  it("accepts the exact disposable GitHub service only with both CI flags", () => {
    expect(onboardingFixturePoolOptions({ ...ci, KARERA_ONBOARDING_TEST_DB_PORT: "36655" })).toEqual({
      host: "127.0.0.1", port: 5432, database: "karera", user: "fixture", password: "synthetic", ssl: false,
    });
    expect(() => onboardingFixturePoolOptions({ ...ci, CI: "false" })).toThrow();
    expect(() => onboardingFixturePoolOptions({ ...ci, GITHUB_ACTIONS: "false" })).toThrow();
    expect(() => onboardingFixturePoolOptions({ ...ci, DATABASE_URL: local.DATABASE_URL })).toThrow();
    expect(() => onboardingFixturePoolOptions({ ...ci, DATABASE_URL: ci.DATABASE_URL.replace(":5432", ":5433") })).toThrow();
  });

  it("requires both disposable switches and rejects other URLs without constructing a connection", () => {
    for (const DATABASE_URL of [local.DATABASE_URL.replace("127.0.0.1", "localhost"),
      local.DATABASE_URL.replace("127.0.0.1", "db.example.invalid"),
      local.DATABASE_URL.replace("postgresql:", "https:"), local.DATABASE_URL + "?application_name=fixture",
      local.DATABASE_URL + "#fixture"]) {
      expect(() => onboardingFixturePoolOptions({ ...local, DATABASE_URL })).toThrow();
    }
    expect(() => onboardingFixturePoolOptions({ ...local, KARERA_DISPOSABLE_TEST_DB: "0" })).toThrow();
    expect(() => onboardingFixturePoolOptions({ ...local, KARERA_RUN_ONBOARDING_STORE_TEST: "0" })).toThrow();
  });
});
