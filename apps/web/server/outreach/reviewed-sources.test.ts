import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { prepareReviewedSourcePreview, reviewedSourcePlan } from "./reviewed-sources";

const target = "docker-container-tooling";
const factUrl = "https://docs.docker.com/engine/";
const companyUrl = "https://www.docker.com/company/";
const careersUrl = "https://www.docker.com/careers/";
const factsHtml = `<main><article><h1>Docker Engine</h1>
  <p>Docker Engine is an open source containerization technology for building and containerizing your applications. Docker Engine acts as a client-server application with:</p>
  <ul>
    <li>A server with a long-running daemon process <code>dockerd</code>.</li>
    <li>APIs which specify interfaces that programs can use to talk to and instruct the Docker daemon.</li>
    <li>A command line interface (CLI) client <code>docker</code>.</li>
  </ul>
  <p>The CLI uses <a>Docker APIs</a> to control or interact with the Docker daemon through scripting or direct CLI commands. Many other Docker applications use the underlying API and CLI. The daemon creates and manages Docker objects, such as images, containers, networks, and volumes.</p>
</article></main>`;
const companyHtml = `<main><h1>Our Company</h1><a href="${careersUrl}">Join our Team</a></main>`;
const input = (fact = factsHtml, company = companyHtml) => ({
  fact: { url: factUrl, html: fact }, company: { url: companyUrl, html: company },
});

describe("reviewed Docker source preview", () => {
  it("selects only the enumerated fixed source plan", () => {
    expect(reviewedSourcePlan(target)).toEqual({ id: target, factUrl, companyUrl });
    for (const value of ["__proto__", factUrl, "unknown", null, {}]) {
      expect(reviewedSourcePlan(value)).toBeNull();
      expect(prepareReviewedSourcePreview(value, input())).toEqual({ state: "unsupported" });
    }
  });

  it("emits only pinned company evidence and a verified browse-only channel", () => {
    const result = prepareReviewedSourcePreview(target, input());
    expect(result).toMatchObject({
      state: "available", id: target, company: "Docker",
      claim: "Docker documents Engine as a client-server system with a daemon, APIs, and a command-line client.",
      canSend: false,
      channel: {
        id: "docker-careers", kind: "careers-page", url: careersUrl, sourceUrl: companyUrl,
        verification: "linked-from-official-site", fragments: ["Join our Team", careersUrl], canSend: false, email: null,
      },
    });
    if (result.state !== "available") throw new Error("Expected reviewed evidence");
    expect(result.evidence.fragments).toHaveLength(5);
    expect(result.evidence.fragments[1].text).toBe("A server with a long-running daemon process dockerd.");
    for (const { text, sha256 } of result.evidence.fragments) {
      expect(sha256).toBe(createHash("sha256").update(text).digest("hex"));
    }
    expect(result).not.toHaveProperty("recipient");
  });

  it.each([
    (html: string) => html.replace("acts as", "no longer acts as"),
    (html: string) => html.replace("long-running", "short-lived"),
    (html: string) => html.replace("<ul>", "<ul hidden>"),
    (html: string) => html.replace("<article>", '<article style="visibility: hidden">'),
    (html: string) => html.replace("<main>", "<aside>").replace("</main>", "</aside>"),
    (html: string) => html.replace("</ul>", "<li>Another unreviewed component.</li></ul>"),
    (html: string) => html.replace("Docker APIs", "another API"),
    (html: string) => html + "é".repeat(380_000),
  ])("fails closed on changed, untrusted or oversized facts", (change) => {
    expect(prepareReviewedSourcePreview(target, input(change(factsHtml)))).toEqual({ state: "unsupported" });
  });

  it.each([
    companyHtml.replace("Join our Team", "Contact us"),
    companyHtml.replace(careersUrl, "https://example.com/careers/"),
    companyHtml.replace(careersUrl, "/careers/"),
    companyHtml.replace("<a ", '<a aria-label="Email recruiting" '),
    companyHtml.replace("<a ", '<a aria-hidden="true" '),
    companyHtml.replace("</main>", `<a href="${careersUrl}">Join our Team</a></main>`),
  ])("omits an altered, ambiguous or hidden channel without altering the fact", (html) => {
    expect(prepareReviewedSourcePreview(target, input(factsHtml, html))).toMatchObject({
      state: "available", channel: null, canSend: false,
    });
  });

  it("requires exact source identities regardless of HTML contents", () => {
    const docs = input();
    expect(prepareReviewedSourcePreview(target, {
      ...docs, fact: { ...docs.fact, url: factUrl + "?forward=1" },
    })).toEqual({ state: "unsupported" });
    expect(prepareReviewedSourcePreview(target, {
      ...docs, company: { ...docs.company, url: "https://example.com/company/" },
    })).toMatchObject({ state: "available", channel: null, canSend: false });
    expect(prepareReviewedSourcePreview(target, { fact: docs.fact })).toMatchObject({ channel: null });
  });
});
