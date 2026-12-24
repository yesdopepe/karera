import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";

import { databaseUrl, origin } from "./settings";

export type Person = { id: string; name: string; email: string; password: string };

type Fixtures = {
  /** Read or seed what the browser cannot. Everything else goes through the app. */
  database: pg.Pool;
  /** Someone with a new account who is signed in on `page`. */
  person: Person;
  /** Makes another person, signed in on a separate browser. */
  another: () => Promise<{ person: Person; page: Page; context: BrowserContext }>;
  /** Fails the test when a page logs an error, a request fails, or something calls another site. */
  watched: { ignore: (pattern: RegExp) => void };
};

export async function signUp(request: APIRequestContext, database: pg.Pool, given: Partial<Person> = {}): Promise<Person> {
  // The sign-up limit protects the product, not this test database.
  await database.query('delete from "rateLimit"');
  const person = { name: "Ada Example", email: `ada.${randomUUID().slice(0, 8)}@example.com`, password: `correct-horse-${randomUUID().slice(0, 8)}`, ...given };
  const response = await request.post(origin + "/api/auth/sign-up/email", { headers: { Origin: origin }, data: { name: person.name, email: person.email, password: person.password } });
  expect(response.status(), await response.text()).toBe(200);
  const { user } = await response.json() as { user: { id: string } };
  return { ...person, id: user.id };
}

export const test = base.extend<Fixtures>({
  database: async ({ browserName: _anyBrowser }, use) => {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 2 });
    await use(pool);
    await pool.end();
  },
  person: async ({ context, database }, use) => { await use(await signUp(context.request, database)); },
  another: async ({ browser, database }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL: origin });
      contexts.push(context);
      return { person: await signUp(context.request, database, { name: "Deniz Example" }), page: await context.newPage(), context };
    });
    for (const context of contexts) await context.close();
  },
  watched: [async ({ page }, use) => {
    const problems: string[] = [];
    const ignored: RegExp[] = [];
    const note = (problem: string) => { if (!ignored.some((pattern) => pattern.test(problem))) problems.push(problem); };
    page.on("console", (message) => { if (message.type() === "error") note(`console: ${message.text()} (${message.location().url})`); });
    page.on("pageerror", (error) => note(`page error: ${error.message}`));
    page.on("request", (request) => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) note(`outside request: ${request.url()}`); });
    page.on("response", (response) => { if (response.status() >= 400) note(`${response.status()} ${response.request().method()} ${response.url()}`); });
    page.on("requestfailed", (request) => {
      const reason = request.failure()?.errorText ?? "";
      // Leaving a page cancels what it was still loading.
      if (!/ERR_ABORTED/.test(reason)) note(`failed: ${request.url()} ${reason}`);
    });
    await use({ ignore: (pattern) => { ignored.push(pattern); } });
    expect(problems, "problems on the page").toEqual([]);
  }, { auto: true }],
});

export { expect };

/** The server sends readable HTML first. A click only counts once React runs the page. */
export async function ready(page: Page) {
  await page.waitForLoadState("load");
  await page.waitForFunction(() => [...document.querySelectorAll("button, a, input:not([type=hidden]), select, textarea")]
    .every((control) => Object.keys(control).some((key) => key.startsWith("__reactProps") || key.startsWith("__reactFiber"))));
}

export async function open(page: Page, path: string) {
  await page.goto(path);
  await ready(page);
}

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical")
    .map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(" ")).join(", ")}`), "serious accessibility problems").toEqual([]);
}
