import { describe, expect, it } from "vitest";

import { readPageText, chunkBlocks } from "./page-text";
import { readCompanySite } from "./read-site";
import { parseRobots, robotsAllow } from "./robots";
import { careersChannels, companySite, onCompanyHost, pageKind, planPages, type CompanySite } from "./site";
import { fakeSite, html, type FakePage } from "./test-fixtures/fake-site";

const site: CompanySite = { host: "example.com", url: "https://example.com/" };
const home = html(`<nav><a href="/about">About</a><a href="/careers">Careers</a><a href="https://other.org/about">Partner</a></nav>
  <main><p>Example Robotics builds arms for bakeries.</p></main>`);
const read = (pages: Record<string, FakePage>) => {
  const fake = fakeSite(pages);
  return readCompanySite(site, { fetcher: fake.fetcher, pauseMs: 0 }).then((result) => ({ result, requested: fake.requested }));
};

describe("company website input", () => {
  it("accepts how people type a website", () => {
    for (const value of ["example.com", "http://www.example.com/", " https://example.com/about?x=1 "]) {
      expect(companySite(value)).toMatchObject({ host: "example.com" });
    }
  });
  it("refuses private, shared and job board addresses", () => {
    for (const value of ["", "localhost", "https://127.0.0.1/", "http://169.254.169.254/latest", "https://user:pass@example.com", "ftp://example.com", "example.com:8080", "two words"]) {
      expect(companySite(value), value).toBe("invalid");
    }
    expect(companySite("https://www.linkedin.com/company/example")).toBe("shared");
    expect(companySite("https://boards.greenhouse.io/example")).toBe("job_board");
  });
  it("does not treat a look-alike host as the company", () => {
    const allowed = onCompanyHost("example.com");
    expect(allowed("docs.example.com")).toBe(true);
    expect(allowed("notexample.com")).toBe(false);
    expect(allowed("example.com.attacker.net")).toBe(false);
  });
});

describe("robots.txt", () => {
  it("uses the group for this reader, then the longest matching rule", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: OtherBot\nUser-agent: KareraBot\nDisallow: /team\nAllow: /team/public$\nCrawl-delay: 2");
    expect(rules.delayMs).toBe(2_000);
    expect(robotsAllow(rules, "https://example.com/about")).toBe(true);
    expect(robotsAllow(rules, "https://example.com/team/private")).toBe(false);
    expect(robotsAllow(rules, "https://example.com/team/public")).toBe(true);
    expect(robotsAllow(rules, "https://example.com/team/public/more")).toBe(false);
  });
  it("handles wildcards in the middle of a path", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /*/private*.html$");
    expect(robotsAllow(rules, "https://example.com/en/private-list.html")).toBe(false);
    expect(robotsAllow(rules, "https://example.com/en/private-list.html?x=1")).toBe(true);
  });
});

/** Half an emoji is replaced when it is written as UTF-8. */
const survivesUtf8 = (value: string) => Buffer.from(value).toString() === value;

describe("page text", () => {
  it("leaves out what a visitor cannot see", () => {
    const page = readPageText(html(`<p>We build arms.</p><p hidden>hidden one</p><p style="display: none">hidden two</p>
      <div aria-hidden="true">hidden three</div><script>hidden four</script><!-- hidden five --><div id="cookie-banner">Accept cookies</div>`), "https://example.com/");
    expect(page.blocks).toEqual(["We build arms."]);
    expect(page.visibleText).not.toMatch(/hidden|cookies/);
  });
  it("keeps footer text out of evidence but available for printed addresses", () => {
    const page = readPageText(html("<main><p>We build arms.</p></main><footer>jobs@example.com</footer>"), "https://example.com/");
    expect(page.blocks).toEqual(["We build arms."]);
    expect(page.visibleText).toContain("jobs@example.com");
  });
  it("never cuts a character in half, which the database would refuse", () => {
    const chunks = chunkBlocks(["x" + "\u{1F916}".repeat(1_000)]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => survivesUtf8(chunk))).toBe(true);
    expect(chunks.join("")).toBe("x" + "\u{1F916}".repeat(1_000));
    const page = readPageText(html("<p>Text here.</p>", `<title>x${"\u{1F916}".repeat(200)}</title>`), "https://example.com/");
    expect(survivesUtf8(page.title ?? "")).toBe(true);
  });
  it("splits long text without losing a word", () => {
    const words = Array.from({ length: 600 }, (_, index) => "word" + index);
    const chunks = chunkBlocks([words.join(" ")]);
    expect(chunks.every((chunk) => chunk.length <= 900)).toBe(true);
    expect(chunks.join(" ").split(" ")).toEqual(words);
  });
});

describe("choosing pages", () => {
  const link = (url: string, text = "") => ({ url, text });
  it("keeps to the company's domain and skips legal, sign-in and file links", () => {
    const planned = planPages("https://example.com/", [link("https://example.com/about"), link("https://evil.net/about"), link("https://example.com/login"),
      link("https://example.com/terms-of-service"), link("https://example.com/brochure-about.pdf"), link("https://status.example.com/about")], "example.com", 12);
    expect(planned.filter(({ guessed }) => !guessed).map(({ url }) => url)).toEqual(["https://example.com/about"]);
  });
  it("lists a careers page and a hiring board as places to visit", () => {
    const channels = careersChannels([{ url: "https://example.com/", kind: "home", links: [link("https://example.com/careers"), link("https://example.com/careers/engineer"),
      link("https://example.com/files/careers/interview-guide.pdf"), link("https://jobs.lever.co/example/123"), link("https://jobs.lever.co/example/456")] }], "example.com");
    expect(channels.map(({ url }) => url).sort()).toEqual(["https://example.com/careers", "https://jobs.lever.co/example"]);
  });
});

describe("careers channels", () => {
  it("does not take a blog post about careers for a place to apply", () => {
    const posts = ["https://blog.example.com/careers/our-interns-share-their-experience", "https://example.com/blog/careers/meet-the-team"];
    const links = [...posts, "https://example.com/careers"].map((url) => ({ url, text: "Careers" }));
    expect(careersChannels([{ url: "https://example.com/", kind: "home", links }], "example.com").map(({ url }) => url)).toEqual(["https://example.com/careers"]);
    expect(posts.map((url) => pageKind(url, "Careers"))).toEqual(["blog", "blog"]);
  });
  it("lists one careers page and one board, not every language or board address", () => {
    const links = ["https://example.com/careers", "https://example.com/fr/careers", "https://example.com/pt-br/careers", "https://boards.greenhouse.io/example",
      "https://job-boards.greenhouse.io/example/jobs/1"].map((url) => ({ url, text: "" }));
    expect(careersChannels([{ url: "https://example.com/", kind: "home", links }], "example.com").map(({ url }) => url))
      .toEqual(["https://example.com/careers", "https://boards.greenhouse.io/example"]);
  });
});

describe("reading a site", () => {
  it("reads linked pages and never leaves the company's domain", async () => {
    const { result, requested } = await read({
      "https://example.com/": home,
      "https://example.com/about": html("<main><p>We are 40 people in Izmir.</p></main>"),
      "https://example.com/careers": { status: 302, location: "https://elsewhere.net/jobs" },
    });
    expect(result).toMatchObject({ ok: true, pages: [{ kind: "home" }, { kind: "about" }] });
    expect(requested.every((url) => new URL(url).hostname === "example.com")).toBe(true);
  });
  it("does not request a page that robots.txt forbids, also after a redirect", async () => {
    const { result, requested } = await read({
      "https://example.com/robots.txt": { status: 200, type: "text/plain", body: "User-agent: *\nDisallow: /about\nDisallow: /internal" },
      "https://example.com/": home,
      "https://example.com/about": html("<p>Not for robots.</p>"),
      "https://example.com/careers": { status: 301, location: "/internal/careers" },
      "https://example.com/internal/careers": html("<p>Also not for robots.</p>"),
    });
    expect(requested).not.toContain("https://example.com/about");
    expect(result).toMatchObject({ ok: true, skipped: 2 });
    expect(JSON.stringify(result)).not.toContain("not for robots");
  });
  it("reads nothing when robots.txt cannot be checked", async () => {
    const { result, requested } = await read({ "https://example.com/robots.txt": { status: 503 }, "https://example.com/": home });
    expect(result).toEqual({ ok: false, error: "blocked_by_site" });
    expect(requested).toEqual(["https://example.com/robots.txt"]);
  });
  it.each([
    [{ status: 403 }, "blocked_by_site"], [{ status: 500 }, "unreachable"], [{ status: 301, location: "https://new-name.net/" }, "moved"], [html(""), "no_text"],
  ] as [FakePage, string][])("explains why a site could not be read (%#)", async (page, error) => {
    expect((await read({ "https://example.com/": page })).result).toEqual({ ok: false, error });
  });
  it("says a site is down instead of claiming it refused", async () => {
    const down = fakeSite({ "https://example.com/": home }, () => Promise.reject(new Error("connection refused")));
    expect(await readCompanySite(site, { fetcher: down.fetcher, pauseMs: 0 })).toEqual({ ok: false, error: "unreachable" });
  });
  it("tells a person whose whole site moved where the problem is, also when robots.txt moved with it", async () => {
    const { result } = await read({
      "https://example.com/robots.txt": { status: 301, location: "https://new-name.net/robots.txt" },
      "https://example.com/": { status: 301, location: "https://new-name.net/" },
    });
    expect(result).toEqual({ ok: false, error: "moved" });
  });
  it("tries www when the bare address does not answer", async () => {
    const fake = fakeSite({ "https://www.example.com/": html("<p>Example Robotics builds arms for bakeries.</p>") },
      (host) => host === "example.com" ? Promise.reject(new Error("no such name")) : undefined);
    expect(await readCompanySite(site, { fetcher: fake.fetcher, pauseMs: 0 })).toMatchObject({ ok: true, pages: [{ url: "https://www.example.com/" }] });
  });
  it("stops after eight pages", async () => {
    const kinds = ["about", "about-us", "team", "product", "products", "platform", "solutions", "contact", "careers", "docs", "blog", "engineering", "features"];
    const pages: Record<string, FakePage> = { "https://example.com/": html(kinds.map((name) => `<a href="/${name}">${name}</a>`).join("") + "<p>Home text.</p>") };
    for (const name of kinds) pages["https://example.com/" + name] = html(`<p>Text of ${name}.</p>`);
    const { result } = await read(pages);
    expect(result.ok && result.pages).toHaveLength(8);
  });
});
