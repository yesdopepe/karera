import { createHash, randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

import { teach } from "../support/chat";
import { cvReading, exampleCv } from "../support/cv";
import { expect, expectAccessible, open, test } from "../support/test";

const profile = "/account/settings/profile";
const suggest = (page: Page) => page.getByRole("button", { name: "Suggest facts from my CV" });
const facts = (page: Page) => page.locator("[data-slot=saved-text]");

async function saveCv(page: Page) {
  await open(page, profile);
  await page.getByLabel("Choose a CV file").setInputFiles(exampleCv);
  await page.getByLabel(/Save this file to my account/).check();
  await page.getByRole("button", { name: "Save CV" }).click();
  await expect(page.getByText("CV saved to your account.")).toBeVisible();
}

async function paste(page: Page, text: string) {
  const box = page.getByLabel("CV text");
  if (!await box.isVisible()) await page.getByText("Paste text instead").click();
  await box.fill(text);
  await page.getByRole("button", { name: "Suggest facts from this text" }).click();
}

test("a new person chooses their CV once and keeps the facts that are right", async ({ page, person, database }) => {
  await teach(cvReading);
  await open(page, "/account/onboarding");
  await page.getByLabel("Choose your CV").setInputFiles(exampleCv);
  await page.getByLabel(/Keep example-cv.pdf/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "You are ready to search" })).toBeVisible();

  await expect(page.getByText(/goes to Together AI once/)).toBeVisible();
  await page.getByText("See what is sent").click();
  const sent = page.getByLabel("Text for Together AI");
  await expect(sent).toHaveValue(/Kuzey Lojistik/);
  expect(await sent.inputValue()).not.toMatch(/elif|demir|@|555/i);
  await expectAccessible(page);

  await suggest(page).click();
  await expect(page.getByRole("heading", { name: "Karera found 5 facts" })).toBeFocused();
  // The model also named a job that the CV does not have.
  await expect(page.getByText("Example Bank")).toHaveCount(0);
  await expect(page.locator("[data-slot=suggested-facts] input[type=checkbox]:checked")).toHaveCount(5);
  await expectAccessible(page);
  await page.getByText("In your CV", { exact: true }).first().click();
  await expect(page.locator("[data-slot=suggested-quote]").first()).toHaveText("Backend Engineer, Kuzey Lojistik … Jul 2024 … Present");
  const count = async () => (await database.query(`select 1 from portfolio_records r join candidate_profiles p on p.id = r.candidate_profile_id where p.user_id = $1`, [person.id])).rowCount;
  expect(await count()).toBe(0);

  await page.getByLabel(/^BSc Computer Engineering/).uncheck();
  await page.getByRole("button", { name: /^Edit: Job queue/ }).click();
  await expect(page.getByLabel("Change this fact")).toBeFocused();
  await page.getByLabel("Change this fact").fill("Wrote a job queue in TypeScript for my graduation project");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Save 4 facts" }).click();
  await expect(page.locator("[data-slot=suggested-facts]")).toHaveCount(0);
  await expect.poll(count).toBe(4);
  await expectAccessible(page);

  await open(page, profile);
  await expect(facts(page)).toHaveText([
    "Backend Engineer, Kuzey Lojistik (Jul 2024 – Present)", "Kuzey Lojistik: Built the shipment tracking API in TypeScript and PostgreSQL, used by 40 internal users.",
    "Wrote a job queue in TypeScript for my graduation project", "TypeScript, Node.js, Python, PostgreSQL, Docker, GitHub Actions, React",
  ]);
  // The saved file is used again. Only the fact that was not kept is offered.
  await suggest(page).click();
  await expect(page.getByRole("heading", { name: "Karera found 1 fact", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save 1 fact" }).click();
  await expect(facts(page)).toHaveCount(5);
  await suggest(page).click();
  await expect(page.getByText("You have already saved every fact")).toBeVisible();
});

test("saved facts can be changed, removed and added by hand", async ({ page, person }) => {
  expect(person.id).toBeTruthy();
  await teach(cvReading);
  await saveCv(page);
  await suggest(page).click();
  await page.getByRole("button", { name: "Save 5 facts" }).click();
  await expect(facts(page)).toHaveCount(5);

  await page.getByRole("button", { name: /^Edit: Backend Engineer/ }).click();
  await expect(page.getByText("In your CV: “Backend Engineer, Kuzey Lojistik")).toBeVisible();
  await page.getByLabel("Change this fact").fill("Backend Engineer at Kuzey Lojistik since 2024");
  await page.getByRole("button", { name: "Save fact" }).click();
  await expect(facts(page).first()).toHaveText("Backend Engineer at Kuzey Lojistik since 2024");
  await page.getByRole("button", { name: /^Remove: TypeScript, Node.js/ }).click();
  await expect(facts(page)).toHaveCount(4);
  await page.getByText("Add a fact yourself").click();
  await page.getByLabel("Fact about your work").fill("Write to me at ada@example.com");
  await page.getByRole("button", { name: "Add fact" }).click();
  await expect(page.getByText("Write one short line without contact details or links.")).toBeVisible();
  await page.getByLabel("Fact about your work").fill("I mentored two interns in 2025");
  await page.getByRole("button", { name: "Add fact" }).click();
  await expect(facts(page)).toHaveCount(5);
  await page.reload();
  await expect(facts(page)).toHaveCount(5);
  await expect(facts(page).last()).toHaveText("I mentored two interns in 2025");
  await expectAccessible(page);

  // The chat's panel shows the same facts and needs no file either.
  await open(page, "/account/assistant");
  await page.getByRole("button", { name: "Add your CV" }).click();
  await expect(facts(page)).toHaveCount(5);
  await expect(suggest(page)).toBeVisible();
  await expectAccessible(page);
});

test("details for applications are filled from the saved CV and saved only by the person", async ({ page, person, database }) => {
  await saveCv(page);
  await expect(page.locator("input[type=file]")).toHaveCount(1);
  await page.getByText("Work and links", { exact: true }).click();
  await page.getByLabel("City you live in").fill("Izmir");
  await page.getByRole("button", { name: "Fill from my saved CV" }).click();
  await expect(page.getByText(/^Filled in from your CV:/)).toBeVisible();
  for (const [label, value] of [["First name", "Elif"], ["Last name", "Demir"], ["Email", "elif.demir@example.com"], ["Phone", "+90 555 010 20 30"], ["City you live in", "Izmir"],
    ["University for your", "Example University"], ["Major for your", "Computer Engineering"], ["Completed bachelor’s graduation year", "2024"]] as const) await expect(page.getByLabel(label)).toHaveValue(value);
  const saved = async () => (await database.query<{ data: object }>("select profile_data as data from candidate_profiles where user_id = $1", [person.id])).rows[0]?.data ?? {};
  expect(JSON.stringify(await saved())).not.toContain("Elif");
  await page.getByLabel(/Karera may use these details/).check();
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByRole("button", { name: "Remove saved details" })).toBeVisible();
  expect(JSON.stringify(await saved())).toContain("Elif");
});

test("every way a reading can fail says why and leaves typing a fact", async ({ page, person, database }) => {
  await teach({ when: "outage at the model", replies: [{ status: 503 }] }, { when: "nothing to see", replies: [{ json: { schemaVersion: 1, records: [] } }] },
    { when: "made up answers", replies: [{ json: { schemaVersion: 1, records: [{ kind: "skill", name: { value: "Mind reading", evidence: { blockId: "b1", quote: "Mind reading" } } }] } }] });
  await open(page, profile);
  await expect(page.getByText("Save your CV file or paste its text")).toBeVisible();
  const own = page.getByLabel("Fact about your work");
  for (const [text, message] of [["I worked through an outage at the model", /AI model did not answer/], ["There is nothing to see", /found no facts/], ["This gets made up answers", /do not match the words of your CV/], ["me@example.com", /no text about your work/]] as const) {
    await paste(page, text);
    await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
    await expect(own).toBeVisible();
    await expect(page.getByLabel("CV text")).toHaveValue(text);
  }
  await expectAccessible(page);

  // Another test's sign-up clears every limit, so this one is set again when that happens in between.
  await expect(async () => {
    await database.query(`insert into "rateLimit" (id, key, count, "lastRequest") values ($1, $2, 20, floor(extract(epoch from now()) / 86400)::bigint * 86400000) on conflict (key) do update set count = 20`,
      [randomUUID(), "karera:usage:cv_facts:v1:" + createHash("sha256").update(person.id).digest("hex")]);
    await paste(page, "One reading too many");
    await expect(page.getByRole("alert").filter({ hasText: "as often as one day allows" })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });

  // A scan: a real PDF without any text.
  const blank = await page.context().newPage();
  const scan = await blank.pdf();
  await blank.close();
  await page.getByLabel("Choose a CV file").setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: scan });
  await page.getByLabel(/Save this file to my account/).check();
  await page.getByRole("button", { name: "Save CV" }).click();
  await expect(page.getByText("CV saved to your account.")).toBeVisible();
  await page.getByLabel("CV text").fill("");
  await suggest(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "found no text it can read" })).toBeVisible();
  await expect(page.getByLabel("CV text")).toBeVisible();
  await own.fill("I run a small bakery website");
  await page.getByRole("button", { name: "Add fact" }).click();
  await expect(facts(page)).toHaveText(["I run a small bakery website"]);
});
