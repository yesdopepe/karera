import { describe, expect, it, vi } from "vitest";
import { buildLeverFormReview } from "../../app/account/application-preview/lever/form-review";
import { makeLeverApplicationFormReader, parseLeverApplicationForm } from "./lever-form";

const id = "5934d4a2-14d7-4056-a336-b470b60df581";
const url = `https://jobs.lever.co/getmidas/${id}/apply`;
const group = (label: string, control: string, marked = false) => `<li class="application-question"><div class="application-label">${label}${marked ? '<span class="required">✱</span>' : ''}</div><div class="application-field">${control}</div></li>`;
const doc = (content: string, source = url) => `<!doctype html><head><meta property="og:url" content="${source}"></head><body><form id="application-form" method="POST"><ul>${content}</ul></form></body>`;
const htmlResponse = (html: string, extra: ResponseInit = {}) => new Response(html, { ...extra, headers: {
  "content-type": "text/html; charset=utf-8", ...extra.headers,
} });

describe("Lever public form discovery", () => {
  it("classifies required controls, groups choices once and skips provider internals", () => {
    const result = parseLeverApplicationForm(doc([
      group("Resume/CV", '<input type="file" name="resume" hidden>', true),
      group("Email", '<input name="email" type="email" data-qa="email-input" required>'),
      group("Current location", '<input name="location" data-qa="location-input"><input name="selectedLocation" type="hidden">', true),
      group("Degree", '<select name="school" required><option value="">Select…</option><option value="other">Other</option><option value="arch">Architecture</option></select>'),
      group("Degree (If Other)", '<input name="custom-other">'),
      group("Area of interest", '<input name="area" type="radio" required><input name="area" type="radio"><input name="unused" type="hidden">'),
      group("Tell us about your work", '<textarea name="kind"></textarea>'),
      '<li class="application-question"><label><input type="checkbox" name="consent[marketing]"><p class="application-answer-alternative">Future contact <small>Privacy notice</small></p></label></li>',
      '<input type="hidden" name="origin" value="not-part-of-a-review">',
    ].join("")), url);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("Expected metadata");
    expect(result.questions.map(({ label, requiredness, kind, choiceCount, mapping }) => [label, requiredness, kind, choiceCount, mapping])).toEqual([
      ["Resume/CV", "required", "file upload", undefined, null],
      ["Email", "required", "text", undefined, "email"],
      ["Current location", "required", "location widget", undefined, null],
      ["Degree", "required", "single choice", 2, null],
      ["Degree (If Other)", "unverified", "text", undefined, null],
      ["Area of interest", "required", "single choice", 2, null],
      ["Tell us about your work", "optional", "long text", undefined, null],
      ["Future contact", "optional", "multiple choice", 1, null],
    ]);
    expect(JSON.stringify(result)).not.toContain("not-part-of-a-review");
  });

  it("maps only exact approved values and declines duplicate, conditional and deceptive controls", () => {
    const result = parseLeverApplicationForm(doc([
      group("Full name", '<input name="name" data-qa="name-input" required>'),
      group("LinkedIn URL", '<input name="urls[LinkedIn]" type="url" required>'),
      group("Portfolio URL", '<input name="urls[Portfolio]">'),
      group("LinkedIn URL", '<input name="custom[0]">'),
      group("Work authorization", '<input name="phone" data-qa="phone-input" required>'),
      group("Email", '<input name="email" data-qa="email-input" type="email" required>'),
      group("Email", '<input name="email" data-qa="email-input" type="email" required>'),
      group("Phone", '<input name="phone" data-qa="phone-input" aria-required="false" required>'),
      group("Phone", '<input name="phone" data-qa="phone-input" data-show-if="unspecified">'),
    ].join("")), url);
    if (result.status !== "ready") throw new Error("Expected metadata");
    const profile = {
      firstName: "Synthetic", lastName: "Applicant", phone: "+12345678", email: "owner-only@example.test",
      linkedinUrl: "https://www.linkedin.com/in/synthetic-applicant",
      portfolioUrl: "https://portfolio.example.test/",
    };
    const review = buildLeverFormReview(result.questions, profile);
    expect(review.answers.map(({ value }) => value)).toEqual([
      "Synthetic Applicant", profile.linkedinUrl, profile.portfolioUrl, null, null, null, null, null, null,
    ]);
    expect(review).toMatchObject({ ready: 3, requiredOutstanding: 3, unverifiedCount: 2 });
    expect(buildLeverFormReview(result.questions, null).ready).toBe(0);
    expect(buildLeverFormReview(result.questions, { ...profile, linkedinUrl: "https://www.linkedin.com/company/not-a-person" }).ready).toBe(2);
  });

  it("keeps absent or mismatched form pages unverified rather than empty", () => {
    const question = group("Full name", '<input name="name" data-qa="name-input">');
    expect(parseLeverApplicationForm(doc(question, "https://jobs.lever.co/commencis/" + id + "/apply"), url)).toEqual({ status: "unverified" });
    expect(parseLeverApplicationForm(doc(question).replace('id="application-form"', 'id="sign-in"'), url)).toEqual({ status: "unverified" });
    expect(parseLeverApplicationForm(doc('<input type="hidden" name="origin">'), url)).toEqual({ status: "unverified" });
    expect(parseLeverApplicationForm(doc(question), url + "?redirection=1")).toEqual({ status: "unverified" });
  });

  it("fetches only a canonical allowlisted GET, omits credentials and caps responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => htmlResponse(doc(group("Full name", '<input name="name" data-qa="name-input">'))));
    const read = makeLeverApplicationFormReader(fetcher);
    expect(await read("__proto__", id)).toEqual({ status: "not_found" });
    expect(await read("getmidas", id + "?bad")).toEqual({ status: "not_found" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await read("getmidas", id)).toMatchObject({ status: "ready", url });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({
      method: "GET", headers: { Accept: "text/html" }, credentials: "omit", redirect: "error",
    }));
    expect(fetcher.mock.calls[0][1]).not.toHaveProperty("body");
    fetcher.mockResolvedValueOnce(htmlResponse("", { status: 410 }));
    expect(await read("getmidas", id)).toEqual({ status: "not_found" });
    fetcher.mockResolvedValueOnce(new Response("{}", { headers: { "content-type": "application/json" } }));
    expect(await read("getmidas", id)).toEqual({ status: "unavailable" });
    fetcher.mockResolvedValueOnce(htmlResponse("x".repeat(2 * 1024 * 1024 + 1)));
    expect(await read("getmidas", id)).toEqual({ status: "unavailable" });
  });
});
