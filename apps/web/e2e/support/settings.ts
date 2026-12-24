import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { localDatabaseUrl } from "../../scripts/local-database-url";

const port = (name: string, fallback: number) => Number(process.env[name] || fallback);

/** Every port can be moved, so two checkouts can run the tests at the same time. */
export const ports = { web: port("KARERA_E2E_PORT", 3180), worker: port("KARERA_E2E_WORKER_PORT", 3181), preference: port("KARERA_E2E_PREFERENCE_PORT", 3182) };
/** Stands in for the language model. See model.ts. */
export const modelOrigin = `http://127.0.0.1:${port("KARERA_E2E_MODEL_PORT", 3183)}`;
export const databasePort = port("KARERA_E2E_DB_PORT", 55_480);
export const origin = `http://localhost:${ports.web}`;
export const databaseUrl = localDatabaseUrl(databasePort, "karera_e2e");
/** CI tests the production build. Locally the development server is quicker to change. */
export const webMode = process.env.KARERA_E2E_WEB === "production" ? "production" : "dev";
/** Where results go, inside apps/web. Give each run its own when several run at the same time. */
export const results = process.env.KARERA_E2E_RESULTS?.trim() || "test-results";
/** Uses the installed Chrome when set, for example "chrome". Otherwise Playwright's own Chromium. */
export const channel = process.env.KARERA_BROWSER_CHANNEL?.trim() || undefined;

/** Starts the signing secret of every test run, so a test can recognise the secret anywhere. */
export const secretMark = "e2e-secret-";

/**
 * Built from nothing instead of from process.env, so a developer's keys never
 * reach a test. No Gmail, Hunter or live submission is configured, and the
 * model is a program on this computer.
 */
export function testEnvironment(): Record<string, string | undefined> {
  const system = ["PATH", "Path", "SystemRoot", "SystemDrive", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramFiles",
    "ProgramFiles(x86)", "ComSpec", "PATHEXT", "LANG", "PLAYWRIGHT_BROWSERS_PATH", "KARERA_PYTHON", "CI"];
  return {
    ...Object.fromEntries(system.map((name) => [name, process.env[name]])),
    DATABASE_URL: databaseUrl, DATABASE_MIGRATION_URL: "", DATABASE_SSL_CA_BASE64: "", DATABASE_MAX_CONNECTIONS: "8",
    BETTER_AUTH_URL: origin, NEXT_PUBLIC_APP_URL: origin, BETTER_AUTH_SECRET: secretMark + randomBytes(32).toString("hex"), AUTH_TRUSTED_ORIGINS: "", AUTH_TRUSTED_IP_HEADER: "",
    GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", KARERA_HUNTER_API_KEY: "", KARERA_ASSISTANT_TOGETHER_API_KEY: secretMark + "model", KARERA_E2E_MODEL_ORIGIN: modelOrigin,
    KARERA_DELIVERY_MODE: "allowlist", DEMO_ALLOWED_RECIPIENTS: "", KARERA_APPLICATION_SUBMIT: "on", KARERA_BROWSER_CHANNEL: channel ?? "",
    // Reading 70 real job boards is not part of any test. offline.cjs refuses every outside address as well.
    KARERA_JOBS_ON_START: "0",
    ...(process.env.KARERA_E2E_CLOCK ? { KARERA_E2E_CLOCK: process.env.KARERA_E2E_CLOCK } : {}),
    // The model's address leads to the stand-in. The visual tests also fix the date. See clock.cjs.
    NODE_OPTIONS: [
      ...["offline.cjs", ...(process.env.KARERA_E2E_CLOCK ? ["clock.cjs"] : [])].map((file) => `--require "${join(__dirname, file).replaceAll("\\", "/")}"`),
      `--import=${pathToFileURL(join(__dirname, "model-reroute.mjs")).href}`,
    ].join(" "),
  };
}
