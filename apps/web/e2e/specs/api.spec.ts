import { origin } from "../support/settings";
import { expect, test } from "../support/test";

test("the documented API answers signed-in people only, and only about themselves", async ({ person, context, playwright }) => {
  const guest = await playwright.request.newContext({ baseURL: origin });
  const document = await (await guest.get("/api/openapi.json")).json() as { paths: Record<string, Record<string, { security?: unknown[] }>> };
  const reads = Object.entries(document.paths).filter(([path, methods]) => methods.get && !path.includes("{"));
  expect(reads.length).toBeGreaterThan(5);
  for (const [path, { get }] of reads) {
    const open = !get?.security?.length;
    expect((await guest.get("/api/v1" + path)).status(), path + " without a session").toBe(open ? 200 : 401);
    expect((await context.request.get(origin + "/api/v1" + path)).status(), path).toBe(200);
  }
  const account = await (await context.request.get(origin + "/api/v1/account")).json() as { email: string };
  expect(account.email).toBe(person.email);
  await guest.dispose();
});

test("a change from another site is refused before it reaches a procedure", async ({ person, context, database }) => {
  for (const headers of [{ Origin: "https://attacker.example" }, { Origin: "null" }] as Record<string, string>[]) {
    const response = await context.request.post(origin + "/api/trpc/account.delete", { headers, data: { confirm: true, password: person.password } });
    expect(response.status()).toBe(403);
  }
  expect((await database.query('select 1 from "user" where id = $1', [person.id])).rowCount).toBe(1);
});

test("pages carry the content policy and a different nonce each time", async ({ context }) => {
  const nonces = new Set<string>();
  for (const path of ["/", "/sign-in", "/sign-in"]) {
    const response = await context.request.get(origin + path);
    const policy = response.headers()["content-security-policy"] ?? "";
    const nonce = /script-src 'self' 'nonce-([^']+)' 'strict-dynamic'/.exec(policy)?.[1] ?? "";
    expect(policy).toContain("frame-ancestors 'none'");
    expect(nonce.length).toBeGreaterThan(20);
    nonces.add(nonce);
    const scripts = [...(await response.text()).matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag);
    expect(scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`))).toEqual([]);
  }
  expect(nonces.size).toBe(3);
});
