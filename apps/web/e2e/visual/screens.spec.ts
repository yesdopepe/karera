import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";

import { teach } from "../support/chat";
import { cvReading, exampleCv } from "../support/cv";
import { addExampleData, preferenceQuestions } from "../support/example-data";
import { layoutProblems } from "../support/layout";
import { origin } from "../support/settings";
import { expect, expectAccessible, ready, signUp, test } from "../support/test";

type Example = Awaited<ReturnType<typeof addExampleData>>;
type Screen = { name: string; path: string | ((example: Example) => string); who: "visitor" | "new" | "starting" | "busy"; prepare?: (page: Page) => Promise<void> };

async function chooseCv(page: Page) {
  await page.getByLabel("Choose your CV").setInputFiles(exampleCv);
  await page.getByLabel(/Keep example-cv.pdf/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("button", { name: "Suggest facts from my CV" })).toBeVisible();
}
async function suggestFacts(page: Page) {
  await teach(cvReading);
  await page.getByRole("button", { name: "Suggest facts from my CV" }).click();
  await expect(page.getByRole("heading", { name: "Karera found 5 facts" })).toBeVisible();
  await page.getByText("In your CV", { exact: true }).first().click();
}

/** Every main screen. "new" is a person without data, "starting" is new for every picture because the steps before it save something, "busy" has the example data. */
const screens: Screen[] = [
  { name: "landing", path: "/", who: "visitor" },
  { name: "sign-in", path: "/sign-in", who: "visitor" },
  { name: "sign-up", path: "/sign-up", who: "visitor" },
  { name: "goodbye", path: "/goodbye", who: "visitor" },
  { name: "api", path: "/docs/api", who: "visitor" },
  { name: "assistant-empty", path: "/account/assistant", who: "new" },
  { name: "onboarding", path: "/account/onboarding", who: "new" },
  { name: "onboarding-facts", path: "/account/onboarding", who: "starting", prepare: chooseCv },
  { name: "onboarding-facts-found", path: "/account/onboarding", who: "starting", prepare: async (page) => { await chooseCv(page); await suggestFacts(page); } },
  { name: "jobs-empty", path: "/account/jobs", who: "new" },
  { name: "applications-empty", path: "/account/applications", who: "new" },
  { name: "saved-answers-empty", path: "/account/applications/saved-answers", who: "new" },
  { name: "campaigns-empty", path: "/account/campaigns", who: "new" },
  { name: "outreach-empty", path: "/account/outreach", who: "new" },
  { name: "activity-empty", path: "/account/activity", who: "new" },
  { name: "assistant", path: (example) => "/account/assistant/" + example.conversationId, who: "busy" },
  { name: "assistant-company", path: (example) => "/account/assistant/" + example.conversationId, who: "busy", prepare: async (page) => {
    await page.getByRole("button", { name: "Write to someone else" }).click();
    await page.getByRole("list", { name: "Example Robotics", exact: true }).evaluate((card) => card.scrollIntoView({ block: "start" }));
  } },
  { name: "assistant-form", path: (example) => "/account/assistant/" + example.conversationId, who: "busy", prepare: (page) => page.getByRole("button", { name: "Open form" }).click() },
  { name: "assistant-emails", path: (example) => "/account/assistant/" + example.conversationId, who: "busy", prepare: (page) => page.getByRole("button", { name: "Review email" }).click() },
  { name: "jobs", path: "/account/jobs", who: "busy" },
  { name: "applications", path: "/account/applications", who: "busy" },
  { name: "application-review", path: (example) => "/account/applications/" + example.applicationId, who: "busy" },
  { name: "application-sent", path: (example) => "/account/applications/" + example.sentApplicationId, who: "busy" },
  { name: "application-waiting", path: (example) => "/account/applications/" + example.waitingApplicationId, who: "busy" },
  { name: "saved-answers", path: "/account/applications/saved-answers", who: "busy" },
  { name: "campaigns", path: "/account/campaigns", who: "busy" },
  { name: "campaign-draft", path: (example) => "/account/campaigns/" + example.draftCampaignId, who: "busy" },
  { name: "campaign-running", path: (example) => "/account/campaigns/" + example.runningCampaignId, who: "busy" },
  { name: "outreach", path: "/account/outreach", who: "busy" },
  { name: "company", path: (example) => "/account/outreach/" + example.researchId, who: "busy" },
  { name: "activity", path: "/account/activity", who: "busy" },
  { name: "settings-profile", path: "/account/settings/profile", who: "busy" },
  { name: "settings-profile-empty", path: "/account/settings/profile", who: "new" },
  { name: "settings-profile-failed", path: "/account/settings/profile", who: "new", prepare: async (page) => {
    await teach({ when: "outage at the model", replies: [{ status: 503 }] });
    await page.getByLabel("CV text").fill("I worked through an outage at the model");
    await page.getByRole("button", { name: "Suggest facts from this text" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "did not answer" })).toBeVisible();
  } },
  { name: "settings-preferences", path: "/account/settings/preferences", who: "busy" },
  { name: "settings-connections", path: "/account/settings/connections", who: "busy" },
  { name: "settings-privacy", path: "/account/settings/privacy", who: "busy" },
  { name: "delete-account", path: "/account/settings/privacy", who: "busy", prepare: async (page) => {
    await page.getByRole("button", { name: "Delete everything" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  } },
];
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

/** Fonts differ between systems, so pictures are compared on Linux only. Every other check runs everywhere. */
const comparable = process.platform === "linux";
const baselines = join(__dirname, "baselines");
const recorded = existsSync(baselines) && readdirSync(baselines).some((file) => file.endsWith(".png"));

const states: Partial<Record<Screen["who"], { cookies: Awaited<ReturnType<import("@playwright/test").BrowserContext["cookies"]>>; example?: Example }>> = {};
const now = new Date(process.env.KARERA_E2E_CLOCK ?? "");

for (const [size, viewport] of Object.entries(sizes)) for (const theme of ["light", "dark"] as const) test.describe(`${size} ${theme}`, () => {
  test.use({ viewport, colorScheme: theme, timezoneId: "Europe/Istanbul", locale: "en-GB" });

  for (const screen of screens) test(screen.name, async ({ page, context, database, browser }, info) => {
    // Everyone sees the same open jobs, so an empty list needs the examples gone. The next screen that needs them adds them again.
    if (screen.name === "jobs-empty") {
      await database.query(`delete from "user" where email = 'ada@example.com'`);
      await database.query("delete from jobs");
      await database.query("delete from job_boards");
      delete states.busy;
    }
    if (screen.who === "starting") delete states.starting;
    const state = states[screen.who] ??= await (async () => {
      if (screen.who === "visitor") return { cookies: [] };
      // Signs up once per person and worker. The name and address are part of the picture.
      const email = `${{ new: "deniz", starting: "deniz.starting", busy: "ada" }[screen.who]}@example.com`;
      await database.query('delete from "user" where email = $1', [email]);
      const own = await browser.newContext({ baseURL: origin });
      const { id } = await signUp(own.request, database, { email, name: screen.who === "busy" ? "Ada Example" : "Deniz Example" });
      if (screen.who === "busy") await teach(preferenceQuestions);
      const example = screen.who === "busy" ? await addExampleData(database, id, now) : undefined;
      // The list of devices shows when and where the person signed in.
      await database.query(`update "session" set "createdAt" = $2, "updatedAt" = $2, "userAgent" = $3 where "userId" = $1`,
        [id, now, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"]);
      const cookies = await own.cookies();
      await own.close();
      return { cookies, example };
    })();
    await context.addCookies(state.cookies);
    await page.clock.setFixedTime(now);
    await page.goto(typeof screen.path === "string" ? screen.path : screen.path(state.example!));
    await ready(page);
    await screen.prepare?.(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Everything has arrived once nothing is announced as busy.
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: /…$/ })).toHaveCount(0, { timeout: 20_000 });

    expect.soft(await layoutProblems(page), "layout problems").toEqual([]);
    await expectAccessible(page);

    // As tall as the page, so bars that stay on screen are drawn at its edges and not across its middle.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, height) });
    // No button is drawn as if the mouse were on it.
    await page.mouse.move(0, 0);
    // The clock of the server keeps running, so this one time differs from run to run.
    const mask = [page.getByText(/^About .* if you approve now$/)];
    const file = `${screen.name}-${size}-${theme}.png`;
    if (comparable && (recorded || info.config.updateSnapshots === "all" || info.config.updateSnapshots === "changed")) {
      await expect(page).toHaveScreenshot(file, { mask, maskColor: "#8a918c" });
    } else {
      await page.screenshot({ path: join(info.project.outputDir, "screens", file), animations: "disabled" });
      info.annotations.push({ type: "not compared", description: comparable ? "No picture has been accepted yet." : "Pictures are compared on Linux only." });
    }
  });
});
