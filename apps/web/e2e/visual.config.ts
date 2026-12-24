import { defineConfig } from "@playwright/test";

import base from "./playwright.config";

// Everything on the page is dated from here. Far ahead, so nothing in the example data runs out.
process.env.KARERA_E2E_CLOCK ??= "2030-01-15T09:00:00.000Z";

export default defineConfig({
  ...base,
  testDir: "./visual",
  snapshotPathTemplate: "{testDir}/baselines/{arg}{ext}",
  expect: { ...base.expect, toHaveScreenshot: { animations: "disabled", caret: "hide", scale: "css", maxDiffPixelRatio: 0.001 } },
  reporter: [["list"], ["html", { open: "never", outputFolder: "../playwright-report" }]],
});
