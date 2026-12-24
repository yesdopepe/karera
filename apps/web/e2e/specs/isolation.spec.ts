import { randomUUID } from "node:crypto";

import { expect, open, test } from "../support/test";

test("one person never sees another person's records", async ({ page, person, another, database, watched }) => {
  watched.ignore(/404/);
  const { page: theirPage, person: them } = await another();
  const campaign = randomUUID(), research = randomUUID(), company = randomUUID();
  await database.query("insert into campaigns (id, user_id, name, status) values ($1, $2, 'Private Berlin plan', 'draft')", [campaign, person.id]);
  await database.query("insert into companies (id, name) values ($1, 'Private Example Company')", [company]);
  await database.query("insert into company_research (id, user_id, company_id, website, role_title) values ($1, $2, $3, 'https://private.example.com', 'Analyst')", [research, person.id, company]);
  await database.query("insert into audit_events (user_id, event_type, outcome, metadata) values ($1, 'research.started', 'success', $2)", [person.id, { researchId: research }]);

  for (const path of [`/account/campaigns/${campaign}`, `/account/outreach/${research}`]) {
    await open(page, path);
    await expect(page.locator("main")).toContainText(/Private/);
    const response = await theirPage.goto(path);
    expect(response?.status() === 404 || !(await theirPage.content()).includes("Private"), path).toBe(true);
    expect(await theirPage.content()).not.toContain("Private");
  }
  for (const path of ["/account/campaigns", "/account/outreach", "/account/activity", "/account/settings", "/account/settings/privacy"]) {
    await theirPage.goto(path);
    const html = await theirPage.content();
    expect(html, path).not.toContain(person.email);
    expect(html, path).not.toContain("Private");
  }
  await open(page, "/account/activity");
  await expect(page.getByText("Read the website of Private Example Company")).toBeVisible();
  await theirPage.goto("/account/settings");
  await expect(theirPage.locator("body")).toContainText(them.email);
});
