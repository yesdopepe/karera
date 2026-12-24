import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import assert from "node:assert/strict";
import type { Page } from "@playwright/test";

import { FakeGoogle } from "../../apps/web/server/campaigns/test-fixtures/fake-google";
import { evaluationEnv, startWeb, startWorker, until, webDir } from "./harness.mts";

/**
 * The whole feature the way a person uses it, in the installed Chrome: sign up,
 * connect a different Gmail address, read and edit two drafts, approve, watch
 * them leave, get a reply, see the follow-up cancelled, disconnect.
 */
const require = createRequire(join(webDir, "package.json"));
const { chromium } = require("@playwright/test") as typeof import("@playwright/test");
const { default: AxeBuilder } = require("@axe-core/playwright") as typeof import("@axe-core/playwright");

const port = Number(process.env.KARERA_EVAL_WEB_PORT ?? 3102);
const origin = `http://localhost:${port}`;
const shots = process.env.KARERA_EVAL_SHOTS;
const people = [{ email: "deniz@people.example.com", name: "Deniz Example" }, { email: "ada@people.example.com", name: "Ada Example" }];
const third = { email: "ege@people.example.com", name: "Ege Example" };
const fourth = { email: "lale@people.example.com", name: "Lale Example" };
const blocked = { email: "outsider@people.example.com", name: "Outside Person" };
const sender = "sender@mail.example.com";

const google = await new FakeGoogle().start();
const env = evaluationEnv(google, [...people, third, fourth, ...Array.from({ length: 5 }, (_, index) => ({ email: `crowd${index}@people.example.com` }))].map(({ email }) => email), origin);
Object.assign(process.env, env);
const { db, pool } = await import("../../apps/web/server/db/client");
const { seedDraft } = await import("../../apps/web/server/campaigns/test-fixtures/seed");

const serious: string[] = [];
async function look(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  for (const { id, impact, nodes } of violations) {
    if (impact === "serious" || impact === "critical") serious.push(`${name}: ${id} at ${nodes.map(({ target }) => target.join(" ")).join(", ")}`);
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(wide <= 0, `${name} scrolls sideways by ${wide}px`);
  await page.evaluate(() => window.scrollTo(0, 0));
  if (shots) await page.screenshot({ path: join(shots, name + ".png"), fullPage: true });
}

/** The server sends readable HTML first; a click only counts once React runs the page. */
async function running(page: Page) {
  await page.waitForFunction(() => Object.keys(document.querySelector("main button") ?? {}).some((key) => key.startsWith("__reactProps")));
}

/** Every page state in both sizes and both themes. */
async function lookEverywhere(page: Page, name: string) {
  for (const [size, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((value) => { document.documentElement.dataset.kareraTheme = value; }, theme);
      // Colours fade for a moment, and a half-faded button has no meaningful contrast.
      await page.waitForTimeout(300);
      await look(page, `${name}-${size}-${theme}`);
    }
  }
  await page.evaluate(() => { delete document.documentElement.dataset.kareraTheme; });
  await page.setViewportSize({ width: 1440, height: 900 });
}

if (shots) await mkdir(shots, { recursive: true });
const web = await startWeb(env, port);
const worker = await startWorker(env, port + 100);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
  let refuse = true;
  await context.route((url) => url.hostname !== "localhost", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "accounts.google.com") return route.abort();
    // Google's own consent page: the person first says no, then yes.
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.ok(url.searchParams.get("scope")?.includes("gmail.send") && url.searchParams.get("scope")?.includes("gmail.metadata"));
    const back = new URL(url.searchParams.get("redirect_uri") ?? "");
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    if (refuse) back.searchParams.set("error", "access_denied");
    else back.searchParams.set("code", google.issueCode(sender));
    refuse = false;
    return route.fulfill({ status: 302, headers: { location: back.href } });
  });
  const signUp = await context.request.post(origin + "/api/auth/sign-up/email", {
    headers: { Origin: origin }, data: { email: `candidate-${Date.now()}@login.example.com`, password: crypto.randomUUID(), name: "Synthetic Candidate" },
  });
  assert.ok(signUp.ok(), "sign-up failed");
  const { user } = await signUp.json() as { user: { id: string } };
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) problems.push(message.text()); });

  await page.goto(origin + "/account/campaigns");
  await page.getByRole("heading", { name: "No campaigns yet" }).waitFor();
  await lookEverywhere(page, "1-empty");

  await seedDraft(db, user.id, [people[0]!], { name: "Example Robotics: Deniz", followUpEnabled: true });
  await seedDraft(db, user.id, [people[1]!, blocked], { name: "Example Robotics: Ada", followUpEnabled: true });
  await page.reload();
  await running(page);
  await page.getByRole("button", { name: "Connect Gmail" }).click();
  await page.getByText("You did not give Karera permission").waitFor();
  await running(page);
  await page.getByRole("button", { name: "Connect Gmail" }).click();
  await page.getByRole("heading", { name: sender }).waitFor();
  await running(page);
  await lookEverywhere(page, "2-drafts-connected");

  await page.getByRole("button", { name: "Combine drafts" }).click();
  for (const name of ["Example Robotics: Deniz", "Example Robotics: Ada"]) await page.getByRole("checkbox", { name: new RegExp(name) }).check();
  await look(page, "3-combine-desktop-light");
  await page.getByRole("button", { name: "Combine 2 drafts" }).click();
  await page.waitForURL(/\/account\/campaigns\/[0-9a-f-]{36}$/);
  await page.getByRole("heading", { name: "Approve and send" }).waitFor();
  assert.ok(await page.getByRole("button", { name: /^Approve / }).isDisabled(), "a blocked recipient must block approval");
  await lookEverywhere(page, "4-draft-blocked");

  await page.getByRole("button", { name: "Remove " + blocked.name }).click();
  await page.getByRole("button", { name: "Remove this email" }).click();
  await page.getByRole("heading", { name: blocked.name, exact: true }).waitFor({ state: "detached" });

  // Edit with the keyboard only.
  await page.getByRole("button", { name: "Edit email to " + people[0]!.name }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "INPUT", "focus must move into the editor");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Two questions about your scheduling team");
  await look(page, "5-editing-desktop-light");
  assert.ok(await page.getByRole("button", { name: /^Approve / }).isDisabled(), "an open editor must block approval");
  await page.keyboard.press("Enter");
  await page.getByText("Two questions about your scheduling team", { exact: false }).first().waitFor();

  await page.getByRole("spinbutton", { name: "Days after the email before it" }).fill("0");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByText("Enter a whole number from 1 to 30.").waitFor();
  await page.getByRole("spinbutton", { name: "Days after the email before it" }).fill("4");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByText("4 days after the email before it").first().waitFor();

  // An unfinished follow-up that is switched off must not block saving, and changes can be taken back.
  await page.getByRole("textbox", { name: "Text" }).fill("");
  await page.getByRole("switch", { name: "Send follow-ups" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Approve 2 emails", exact: true }).waitFor();
  await page.getByRole("switch", { name: "Send follow-ups" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  assert.equal(await page.getByRole("switch", { name: "Send follow-ups" }).isChecked(), false);
  await page.getByRole("switch", { name: "Send follow-ups" }).click();
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByText("4 days after the email before it").first().waitFor();
  await lookEverywhere(page, "6-draft-ready");

  await page.getByRole("button", { name: "Approve 2 emails and 2 follow-ups" }).click();
  await page.getByRole("heading", { name: "Send to 2 people?" }).waitFor();
  await page.getByText("You approve 2 emails and 2 follow-ups.").waitFor();
  await look(page, "7-confirm-desktop-light");
  await page.setViewportSize({ width: 390, height: 844 });
  await look(page, "7-confirm-mobile-light");
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(google.mail.length, 0, "nothing may leave before approval");
  await page.getByRole("button", { name: "Send to 2 people" }).click();
  await until("both first emails", () => google.mail.filter(({ labels }) => labels.includes("SENT")).length === 2, 180_000);
  await page.getByText("2 emails sent").waitFor({ timeout: 30_000 });
  await lookEverywhere(page, "8-running");

  const [first] = google.sentTo(people[0]!.email);
  assert.ok(first);
  assert.equal(first.headers.subject, "Two questions about your scheduling team");
  assert.match(first.text, /reply "no thanks"/);
  const repliedAt = Date.now();
  google.reply(first);
  await page.getByText("They replied, so this follow-up was cancelled.").waitFor({ timeout: 150_000 });
  console.log(`Reply cancelled the follow-up on screen after ${Math.round((Date.now() - repliedAt) / 1000)} s`);
  await lookEverywhere(page, "9-replied");

  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByText("You paused this campaign").waitFor();
  await look(page, "10-paused-desktop-light");

  // Google fails without saying whether it took the email.
  const unsure = await seedDraft(db, user.id, [third], { name: "Example Robotics: Ege", followUpEnabled: true });
  google.sendFaults = [{ kind: "status", status: 503 }];
  await page.goto(`${origin}/account/campaigns/${unsure.campaignId}`);
  await running(page);
  await page.getByRole("button", { name: "Approve 1 email and 1 follow-up" }).click();
  await page.getByRole("button", { name: "Send to " + third.name }).click();
  await page.getByText("This email may have been sent").waitFor({ timeout: 60_000 });
  await lookEverywhere(page, "10-not-confirmed");
  await page.getByRole("button", { name: "It was not sent" }).click();
  await page.getByText("You told Karera that this was not sent.").waitFor();
  assert.equal(google.sentTo(third.email).length, 0);

  // More people than fit on a screen: everything one approval covers starts open.
  const crowd = Array.from({ length: 5 }, (_, index) => ({ email: `crowd${index}@people.example.com`, name: `Crowd Person ${index}` }));
  const many = await seedDraft(db, user.id, crowd, { name: "Example Robotics: many", followUpEnabled: true });
  await page.goto(`${origin}/account/campaigns/${many.campaignId}`);
  await running(page);
  await page.getByRole("button", { name: "Approve 5 emails and 5 follow-ups" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Follow-up 1", exact: true }).filter({ visible: true }).count(), 5, "every follow-up must be on screen");
  await look(page, "10-many-desktop-light");
  await page.getByRole("button", { name: "Delete draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await page.waitForURL(origin + "/account/campaigns");
  assert.equal(await page.getByText("Example Robotics: many").count(), 0, "a deleted draft must be gone");

  // Google ends the permission while the page is open: the way back must appear without a reload.
  const lost = await seedDraft(db, user.id, [fourth], { name: "Example Robotics: Lale", followUpEnabled: true });
  await page.goto(`${origin}/account/campaigns/${lost.campaignId}`);
  await running(page);
  await page.getByRole("button", { name: "Approve 1 email and 1 follow-up" }).click();
  google.revokeAccess(sender);
  await page.getByRole("button", { name: "Send to " + fourth.name }).click();
  await page.getByRole("dialog").getByText("Try again in a minute").waitFor();
  await page.getByRole("button", { name: "Send to " + fourth.name }).click();
  await page.getByRole("dialog").getByText("Reconnect Gmail, then approve again").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Reconnect Gmail" }).waitFor();
  await lookEverywhere(page, "10-reconnect");
  await page.getByRole("button", { name: "Reconnect Gmail" }).click();
  await page.getByRole("button", { name: "Approve 1 email and 1 follow-up", disabled: false }).waitFor();
  assert.equal(google.sentTo(fourth.email).length, 0);

  await page.goto(origin + "/account/campaigns");
  await page.getByText("1 replied").waitFor();
  await running(page);
  await lookEverywhere(page, "11-list");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Disconnect Gmail" }).click();
  await page.getByText("Google removed Karera’s permission").waitFor();
  assert.equal(google.revokedTokens.length, 1);
  await look(page, "12-disconnected-desktop-light");
  assert.equal(google.mail.filter(({ labels }) => labels.includes("SENT")).length, 2);
  assert.deepEqual(problems, []);
  assert.deepEqual(serious, []);
  console.log("PASS connect, combine, edit, approve, send, reply, pause and disconnect in Chrome");
} catch (error) {
  console.error(serious.join("\n"));
  console.error(web.lines.slice(-15).join("\n"));
  console.error(worker.lines.slice(-10).join("\n"));
  throw error;
} finally {
  await browser.close();
  await Promise.all([web.stop(), worker.stop()]);
  await google.stop();
  await pool.end();
}
