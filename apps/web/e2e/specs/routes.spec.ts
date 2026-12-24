import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { origin, secretMark } from "../support/settings";
import { expect, open, test } from "../support/test";

const app = join(__dirname, "..", "..", "app");
const files = readdirSync(app, { recursive: true }).map((file) => String(file).replaceAll("\\", "/"));

type Guest = "open" | "private" | "switched-off" | "own-rules";
/** What a visitor without an account gets. A new route fails the first test until it is listed here. */
const routes: Record<string, Guest> = {
  "/account/application-preview/profile/resume/file": "private",
  "/account/applications/[id]/form-image": "private",
  "/api/account/export": "private",
  "/api/assistant": "private",
  "/api/assistant/application-task": "private",
  "/api/assistant/conversation": "private",
  // Needs a model key, which the tests never have. job-ranking-http.test.ts checks that it refuses a visitor.
  "/api/assistant/ranked-jobs": "switched-off",
  "/api/health": "open",
  "/api/ready": "open",
  "/api/openapi.json": "open",
  // Better Auth, and the two procedure adapters. Each procedure has its own rule in access.postgres.test.ts.
  "/api/auth/[...all]": "own-rules",
  "/api/trpc/[trpc]": "own-rules",
  "/api/v1/[...path]": "own-rules",
};

test("every route handler has a rule, and private ones refuse a visitor", async ({ request, watched }) => {
  watched.ignore(/./);
  const handlers = files.filter((file) => file.endsWith("route.ts")).map((file) => ({ file, path: "/" + file.replace(/\/route\.ts$/, "") }));
  expect(handlers.map(({ path }) => path).sort()).toEqual(Object.keys(routes).sort());
  for (const { file, path } of handlers) {
    if (routes[path] === "own-rules") continue;
    const code = readFileSync(join(app, file), "utf8");
    const url = origin + path.replace("[id]", randomUUID());
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      if (!new RegExp(`\\b${method}\\b`).test(code)) continue;
      const response = await request.fetch(url, { method, headers: { Origin: origin }, ...(method === "GET" ? {} : { data: {} }), maxRedirects: 0 });
      if (routes[path] === "open") expect(response.status(), `${method} ${path}`).toBe(200);
      else if (routes[path] === "switched-off") expect(response.status(), `${method} ${path}`).toBe(503);
      else expect([401, 403, 404], `${method} ${path} gave ${response.status()}`).toContain(response.status());
    }
  }
});

test("every account page sends a visitor to sign in", async ({ request }) => {
  const pages = files.filter((file) => file.startsWith("account/") && file.endsWith("page.tsx")).map((file) => "/" + file.replace(/\/?page\.tsx$/, ""));
  expect(pages.length).toBeGreaterThan(12);
  for (const page of pages) {
    const path = page.replace("[board]", "example").replace("[jobId]", "123456").replace(/\[\w+\]/g, randomUUID());
    const response = await request.get(origin + path, { maxRedirects: 0 });
    const text = await response.text();
    // A page that already started streaming redirects from inside the response.
    const leaves = response.status() === 307 ? response.headers().location : /NEXT_REDIRECT;\w+;([^;]+);/.exec(text)?.[1] ?? /url=([^"]+)"/.exec(text)?.[1];
    expect(leaves, `${path} gave ${response.status()}`).toMatch(/\/sign-in$/);
  }
});

test("nothing the browser receives contains a server secret", async ({ page, person }) => {
  const scripts = new Map<string, Promise<string>>();
  page.on("response", (response) => {
    if (/javascript|html|x-component/.test(response.headers()["content-type"] ?? "") && response.ok()) scripts.set(response.url(), response.text().catch(() => ""));
  });
  for (const path of ["/", "/account/assistant", "/account/campaigns", "/account/applications", "/account/outreach", "/account/settings/profile", "/account/settings/privacy"]) await open(page, path);
  const texts = await Promise.all([...scripts].map(async ([url, text]) => ({ url, text: await text })));
  expect(texts.length).toBeGreaterThan(5);
  // Values, not names: a page may tell the person who runs Karera which setting is missing.
  const secrets = /postgres(?:ql)?:\/\/\w+:|better-auth\.session_token=\w/;
  expect(texts.filter(({ text }) => secrets.test(text) || text.includes(secretMark) || text.includes(person.password)).map(({ url }) => url)).toEqual([]);
});

test("the API page is readable on a phone and matches the document", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/docs/api");
  await expect(page.getByRole("heading", { level: 1, name: "Karera API" })).toBeVisible();
  await page.getByRole("link", { name: "List ranked jobs" }).click();
  await expect(page.getByRole("heading", { name: "List ranked jobs" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
