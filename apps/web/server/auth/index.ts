import { randomUUID } from "node:crypto";

import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";

import { db } from "@/server/db/client";
import * as schema from "@/server/db/schema";

import { getAuthRuntimeConfig } from "./config";

const config = getAuthRuntimeConfig();

export const auth = betterAuth({
  appName: "Karera",
  baseURL: config.baseURL,
  basePath: "/api/auth",
  secret: config.secret,
  trustedOrigins: config.trustedOrigins,

  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
  },

  socialProviders: config.google
    ? {
        google: {
          clientId: config.google.clientId,
          clientSecret: config.google.clientSecret,
        },
      }
    : {},

  account: {
    encryptOAuthTokens: true,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },

  rateLimit: {
    enabled: true,
    storage: "database",
    modelName: "rateLimit",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 8 },
      "/sign-up/email": { window: 60, max: 5 },
      "/forget-password": { window: 60, max: 3 },
    },
  },

  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    database: {
      generateId: () => randomUUID(),
    },
    ipAddress: {
      ipAddressHeaders: config.trustedIpHeader ? [config.trustedIpHeader] : [],
      ipv6Subnet: 56,
    },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
