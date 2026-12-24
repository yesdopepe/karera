import { defineConfig } from "@playwright/test";

import { channel, origin, results, webMode } from "./support/settings";

// Starts the database, web app, worker and preference service by itself.
export default defineConfig({
  testDir: "./specs",
  outputDir: `../${results}`,
  globalSetup: "./support/global-setup.ts",
  // Pages are compiled on first use in development, and one account's work must not slow another's.
  workers: webMode === "production" ? 2 : 1,
  timeout: webMode === "production" ? 45_000 : 120_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "../playwright-report" }]] : "list",
  use: { baseURL: origin, channel, actionTimeout: 20_000, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", trace: "retain-on-failure", screenshot: "only-on-failure" },
});
