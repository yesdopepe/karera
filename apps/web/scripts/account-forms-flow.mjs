// Browser checks for sign-up, setup and settings: what a person typed or ticked must survive a failed save.
// Usage: start the app on loopback with KARERA_RESUME_VAULT=1 and a disposable database, then
//   KARERA_BROWSER_ORIGIN=http://localhost:3000 node scripts/account-forms-flow.mjs
// Uses the installed Chrome. It creates one synthetic account and does not remove it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { chromium } from "playwright";

const origin = process.env.KARERA_BROWSER_ORIGIN ?? "";
assert.match(origin, /^http:\/\/(?:localhost|127\.0\.0\.1):[0-9]{4,5}$/, "Set KARERA_BROWSER_ORIGIN to a loopback address.");

const line = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const cv = {
  name: "deniz-cv.docx",
  mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  buffer: Buffer.from(zipSync({
    "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    "word/document.xml": strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${line("Preferred role: Data Engineer")}${line("Preferred location: Istanbul")}</w:body></w:document>`),
  })),
};

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30_000);
  const role = page.getByLabel("Role", { exact: false }).first();
  const mode = page.getByLabel("Work arrangement");
  const alert = page.locator("main [role=alert]");
  const open = (path) => page.goto(origin + path, { waitUntil: "networkidle" });
  /** Drops only the save request, as a lost connection would. */
  async function offline(path, act) {
    const block = (route) => route.request().method() === "POST" ? route.abort() : route.continue();
    await page.route(`${origin}${path}*`, block);
    await act();
    await alert.filter({ hasText: "Could not reach Karera" }).waitFor();
    await page.unroute(`${origin}${path}*`, block);
  }

  await open("/sign-up");
  await page.getByLabel("Name").fill("Deniz Example");
  await page.getByLabel("Email address").fill(`browser-flow-${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/account/onboarding");

  await page.getByLabel("Choose your CV").setInputFiles(cv);
  await page.getByRole("heading", { name: "What are you looking for?" }).waitFor();
  assert.equal(await role.inputValue(), "Data Engineer", "the CV fills the role");
  const keep = page.getByRole("checkbox", { name: /Keep deniz-cv\.docx/ });
  await role.fill("data: engineer");
  await mode.selectOption("onsite");
  await keep.check();
  const save = page.getByRole("button", { name: "Save and continue" });
  await save.click();
  await alert.filter({ hasText: "simple punctuation" }).waitFor();
  assert.equal(await mode.inputValue(), "onsite", "a refused save keeps the chosen arrangement");
  assert.equal(await keep.isChecked(), true, "a refused save keeps the choice to store the CV");
  await role.fill("Data engineer");
  await offline("/account/onboarding", () => save.click());
  assert.equal(await role.inputValue(), "Data engineer", "a lost connection keeps the typed role");
  assert.equal(await keep.isChecked(), true);
  await save.click();
  await page.getByRole("heading", { name: "You are ready to search" }).waitFor();
  assert.match(await page.locator("main dl").innerText(), /On-site[\s\S]*Saved to your account/, "the choices are saved");
  console.log("PASS setup keeps the form after a refused and a lost save");

  await open("/account/settings/preferences");
  assert.equal(await mode.inputValue(), "onsite");
  await mode.selectOption("remote");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await page.getByText("Preferences saved.").waitFor();
  assert.equal(await mode.inputValue(), "remote", "the form shows the arrangement that was saved");
  await open("/account/settings/preferences");
  assert.equal(await mode.inputValue(), "remote");
  console.log("PASS settings show the saved preferences");

  await open("/account/settings/profile");
  const consent = page.getByRole("checkbox", { name: "Let Karera reuse these details when it prepares my applications." });
  const approve = page.getByRole("button", { name: "Approve and save details" });
  await page.getByLabel("First name").fill("Deniz");
  await consent.check();
  await offline("/account/settings/profile", () => approve.click());
  assert.equal(await page.getByLabel("First name").inputValue(), "Deniz");
  await approve.click();
  await page.getByText(/^Details saved\./).waitFor();
  assert.equal(await page.getByLabel("First name").inputValue(), "Deniz");
  console.log("PASS saving application details is confirmed");

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await open("/account/settings");
    const tops = await page.getByRole("navigation", { name: "Settings" }).getByRole("link")
      .evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().top)));
    assert.equal(tops.length, 5);
    assert.equal(new Set(tops).size, 1, `settings sections share one row at ${width}px`);
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, `no sideways scroll at ${width}px`);
  }
  console.log("PASS settings sections sit in one row");

  await open("/account/settings/profile");
  const small = await page.locator("main :is(button, input:not([type=hidden], [type=checkbox]))").evaluateAll((controls) => controls
    .filter((control) => control.checkVisibility() && control.getBoundingClientRect().height < 44)
    .map((control) => control.textContent || control.getAttribute("name")));
  assert.deepEqual(small, [], "settings controls are at least 44px high");
  console.log("PASS settings controls are large enough to touch");
} finally {
  await browser.close();
}
