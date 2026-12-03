import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAuthRuntimeConfig } from "./config";

const previewHost = "karera-preview.vercel.app";

beforeEach(() => {
  for (const name of [
    "BETTER_AUTH_URL",
    "NEXT_PUBLIC_APP_URL",
    "AUTH_TRUSTED_ORIGINS",
    "AUTH_TRUSTED_IP_HEADER",
    "VERCEL",
    "VERCEL_ENV",
    "VERCEL_URL",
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

  it("uses explicit origin and trusted proxy configuration ahead of Vercel defaults", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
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

  it("keeps proxy headers opt-in off Vercel and during local Vercel development", () => {
    vi.stubEnv("VERCEL_URL", previewHost);
    expect(getAuthRuntimeConfig()).toMatchObject({
      baseURL: "http://localhost:3000",
      trustedOrigins: ["http://localhost:3000"],
      trustedIpHeader: null,
    });
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "development");
    expect(getAuthRuntimeConfig().trustedIpHeader).toBeNull();
  });
});
