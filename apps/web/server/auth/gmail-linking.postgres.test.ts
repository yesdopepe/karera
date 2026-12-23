import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { gmailScopes } from "../mail/rules";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1";
const origin = "http://localhost:3000";

describe.skipIf(!enabled)("connecting Gmail to a password account", () => {
  let auth: typeof import(".")["auth"];
  let db: typeof import("../db/client")["db"];
  let pool: typeof import("../db/client")["pool"];
  let schema: typeof import("../db/schema");
  let cookie = "";
  const email = randomUUID() + "@login.example.com";
  const googleEmail = randomUUID() + "@mail.example.com";
  const post = (path: string, body: object, withCookie = cookie) => auth.handler(new Request(origin + "/api/auth" + path, {
    method: "POST", headers: { "content-type": "application/json", origin, ...(withCookie ? { cookie: withCookie } : {}) }, body: JSON.stringify(body),
  }));
  const link = { provider: "google", scopes: Object.values(gmailScopes), callbackURL: "/account/campaigns", errorCallbackURL: "/account/campaigns", additionalParams: { access_type: "offline", prompt: "consent" } };
  const cookiesOf = (response: Response) => response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");

  beforeAll(async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "linking-tests-only-not-a-real-secret-value");
    vi.stubEnv("BETTER_AUTH_URL", origin);
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    ({ auth } = await import("."));
    ({ db, pool } = await import("../db/client"));
    schema = await import("../db/schema");
    const signedUp = await post("/sign-up/email", { email, password: randomUUID(), name: "Synthetic Person" }, "");
    expect(signedUp.status).toBe(200);
    cookie = cookiesOf(signedUp);
  }, 60_000);
  afterAll(async () => {
    await db.delete(schema.user).where(eq(schema.user.email, email));
    await pool.end();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("links a different Google address, encrypts its tokens and keeps no ID token", async () => {
    const started = await post("/link-social", link);
    expect(started.status).toBe(200);
    const google = new URL((await started.json() as { url: string }).url);
    expect(google.hostname).toBe("accounts.google.com");
    expect(google.searchParams.get("access_type")).toBe("offline");
    const scopes = google.searchParams.get("scope")?.split(" ") ?? [];
    expect(scopes).toEqual(expect.arrayContaining(Object.values(gmailScopes)));

    const claims = { sub: randomUUID(), email: googleEmail, email_verified: true, name: "Synthetic Person" };
    vi.stubGlobal("fetch", async () => Response.json({
      access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3600, token_type: "Bearer", scope: scopes.join(" "),
      id_token: [{ alg: "none" }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".x",
    }));
    const back = await auth.handler(new Request(`${origin}/api/auth/callback/google?code=synthetic&state=${google.searchParams.get("state")}`, {
      headers: { cookie: [cookie, cookiesOf(started)].join("; ") },
    }));
    expect(back.status).toBe(302);
    expect(new URL(back.headers.get("location") ?? "", origin).search).toBe("");

    const [owner] = await db.select().from(schema.user).where(eq(schema.user.email, email));
    const rows = await db.select().from(schema.account).where(eq(schema.account.userId, owner!.id));
    const row = rows.find(({ providerId }) => providerId === "google");
    expect(rows.map(({ providerId }) => providerId).sort()).toEqual(["credential", "google"]);
    expect(row).toMatchObject({ accountId: claims.sub, idToken: null });
    expect(row?.accessToken).toBeTruthy();
    expect(JSON.stringify(row)).not.toMatch(/synthetic-(access|refresh)/);
    expect(await db.select().from(schema.user).where(eq(schema.user.email, googleEmail))).toEqual([]);
  });

  it("needs a session, and never hands tokens to the browser", async () => {
    expect((await post("/link-social", link, "")).status).toBe(401);
    for (const path of ["/get-access-token", "/refresh-token", "/unlink-account"]) expect((await post(path, { providerId: "google" })).status, path).toBe(404);
  });
});
