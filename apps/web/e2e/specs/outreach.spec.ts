import type { Page } from "@playwright/test";

import { teach } from "../support/chat";
import { addExampleData } from "../support/example-data";
import { expect, expectAccessible, open, test } from "../support/test";

const main = (page: Page) => page.getByRole("main");
const box = (page: Page) => page.getByRole("textbox", { name: "Message Karera" });

test("a person goes from a company to a reviewed email without leaving the chat", async ({ page, person, database }) => {
  const { researchId } = await addExampleData(database, person.id, new Date());
  const open_ = { name: "read_research", input: { research_id: researchId } };
  await teach({ when: "Example Robotics", replies: [{ calls: [open_] }, { calls: [open_] }, { calls: [open_] }, { text: "The email to Selin is ready to read." }] });
  await open(page, "/account/assistant");
  await page.getByRole("button", { name: "Write to a company" }).click();
  await expect(box(page)).toHaveValue("Write to someone at ");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("Example Robotics");
  await page.keyboard.press("Enter");

  // The whole email is in the chat, and the steps are folded behind the answer.
  await expect(main(page).getByText("Hello Selin,")).toBeVisible({ timeout: 60_000 });
  await expect(main(page).getByText("Selin Example, selin@robotics.example.com")).toBeVisible();
  await main(page).getByText("Done in 3 steps").click();
  await expect(main(page).getByText("Read 1 page about Example Robotics").first()).toBeVisible();
  await main(page).getByRole("button", { name: "Write to someone else" }).click();
  // Kai already has an email, so there is no button for a second one.
  await expect(main(page).getByText("Email to Kai Example was sent.")).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Open campaign with Kai Example" })).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Write email to Kai Example" })).toHaveCount(0);
  await expect(main(page).getByText("reply \"no thanks\"")).toBeVisible();
  await expectAccessible(page);

  // Changes that are not saved are neither lost nor left out of the review without a word.
  await main(page).getByRole("button", { name: "Edit email to Selin Example" }).click();
  const company = page.getByRole("region", { name: "Example Robotics", exact: true });
  const subject = company.getByLabel("Subject");
  await subject.fill("A better subject");
  await main(page).getByRole("button", { name: "Review and send" }).click();
  await expect(page.getByText("has changes that are not saved")).toBeVisible();
  await expect(subject).toHaveValue("A better subject");
  // Closing the panel keeps the text, so the old one must still not go to the review.
  await company.getByRole("button", { name: "Close panel" }).click();
  await expect(company).toBeHidden();
  await main(page).getByRole("button", { name: "Review and send" }).click();
  await expect(subject).toHaveValue("A better subject");
  await expect(page.getByText("has changes that are not saved")).toBeVisible();
  expect((await database.query("select 1 from outreach_drafts where research_id = $1 and campaign_id is not null and subject = 'Backend role at Example Robotics' and contact_id = (select id from contacts where email = 'selin@robotics.example.com' and user_id = $2)", [researchId, person.id])).rowCount).toBe(0);
  // Karera reads the company again for a new message. The text stays, and so does the cursor in the message box.
  await box(page).fill("What do you know about Example Robotics?");
  await box(page).press("Enter");
  await expect(main(page).getByText("The email to Selin is ready to read.")).toHaveCount(2, { timeout: 60_000 });
  await expect(subject).toHaveValue("A better subject");
  await expect(box(page)).toBeFocused();
  await company.getByRole("button", { name: "Undo changes" }).click();
  await expect(subject).toHaveValue("Backend role at Example Robotics");

  await main(page).getByRole("button", { name: "Review and send" }).click();
  const review = page.getByRole("region", { name: /^Example Robotics, / });
  await expect(review.getByRole("heading", { name: "What each person will get" })).toBeVisible({ timeout: 30_000 });
  // The text to approve comes before the settings, and nothing can leave without Gmail and a click.
  const order = await review.getByRole("heading", { level: 2 }).allInnerTexts();
  expect(order.indexOf("What each person will get")).toBeLessThan(order.indexOf("Schedule and follow-ups"));
  await expect(review.getByRole("button", { name: /^Approve/ })).toBeDisabled();
  // Only the panel scrolls. The page never grows past the window, or the whole app could be scrolled away.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
  await expectAccessible(page);
  const { rows: [sent] } = await database.query<{ approvals: number; queued: number }>(`select (select count(*)::int from approvals where user_id = $1 and created_at > now() - interval '1 hour') as approvals,
    (select count(*)::int from messages m join campaigns c on c.id = m.campaign_id where c.user_id = $1 and c.created_at > now() - interval '10 minutes' and m.status <> 'draft') as queued`, [person.id]);
  expect(sent).toEqual({ approvals: 0, queued: 0 });
  await page.keyboard.press("Escape");
  await expect(review).toBeHidden();
  await expect(main(page).getByText("Email to Selin Example waits for your approval. Nothing has been sent.").last()).toBeVisible();
});

test("a website the person did not name is read only after their click", async ({ page, person, database }) => {
  await teach({ when: "Acme Ovens", replies: [{ calls: [{ name: "research_company", input: { website: "acme-ovens.example.com" } }] }, { text: "Press the button if that is the right website." }] },
    { when: "Yes, read acme-ovens.example.com", replies: [{ calls: [{ name: "research_company", input: { website: "acme-ovens.example.com" } }] }, { text: "I am on it." }] });
  await open(page, "/account/assistant");
  await box(page).fill("Write to someone at Acme Ovens");
  await box(page).press("Enter");
  const confirm = main(page).getByRole("button", { name: "Yes, read acme-ovens.example.com" });
  await expect(confirm).toBeVisible({ timeout: 60_000 });
  expect((await database.query("select 1 from company_research where user_id = $1", [person.id])).rowCount).toBe(0);
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
  await confirm.click();
  await expect(main(page).getByText("I am on it.")).toBeVisible({ timeout: 60_000 });
  await expect(confirm).toHaveCount(0);
  expect((await database.query("select 1 from company_research where user_id = $1 and website like 'https://acme-ovens.example.com%'", [person.id])).rowCount).toBe(1);
});
