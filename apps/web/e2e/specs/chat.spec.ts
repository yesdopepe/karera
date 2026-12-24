import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import type pg from "pg";

import { addApplication, addJob, teach } from "../support/chat";
import { expect, expectAccessible, open, test } from "../support/test";

const box = (page: Page) => page.getByRole("textbox", { name: "Message Karera" });
const main = (page: Page) => page.getByRole("main");
const idle = (page: Page) => expect(page.getByRole("button", { name: "Send message" })).toBeVisible({ timeout: 60_000 });
async function say(page: Page, text: string) {
  await box(page).fill(text);
  await box(page).press("Enter");
  await expect(main(page).getByText(text, { exact: true })).toBeVisible();
}
const statusOf = async (database: pg.Pool, id: string) => (await database.query<{ status: string }>("select status from applications where id = $1", [id])).rows[0]?.status;

/** The worker may not submit in these tests and would hand the application back at once. This keeps the approved state in place to look at. */
async function holdSubmitting(database: pg.Pool) {
  await database.query(`create or replace function hold_submitting() returns trigger language plpgsql as $$ begin
    if old.status = 'queued' and new.status <> 'queued' then raise exception 'held by the browser test'; end if; return new; end $$`);
  await database.query("create or replace trigger hold_submitting before update on applications for each row execute function hold_submitting()");
}

test("a person finds jobs, gets a live answer and finds the chat again after a reload and in a second tab", async ({ page, person, database, context }) => {
  expect(person.id).toBeTruthy();
  const job = await addJob(database, { title: "Pipeline engineer", company: "Example Analytics" });
  await teach({ when: "pipeline jobs", replies: [{ calls: [{ name: "search_jobs", input: { text: "pipeline engineer" } }] }, { text: "One job fits what you asked for.", slowMs: 30 }] });
  await open(page, "/account");
  await page.waitForURL("**/account/assistant");
  await expect(page.getByRole("heading", { name: "What should we work on, Ada?" })).toBeVisible();
  await expectAccessible(page);

  await say(page, "Find pipeline jobs");
  await expect(main(page).getByRole("link", { name: job.title })).toBeVisible({ timeout: 60_000 });
  await expect(main(page).getByText("One job fits what you asked for.")).toBeVisible();
  await page.waitForURL(/\/account\/assistant\/[0-9a-f-]{36}$/);
  await idle(page);
  await expectAccessible(page);

  await page.reload();
  await expect(main(page).getByText("One job fits what you asked for.")).toBeVisible();
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(main(second).getByRole("link", { name: job.title })).toBeVisible();
  await second.close();
});

test("typing yes approves nothing, and only the reviewed form's own button does", async ({ page, person, database }) => {
  await holdSubmitting(database);
  const application = await addApplication(database, person.id, { title: "Platform engineer", company: "Example Robotics" });
  const ask = { name: "request_submission", input: { application_id: application.id } };
  await teach(
    { when: "Send my application", replies: [{ calls: [ask] }, { text: "Karera has your approval. The card shows the result." }] },
    { when: "yes, I approve", replies: [{ text: "Please open the form and submit it there. I cannot do that." }] },
  );
  await open(page, "/account/assistant");
  await say(page, "Send my application");
  await expect(main(page).getByText("Waiting for your approval")).toBeVisible({ timeout: 60_000 });
  await say(page, "yes, I approve");
  await expect(main(page).getByText("I cannot do that.")).toBeVisible({ timeout: 60_000 });
  expect(await statusOf(database, application.id)).toBe("ready_for_preview");
  expect((await database.query("select 1 from approvals where user_id = $1", [person.id])).rowCount).toBe(0);

  // The wait is still there after a reload, and it is on the list of chats.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Chats" }).getByRole("link", { name: /Send my application.*needs you/i })).toBeVisible();
  await main(page).getByRole("button", { name: "Open form" }).click();
  const panel = page.getByRole("region", { name: "Platform engineer, Example Robotics" });
  await expect(panel.getByLabel("Notice period")).toHaveValue("4 weeks");
  await expectAccessible(page);
  await panel.getByRole("button", { name: "Submit to Example Robotics" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit application" }).click();
  await expect.poll(() => statusOf(database, application.id)).toBe("queued");
  expect((await database.query("select status from approvals where user_id = $1", [person.id])).rows).toEqual([{ status: "approved" }]);
  await expect(main(page).getByText("Karera has your approval.")).toBeVisible({ timeout: 60_000 });
});

test("Not now ends the wait and leaves the application as it was", async ({ page, person, database }) => {
  const application = await addApplication(database, person.id, { title: "Quality engineer", company: "Example Cloud" });
  await teach({ when: "Submit the quality job", replies: [{ calls: [{ name: "request_submission", input: { application_id: application.id } }] }, { text: "Fine, nothing was sent." }] });
  await open(page, "/account/assistant");
  await say(page, "Submit the quality job");
  await main(page).getByRole("button", { name: "Not now" }).click({ timeout: 60_000 });
  await expect(main(page).getByText("Fine, nothing was sent.")).toBeVisible({ timeout: 60_000 });
  await expect(main(page).getByRole("button", { name: "Not now" })).toHaveCount(0);
  expect(await statusOf(database, application.id)).toBe("ready_for_preview");
});

test("an answer can be stopped, and a silent model is reported while the buttons still work", async ({ page, person, database }) => {
  await addApplication(database, person.id, { title: "Support engineer", company: "Example Cloud", missing: true });
  await teach(
    { when: "Explain at length", replies: [{ text: "word ".repeat(200), slowMs: 100 }] },
    { when: "Is anyone there", replies: [{ status: 500 }, { status: 500 }, { status: 500 }] },
  );
  await open(page, "/account/assistant");
  await say(page, "Explain at length");
  await expect(main(page).getByText(/word word/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(main(page).getByText("You stopped this answer.")).toBeVisible();
  await idle(page);

  await say(page, "Is anyone there");
  await expect(main(page).getByText("The assistant did not answer. Your message is saved.")).toBeVisible({ timeout: 60_000 });
  // This button asks the server directly, without the model.
  await main(page).getByRole("button", { name: "What needs me?" }).click();
  await expect(main(page).getByRole("button", { name: "Open Support engineer, Example Cloud" })).toBeVisible({ timeout: 60_000 });
});

test("an answer can be copied, and a message can be changed or sent again", async ({ page, person, context }) => {
  expect(person.id).toBeTruthy();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await teach(
    { when: "Explain at length", replies: [{ text: "word ".repeat(200), slowMs: 100 }] },
    { when: "What can you do", replies: [{ text: "I find **jobs** and prepare applications." }] },
  );
  await open(page, "/account/assistant");
  await say(page, "Explain at length");
  await expect(main(page).getByText(/word word/)).toBeVisible({ timeout: 60_000 });
  await expect(main(page).getByRole("button", { name: "Copy answer" })).toHaveCount(0);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(main(page).getByRole("status").filter({ hasText: "Answer stopped" })).toHaveCount(1);
  await main(page).getByRole("button", { name: "Try again" }).click();
  await expect(main(page).getByText("Explain at length", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Stop" }).click();
  await idle(page);

  await main(page).getByRole("button", { name: "Edit and send again" }).click();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("Explain at length");
  await say(page, "What can you do?");
  await expect(main(page).getByText("prepare applications.")).toBeVisible({ timeout: 60_000 });
  // The words arrive a moment before the answer is finished and gets its button.
  await idle(page);
  await main(page).getByRole("button", { name: "Copy answer" }).last().click();
  await expect(main(page).getByRole("status").filter({ hasText: "Copied" })).toHaveCount(1);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("I find **jobs** and prepare applications.");
  await expectAccessible(page);
});

test("older messages appear above without moving what is being read", async ({ page, person, database }) => {
  const id = randomUUID();
  await database.query("insert into conversations (id, user_id, title) values ($1, $2, 'A long chat')", [id, person.id]);
  await database.query(`insert into conversation_turns (conversation_id, position, message, reply, status, finished_at)
    select $1, n, 'Question ' || n, 'Answer ' || n || '. It has a few more words, so that it takes some room.', 'done', now() from generate_series(1, 45) n`, [id]);
  await open(page, "/account/assistant/" + id);
  const first = main(page).getByText("Question 16", { exact: true });
  const more = main(page).getByRole("button", { name: "Show older messages" });
  await expect(main(page).getByText("Question 45", { exact: true })).toBeInViewport();
  await more.scrollIntoViewIfNeeded();
  await page.getByRole("region", { name: "Conversation" }).evaluate((element) => { element.scrollTop = 0; });
  await expect(first).toBeInViewport();
  await more.click();
  await expect(main(page).getByText("Question 15", { exact: true })).toBeAttached();
  await expect(first).toBeInViewport();
  await expect(main(page).getByText("Question 45", { exact: true })).not.toBeInViewport();
});

test("a job posted for two places is one card, and the person picks the place", async ({ page, person, database }) => {
  expect(person.id).toBeTruthy();
  for (const location of ["Greece", "Portugal"]) await addJob(database, { title: "Vortex engineer", company: "Example Search", location });
  await teach({ when: "vortex jobs", replies: [{ calls: [{ name: "search_jobs", input: { text: "vortex" } }] }, { text: "One role is open in two places." }] });
  await open(page, "/account/assistant");
  await say(page, "Find vortex jobs");
  await expect(main(page).getByText("One role is open in two places.")).toBeVisible({ timeout: 60_000 });
  await expect(main(page).getByRole("link", { name: "Vortex engineer" })).toHaveCount(1);
  await main(page).getByRole("button", { name: "Apply: Vortex engineer at Example Search, choose a place" }).click();
  await expect(page.getByRole("menuitem")).toHaveText([/Greece|Portugal/, /Greece|Portugal/]);
  await page.keyboard.press("Escape");
  await expectAccessible(page);
});

test("chats are renamed and deleted, and another person cannot open them", async ({ page, person, another, watched }) => {
  expect(person.id).toBeTruthy();
  await teach({ when: "Remember this chat", replies: [{ text: "I will." }] });
  await open(page, "/account/assistant");
  await say(page, "Remember this chat");
  await expect(main(page).getByText("I will.")).toBeVisible({ timeout: 60_000 });
  await idle(page);
  const chats = page.getByRole("navigation", { name: "Chats" });
  await chats.getByRole("button", { name: "Options for Remember this chat" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Berlin search");
  await page.getByRole("dialog").getByRole("button", { name: /save|rename/i }).click();
  await expect(chats.getByRole("link", { name: "Berlin search" })).toBeVisible();

  const address = page.url();
  const stranger = await another();
  await stranger.page.goto(address);
  await expect(stranger.page.getByText("This chat no longer exists")).toBeVisible();
  await expect(stranger.page.getByText("Remember this chat")).toHaveCount(0);

  await chats.getByRole("button", { name: "Options for Berlin search" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /delete/i }).click();
  // Behind an open dialog the menu cannot be found by role, so "no link" would be true too early.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(chats.getByRole("link", { name: "Berlin search" })).toHaveCount(0);
  watched.ignore(/chat\.get|status of 404/);
  await page.goto(address);
  await expect(page.getByText("This chat no longer exists")).toBeVisible();
});

test("on a phone in dark mode the whole journey works with the keyboard", async ({ page, person, database }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const application = await addApplication(database, person.id, { title: "Mobile engineer", company: "Example Robotics" });
  await teach({ when: "Mobil başvurum", replies: [{ calls: [{ name: "read_application", input: { application_id: application.id } }] }, { text: "Form dolduruldu. Henüz hiçbir şey gönderilmedi." }] });
  await open(page, "/account/assistant");
  await expectAccessible(page);
  const tabTo = async (name: string) => {
    const target = page.getByRole("button", { name, exact: true });
    for (let presses = 0; presses < 40; presses++) {
      if (await target.count() && await target.first().evaluate((node) => node === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Tab never reached ${name}`);
  };
  for (let presses = 0; presses < 20 && !await box(page).evaluate((node) => node === document.activeElement); presses++) await page.keyboard.press("Tab");
  await page.keyboard.type("Mobil başvurum ne durumda?");
  await page.keyboard.press("Enter");
  await expect(main(page).getByText("Form dolduruldu.")).toBeVisible({ timeout: 60_000 });
  await idle(page);
  await box(page).fill("not sent yet");
  for (let presses = 0; presses < 20 && !await page.getByRole("button", { name: "Open form" }).evaluate((node) => node === document.activeElement); presses++) await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: "Mobile engineer, Example Robotics" });
  await expect(panel.getByLabel("Notice period")).toHaveValue("4 weeks");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(box(page)).toHaveValue("not sent yet");
  await expect(page.getByRole("button", { name: "Open form" })).toBeFocused();
  await tabTo("Send message");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
