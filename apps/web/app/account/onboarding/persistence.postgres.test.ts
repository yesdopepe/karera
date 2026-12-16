import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "../../../server/db/client";
import * as schema from "../../../server/db/schema";
import type { TRPCContext } from "../../../server/trpc/context";

import { applicationContactKey, applicationCvKey, searchPreferencesKey } from "../application-preview/profile/private-keys";
import { onboardingFixturePoolOptions } from "./fixture-postgres";

const fixture = vi.hoisted(() => ({
  db: undefined as Database | undefined,
  getSession: vi.fn<() => Promise<{ user: { id: string } } | null>>(),
  revalidatePath: vi.fn(),
}));
vi.mock("@/server/db/client", () => ({ get db() { return fixture.db; } }));
vi.mock("@/server/db/schema", () => import("../../../server/db/schema"));
vi.mock("@/server/auth/session", () => ({ getServerSession: fixture.getSession }));
vi.mock("@/app/account/application-preview/profile/private-keys", () => import("../application-preview/profile/private-keys"));
vi.mock("next/cache", () => ({ revalidatePath: fixture.revalidatePath }));

const enabled = process.env.KARERA_RUN_ONBOARDING_STORE_TEST === "1";
const state = { status: "idle", message: "" } as const;
function form(values: Record<string, string>) {
  const value = new FormData();
  for (const [name, item] of Object.entries(values)) value.set(name, item);
  return value;
}

describe.skipIf(!enabled)("onboarding private preferences on disposable PostgreSQL", () => {
  const owner = randomUUID();
  const peer = randomUUID();
  const users = new Map<string, string>();
  let pool: Pool;
  let actions: typeof import("./actions");
  let persistence: typeof import("./persistence");
  let profileRouter: typeof import("../../../server/trpc/routers/profile")["profileRouter"];
  const contacts = { fixture: "approved contact" };
  const facts = { fixture: "approved work fact" };
  const profileFields = { headline: "Fixture engineer", location: "Fixture location" };
  const choices = { role: "Software engineer", location: "İstanbul", workMode: "hybrid" } as const;

  beforeAll(async () => {
    pool = new Pool({ ...onboardingFixturePoolOptions(process.env), max: 2, connectionTimeoutMillis: 3_000 });
    fixture.db = drizzle({ client: pool, schema });
    actions = await import("./actions");
    persistence = await import("./persistence");
    ({ profileRouter } = await import("../../../server/trpc/routers/profile"));
    for (const id of [owner, peer]) {
      const address = id + "@example.invalid";
      await pool.query('insert into "user" (id, email, name) values ($1, $2, $3)', [id, address, "Synthetic onboarding account"]);
      users.set(id, address);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    try {
      for (const [id, address] of users) {
        await pool.query('delete from "user" where id=$1 and email=$2', [id, address]);
      }
    } finally { await pool.end(); }
  });

  const setActor = (id: string | null) => fixture.getSession.mockResolvedValue(id ? { user: { id } } : null);
  const rawProfile = async (userId: string) => (await pool.query(
    "select headline, location, profile_data from candidate_profiles where user_id=$1", [userId],
  )).rows[0] ?? null;

  it("writes only valid signed-in choices, isolates owners, and preserves other profile namespaces", async () => {
    await pool.query("insert into candidate_profiles (user_id, headline, location, profile_data) values ($1, $2, $3, $4)",
      [owner, profileFields.headline, profileFields.location, { ordinary: "old", [applicationContactKey]: contacts, [applicationCvKey]: facts }]);
    const original = await rawProfile(owner);
    expect(await persistence.getSearchPreferences(owner)).toBeNull();
    expect(await persistence.getSearchPreferences(peer)).toBeNull();
    setActor(null);
    expect((await actions.saveSearchPreferences(state, form(choices))).status).toBe("error");
    expect((await actions.removeSearchPreferences(state, form({ confirmation: "REMOVE_SEARCH_PREFERENCES" }))).status).toBe("error");
    expect(await rawProfile(owner)).toEqual(original);
    expect(fixture.revalidatePath).not.toHaveBeenCalled();

    setActor(peer);
    expect((await actions.saveSearchPreferences(state, form({ ...choices, userId: owner }))).status).toBe("error");
    expect(await rawProfile(peer)).toBeNull();
    expect((await actions.saveSearchPreferences(state, form({ role: "Designer", location: "", workMode: "remote" }))).status).toBe("success");
    expect(await persistence.getSearchPreferences(peer)).toEqual({ role: "Designer", location: "", workMode: "remote" });
    expect(await rawProfile(owner)).toEqual(original);

    setActor(owner);
    expect((await actions.saveSearchPreferences(state, form(choices))).status).toBe("success");
    expect(await persistence.getSearchPreferences(owner)).toEqual(choices);
    expect(await rawProfile(owner)).toEqual({
      ...profileFields,
      profile_data: { ...original.profile_data, [searchPreferencesKey]: choices },
    });
    expect((await actions.removeSearchPreferences(state, form({ confirmation: "wrong" }))).status).toBe("error");
    expect(await persistence.getSearchPreferences(owner)).toEqual(choices);
    expect(fixture.revalidatePath).toHaveBeenCalledWith("/account/onboarding");

    function caller(id: string) {
      return profileRouter.createCaller({ db: fixture.db!, requestId: randomUUID(),
        session: { user: { id } } as TRPCContext["session"] });
    }
    expect((await caller(owner).get())?.profileData).toEqual({ ordinary: "old" });
    expect((await caller(peer).get())?.profileData).toEqual({});
    await expect(caller(owner).upsert({ profileData: { [searchPreferencesKey]: choices } }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await caller(owner).upsert({ profileData: { ordinary: "new" } })).profileData).toEqual({ ordinary: "new" });
    expect(await persistence.getSearchPreferences(owner)).toEqual(choices);

    expect((await actions.removeSearchPreferences(state, form({ confirmation: "REMOVE_SEARCH_PREFERENCES" }))).status).toBe("success");
    expect(await persistence.getSearchPreferences(owner)).toBeNull();
    expect(await persistence.getSearchPreferences(peer)).toMatchObject({ role: "Designer" });
    expect(await rawProfile(owner)).toEqual({
      ...profileFields, profile_data: { ordinary: "new", [applicationContactKey]: contacts, [applicationCvKey]: facts },
    });
  });
});
