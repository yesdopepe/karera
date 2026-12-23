import { describe, expect, it, vi } from "vitest";

import { rankContact, type RankInput } from "./contact-rank";
import { createHunter, verificationStatus } from "./hunter";
import { businessAddress, officialContacts } from "./official-contacts";
import { readPageText } from "./page-text";
import type { PageKind } from "./site";
import { html } from "./test-fixtures/fake-site";

const contactsOn = (body: string, kind: PageKind = "contact") =>
  officialContacts([{ url: "https://example.com/contact", kind, text: readPageText(html(body), "https://example.com/contact") }], "example.com");

describe("addresses printed by the company", () => {
  it("keeps hiring and general addresses on the company's own domain", () => {
    const found = contactsOn(`<p>jobs@example.com</p><footer>info@example.com, agency@other.net, someone@gmail.com</footer><a href="mailto:team%40example.com?subject=x">Write</a>`);
    expect(found.map(({ email }) => email).sort()).toEqual(["info@example.com", "jobs@example.com", "team@example.com"]);
    expect(found.find(({ email }) => email === "jobs@example.com")).toMatchObject({ name: "Hiring team", source: "company_official", sourceUrl: "https://example.com/contact" });
  });
  it("leaves out machine, legal and sample addresses, and hidden ones", () => {
    expect(contactsOn(`noreply@example.com privacy@example.com you@example.com kvkk@example.com <span hidden>trap@example.com</span>`)).toEqual([]);
  });
  it("does not trust addresses in documentation or blog posts", () => {
    expect(contactsOn("jobs@example.com", "docs")).toEqual([]);
    expect(contactsOn("jobs@example.com", "blog")).toEqual([]);
  });
  it("accepts business addresses only", () => {
    expect(businessAddress(" Deniz@Example.com ")).toBe("deniz@example.com");
    for (const value of ["deniz@gmail.com", "deniz@hotmail.com.tr", "deniz", "a@b", "x@example.com, y@example.com", "deniz@example..com"]) expect(businessAddress(value), value).toBeNull();
  });
});

describe("ranking", () => {
  const person = (values: Partial<RankInput>): RankInput => ({ email: "deniz@example.com", title: null, source: "hunter", verification: "verified", ...values });
  const order = (role: string | null, ...people: RankInput[]) => people.map((item) => ({ item, ...rankContact(item, role) })).sort((a, b) => b.score - a.score);

  it("puts applicants' addresses and recruiters before unrelated people", () => {
    const ranked = order("Backend engineer", person({ title: "Sales manager" }), person({ title: "Head of Engineering" }), person({ email: "careers@example.com", title: null }), person({ title: "Talent partner" }));
    expect(ranked.map(({ item }) => item.title)).toEqual([null, "Talent partner", "Head of Engineering", "Sales manager"]);
    expect(ranked.every(({ reason }) => reason.length > 10)).toBe(true);
  });
  it("understands Turkish titles", () => {
    expect(rankContact(person({ title: "Yazılım Müdürü" }), "Backend engineer").score).toBeGreaterThan(rankContact(person({ title: "Muhasebe Uzmanı" }), "Backend engineer").score);
  });
  it("never lets an address that bounces lead", () => {
    const ranked = order(null, person({ title: "Recruiter", verification: "invalid" }), person({ title: "Accountant", verification: "unverified" }));
    expect(ranked[0]?.item.title).toBe("Accountant");
  });
});

describe("Hunter", () => {
  const respond = (body: unknown, status = 200) => vi.fn<typeof fetch>(() => Promise.resolve(status === 200 ? Response.json(body) : new Response(null, { status })));
  const hunter = (send: typeof fetch, claim = () => Promise.resolve(true)) => createHunter({ env: { KARERA_HUNTER_API_KEY: "test-only" }, claim, send });
  const row = (values: object) => ({ value: "deniz@example.com", type: "personal", confidence: 91, first_name: "Deniz", last_name: "Example", position: "Recruiter",
    sources: [{ uri: "https://example.com/team", still_on_page: true }], ...values });

  it("only calls a valid result verified", () => {
    expect(["valid", "accept_all", "unknown", "webmail", "invalid", "disposable"].map((value) => verificationStatus(value as "valid")))
      .toEqual(["verified", "risky", "risky", "risky", "invalid", "invalid"]);
  });
  it("keeps work addresses on the company's domain that have a public source", async () => {
    const send = respond({ data: { emails: [row({}), row({ value: "x@gmail.com" }), row({ value: "x@other.net" }), row({ value: "y@example.com", sources: [] }),
      row({ value: "z@example.com", first_name: null, last_name: null }), row({ value: "w@example.com", sources: [{ uri: "javascript:alert(1)" }] })] } });
    expect(await hunter(send).search("example.com")).toEqual([
      { name: "Deniz Example", title: "Recruiter", email: "deniz@example.com", source: "hunter", sourceUrl: "https://example.com/team", confidence: .91 },
    ]);
  });
  it("sends the key in a header, never in the address", async () => {
    const send = respond({ data: { status: "valid", score: 97 } });
    expect(await hunter(send).verify("deniz@example.com")).toEqual({ result: "valid", confidence: .97 });
    const [url, init] = send.mock.calls[0]!;
    expect(url).not.toContain("test-only");
    expect(new Headers(init?.headers).get("x-api-key")).toBe("test-only");
  });
  it.each([[202, "still_checking"], [429, "provider_limit"], [403, "provider_limit"], [451, "opted_out"], [500, "unavailable"], [401, "unavailable"]])(
    "reports status %i once and does not retry", async (status, code) => {
      const send = respond({}, status);
      await expect(hunter(send).verify("deniz@example.com")).rejects.toMatchObject({ code });
      expect(send).toHaveBeenCalledTimes(1);
    });
  it("does not call the provider without a key or without budget", async () => {
    const send = respond({});
    await expect(hunter(send, () => Promise.resolve(false)).search("example.com")).rejects.toMatchObject({ code: "limit_reached" });
    await expect(createHunter({ env: {}, claim: () => Promise.resolve(true), send }).search("example.com")).rejects.toMatchObject({ code: "not_configured" });
    expect(send).not.toHaveBeenCalled();
  });
});
