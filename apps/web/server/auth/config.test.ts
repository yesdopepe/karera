import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAuthRuntimeConfig } from "./config";

const previewHost = "karera-preview.vercel.app";
const branchHost = "karera-git-greenhouse-phishbusts-projects.vercel.app";

beforeEach(() => {
  for (const name of [
    "BETTER_AUTH_URL",
    "NEXT_PUBLIC_APP_URL",
    "AUTH_TRUSTED_ORIGINS",
    "AUTH_TRUSTED_IP_HEADER",
    "VERCEL",
    "VERCEL_ENV",
    "VERCEL_URL",
    "VERCEL_BRANCH_URL",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
  ]) {
    vi.stubEnv(name, undefined);
  }
  vi.stubEnv("BETTER_AUTH_SECRET", "local-auth-config-test-not-a-secret");
});

afterEach(() => vi.unstubAllEnvs());

describe("deployment auth configuration", () => {
  it("trusts only the exact deployment origin and Vercel-overwritten client IP header", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", previewHost);
    expect(getAuthRuntimeConfig()).toMatchObject({
      baseURL: "https://" + previewHost,
      trustedOrigins: ["https://" + previewHost],
      trustedIpHeader: "x-forwarded-for",
    });
  });

  it("trusts the exact generated branch alias on Preview without changing the canonical origin", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", previewHost);
    vi.stubEnv("VERCEL_BRANCH_URL", branchHost);
    expect(getAuthRuntimeConfig()).toMatchObject({
      baseURL: "https://" + previewHost,
      trustedOrigins: ["https://" + previewHost, "https://" + branchHost],
    });
  });

  it.each([
    "karera-git-preview.vercel.app.example.invalid",
    "karera-git-preview.evil.invalid",
    "karera-git-preview.example.invalid@karera-git-preview.vercel.app",
    "karera-git-preview.vercel.app:3000",
    "karera-git-preview.vercel.app/path",
    "*.vercel.app",
    "https://karera-git-preview.vercel.app",
    "karera-production.vercel.app",
  ])("ignores invalid Preview branch alias %s", (invalidHost) => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", previewHost);
    vi.stubEnv("VERCEL_BRANCH_URL", invalidHost);
    expect(getAuthRuntimeConfig().trustedOrigins).toEqual(["https://" + previewHost]);
  });

  it("lets the two exact Preview hosts reach signup validation without trusting another branch", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", previewHost);
    vi.stubEnv("VERCEL_BRANCH_URL", branchHost);
    const { baseURL, secret, trustedOrigins } = getAuthRuntimeConfig();
    const database = { user: [], session: [], account: [], verification: [] };
    const { handler } = betterAuth({
      baseURL,
      basePath: "/api/auth",
      secret,
      trustedOrigins,
      database: memoryAdapter(database),
      emailAndPassword: { enabled: true, minPasswordLength: 12 },
      logger: { disabled: true },
      // Better Auth disables origin checks by default in tests.
      advanced: { disableOriginCheck: false },
    });
    const signUp = (host: string, origin: string, fetchSite: string) => handler(new Request(
      host + "/api/auth/sign-up/email",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          "sec-fetch-site": fetchSite,
          "sec-fetch-mode": "cors",
          "sec-fetch-dest": "empty",
        },
        body: JSON.stringify({ name: "Synthetic QA", email: "qa@example.invalid", password: "short" }),
      },
    ));

    for (const origin of [baseURL, "https://" + branchHost]) {
      const response = await signUp(origin, origin, "same-origin");
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ code: "PASSWORD_TOO_SHORT" });
    }
    const rejected = await signUp(baseURL, "https://other-git-preview.vercel.app", "cross-site");
    expect(rejected.status).toBe(403);
    await expect(rejected.json()).resolves.toMatchObject({ code: "INVALID_ORIGIN" });
    expect(database).toEqual({ user: [], session: [], account: [], verification: [] });
  });

  it("preserves explicit Preview base URL and deduplicates configured origins", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", previewHost);
    vi.stubEnv("VERCEL_BRANCH_URL", branchHost);
    vi.stubEnv("BETTER_AUTH_URL", "https://preview.example.com");
    vi.stubEnv("AUTH_TRUSTED_ORIGINS", "https://" + branchHost);
    expect(getAuthRuntimeConfig()).toMatchObject({
      baseURL: "https://preview.example.com",
      trustedOrigins: ["https://preview.example.com", "https://" + branchHost],
    });
  });

  it("uses explicit origin and trusted proxy configuration ahead of Vercel defaults", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_BRANCH_URL", branchHost);
    vi.stubEnv("VERCEL_URL", previewHost);
    vi.stubEnv("BETTER_AUTH_URL", "https://karera.example.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://other.example.com");
    vi.stubEnv("AUTH_TRUSTED_ORIGINS", "https://demo.example.com, https://karera.example.com");
    vi.stubEnv("AUTH_TRUSTED_IP_HEADER", " x-real-ip ");
    expect(getAuthRuntimeConfig()).toMatchObject({
      baseURL: "https://karera.example.com",
      trustedOrigins: ["https://karera.example.com", "https://demo.example.com"],
      trustedIpHeader: "x-real-ip",
    });
  });

  it("keeps proxy headers and branch aliases out of non-hosted configuration", () => {
    vi.stubEnv("VERCEL_BRANCH_URL", branchHost);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", previewHost);
    expect(getAuthRuntimeConfig()).toMatchObject({
      baseURL: "http://localhost:3000",
      trustedOrigins: ["http://localhost:3000"],
      trustedIpHeader: null,
    });
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "development");
    expect(getAuthRuntimeConfig()).toMatchObject({
      trustedOrigins: ["http://localhost:3000"],
      trustedIpHeader: null,
    });
  });
});
