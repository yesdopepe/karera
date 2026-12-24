import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

const databaseUrl = process.env.KARERA_E2E_DATABASE_URL
  ?? `postgresql://karera:karera@127.0.0.1:${process.env.KARERA_E2E_DB_PORT || 55_480}/karera_e2e`;

/** Every seeded title holds this word, so jobs from other tests stay out of the list. */
let word: string;
let database: pg.Client;

test.beforeEach(async ({ context, baseURL }) => {
  word = "w" + randomUUID().slice(0, 8);
  database = new pg.Client({ connectionString: databaseUrl });
  await database.connect();
  // The sign-up limit protects the product, not this test database.
  await database.query('delete from "rateLimit"');
  // More than one page of 25, one posted each day, so the order is known.
  await database.query(`insert into jobs (source, source_job_id, canonical_url, title, company_name, search_text, posted_at)
    select 'lever', $1::text || ':' || n, 'https://jobs.lever.co/' || $1::text || '/' || n, initcap($1::text) || ' role ' || n, 'Acme Example', $1::text || ' role', now() - n * interval '1 day'
    from generate_series(1, 30) n`, [word]);
  const response = await context.request.post(baseURL + "/api/auth/sign-up/email", {
    headers: { Origin: baseURL! }, data: { name: "Ada Example", email: `ada.${randomUUID()}@example.com`, password: "correct-horse-" + randomUUID() },
  });
  expect(response.status()).toBe(200);
});

test.afterEach(async () => {
  await database.query("delete from jobs where source_job_id like $1 || ':%'", [word]);
  await database.end();
});

async function open(page: Page) {
  await page.goto("/account/jobs?q=" + word);
  // The question arrives after React runs the page, so its buttons work.
  await expect(page.getByRole("button", { name: "Skip" })).toBeVisible();
}
const jobs = (page: Page) => page.getByRole("list", { name: /first|Saved jobs/ }).locator("> li");

test("a saved job that is hidden comes back saved after Undo", async ({ page }) => {
  await open(page);
  const job = jobs(page).first();
  await job.getByRole("button", { name: /^Save:/ }).click();
  await expect(job.getByText("Saved", { exact: true })).toBeVisible();
  await job.getByRole("button", { name: /^Hide:/ }).click();
  const undo = job.getByRole("button", { name: "Undo" });
  await expect(undo).toBeFocused();
  await undo.press("Enter");
  await expect(job.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Saved", exact: true }).click();
  await expect(jobs(page)).toHaveCount(1);
});

test("the keyboard stays in a field while a preference is corrected", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Answer in my own words" }).press("Enter");
  await page.getByRole("textbox", { name: "Your answer" }).fill("I want remote work");
  await page.getByRole("button", { name: "Read my answer" }).press("Enter");
  // The tests have no model key, so the person chooses the meaning by hand.
  await expect(page.getByRole("heading", { name: "Is this what you mean?" })).toBeFocused();
  const about = page.getByLabel("About");
  await about.focus();
  await about.selectOption("seniority");
  await expect(page.getByText("Wants: Internship")).toBeVisible();
  await expect(about).toBeFocused();
  await page.getByRole("button", { name: "Use these" }).press("Enter");
  await expect(page.getByText("1 answer so far")).toBeVisible();
  await page.getByText("1 answer so far").press("Enter");
  await page.getByRole("button", { name: /^Change answer/ }).press("Enter");
  await page.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(page.getByRole("button", { name: /^Change answer/ })).toBeFocused();
});

test("the next page cannot be asked for while a new list loads", async ({ page }) => {
  await open(page);
  await expect(jobs(page)).toHaveCount(25);
  await page.getByRole("button", { name: "Show more jobs" }).click();
  await expect(jobs(page)).toHaveCount(30);

  await page.reload();
  await expect(page.getByRole("button", { name: "Skip" })).toBeVisible();
  const asked: string[] = [];
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/api/trpc/jobs.list**", async (route) => {
    asked.push(new URL(route.request().url()).searchParams.get("input") ?? "");
    await waiting;
    await route.continue();
  });
  await page.getByRole("searchbox").fill(word + " role");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("list", { name: "Newest first" })).toHaveAttribute("aria-busy", "true");
  await page.locator("button[aria-busy=true]").click({ force: true });
  answer();
  await expect(page.getByRole("list", { name: "Newest first" })).toHaveAttribute("aria-busy", "false");
  expect(asked).toHaveLength(1);
  await expect(jobs(page)).toHaveCount(25);
});
