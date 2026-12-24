import { readFile } from "node:fs/promises";

import { expect, expectAccessible, open, ready, signUp, test } from "../support/test";

test("a new person signs up, sets preferences, signs out and signs in again", async ({ page, database, watched }) => {
  await database.query('delete from "rateLimit"');
  const email = "new.person@example.com";
  const password = "a-long-example-password";
  await open(page, "/");
  await expectAccessible(page);
  await page.getByRole("link", { name: /create (an|your) account/i }).first().click();
  await page.waitForURL("**/sign-up");
  await ready(page);
  await expectAccessible(page);
  await page.getByLabel("Name").fill("Ada Example");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await page.waitForURL("**/account/onboarding");
  await ready(page);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Continue without a CV" }).click();
  await page.getByLabel(/role/i).first().fill("Data engineer");
  await page.getByLabel(/location/i).first().fill("Berlin");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "You are ready to search" })).toBeVisible();
  await expect(page.getByText("Data engineer", { exact: true })).toBeVisible();
  await expectAccessible(page);

  await open(page, "/account/settings/preferences");
  await expect(page.getByLabel(/role/i).first()).toHaveValue("Data engineer");

  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/" || url.pathname === "/sign-in");
  await page.goto("/account/settings");
  await page.waitForURL("**/sign-in");
  await ready(page);

  watched.ignore(/sign-in\/email|status of 401/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("not-the-right-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "do not match" })).toBeVisible();
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/account/assistant");
});

test("a person downloads their data, signs out another device and finds both in the activity list", async ({ page, person, browser }) => {
  const phone = await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" });
  await open(page, "/account/settings/privacy");
  const signedIn = await phone.request.post(new URL("/api/auth/sign-in/email", page.url()).href, {
    headers: { Origin: new URL(page.url()).origin }, data: { email: person.email, password: person.password },
  });
  expect(signedIn.status()).toBe(200);
  await open(page, "/account/settings/privacy");
  await expectAccessible(page);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^karera-data-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await readFile(await download.path(), "utf8");
  expect(JSON.stringify(JSON.parse(text))).toContain(person.email);
  expect(text).not.toMatch(/"password"|"token"/);

  await page.getByRole("button", { name: "Sign out Safari on iPhone" }).click();
  await expect(page.getByRole("heading", { name: "Safari on iPhone" })).toHaveCount(0);
  const after = await phone.request.get(new URL("/api/v1/account", page.url()).href);
  expect(after.status()).toBe(401);
  await phone.close();

  await open(page, "/account/activity");
  await expect(page.getByRole("heading", { name: "You downloaded your data" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "You signed out another device" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "Left Karera" }).click();
  await expect(page.getByRole("heading", { name: "Nothing has left Karera" })).toBeVisible();
});

test("deleting an account needs the password and leaves nothing behind", async ({ page, person, database, watched }) => {
  watched.ignore(/account\.delete|status of 403/);
  await open(page, "/account/settings/privacy");
  await page.getByRole("button", { name: "Delete everything" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Delete your account?" })).toBeFocused();
  await expectAccessible(page);
  const confirm = dialog.getByRole("button", { name: "Delete everything" });

  await dialog.getByLabel("Password").fill("not-the-right-password");
  await confirm.click();
  await expect(dialog.getByText("Tick the box")).toBeVisible();
  await dialog.getByLabel(/nobody can bring this back/).check();
  await confirm.click();
  await expect(dialog.getByText("This password is not correct. Nothing was deleted.")).toBeVisible();
  expect((await database.query('select 1 from "user" where id = $1', [person.id])).rowCount).toBe(1);

  await dialog.getByLabel("Password").fill(person.password);
  await confirm.click();
  await page.waitForURL("**/goodbye");
  await expect(page.getByRole("heading", { name: "Your account is deleted" })).toBeVisible();
  await expectAccessible(page);
  expect((await database.query('select 1 from "user" where id = $1', [person.id])).rowCount).toBe(0);
  await page.goto("/account/settings");
  await page.waitForURL("**/sign-in");
  // The address is free again, and the new account starts empty.
  const again = await signUp(page.context().request, database, { email: person.email });
  expect(again.id).not.toBe(person.id);
});
