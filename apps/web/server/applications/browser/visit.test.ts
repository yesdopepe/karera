import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { resolveAnswers, type AnswerMap, type ApprovedFacts } from "../answers";
import { isEmpty, type AnswerValue, type FormField } from "../form";
import type { Posting } from "../posting";
import { startProviderServer } from "./test-fixtures/provider-server";
import { prepareForm, submitForm, type PreparedForm } from "./visit";

// Real Chrome against local copies of the forms. GitHub runners have Chrome too.
process.env.KARERA_BROWSER_CHANNEL ??= "chrome";
const greenhouse: Posting = { provider: "greenhouse", region: "global", board: "examplecompany", id: "4000000001" };
const lever: Posting = { provider: "lever", region: "global", board: "ExampleCompany", id: "0e0cf60a-07b7-43d8-a591-369dcbbf9154" };
const facts: ApprovedFacts = {
  contact: {
    firstName: "Deniz", lastName: "KareraDemo", email: "deniz.karera@example.invalid", phone: "+90 555 010 0203",
    city: "Istanbul", residenceCountry: "Türkiye", linkedinUrl: "https://www.linkedin.com/in/karera-synthetic-example",
    currentEmployer: "Example Company", bachelorUniversity: "Karera Üniversitesi", bachelorMajor: "Mathematics", bachelorGraduationYear: "2022",
  },
  work: null,
};
const resume = { name: "deniz-cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") };
const card = "cards[0e0cf60a-07b7-43d8-a591-369dcbbf9154]";
const own: Record<string, AnswerValue> = {
  question_102: "Data", "question_103[]": ["Python", "Go"], question_104: "I built a small job tracker.\nIt is synthetic.",
  question_105: "No", question_110: "In March", "question_106[]": ["At work", "In open source"], gdpr_consent_given: ["I agree that Example Company may store my data for 180 days."],
  [card + "[field1]"]: "Yes", [card + "[field2]"]: ["Python", "PostgreSQL"], [card + "[field3]"]: "I built a small job tracker.",
};
const person = (values: Record<string, AnswerValue>): AnswerMap =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, source: { kind: "person" as const } }]));

let server: Awaited<ReturnType<typeof startProviderServer>>;
beforeAll(async () => { server = await startProviderServer(); });
afterEach(() => server.reset());
afterAll(() => server.close());

const signal = () => AbortSignal.timeout(110_000);
const target = (posting: Posting) => ({ posting, signal: signal(), settings: server.settings });
const prepare = (posting: Posting, values = own) => prepareForm(target(posting), {
  resume, answer: (fields: FormField[]) => Promise.resolve(resolveAnswers({ fields, facts, saved: [], previous: person(values), previousFields: fields })),
});
type Filled = Extract<PreparedForm, { state: "filled" }>;
const filled = (form: PreparedForm): Filled => {
  if (form.state !== "filled") throw new Error("Form was not filled: " + form.state);
  return form;
};
const approved = (form: Filled) => ({
  adapter: form.adapter, openHash: form.openHash, filledHash: form.filledHash, resume,
  // Blank answers are not part of what the person approves.
  answers: Object.fromEntries(Object.entries(form.answers).filter(([, { value }]) => !isEmpty(value)).map(([key, { value }]) => [key, value])),
});

describe.each([["Greenhouse", greenhouse], ["Lever", lever]] as const)("%s form in a real browser", (_name, posting) => {
  it("fills every approved answer without sending anything", async () => {
    const form = filled(await prepare(posting));
    expect(form.notTaken).toEqual([]);
    expect(form.captcha).toBe(false);
    // Greenhouse shows the file name only after its upload reports 100%, which a held upload never does by itself.
    expect(form.resumeAttached).toBe(true);
    expect(form.screenshot.length).toBeGreaterThan(10_000);
    expect(form.fields.filter(({ kind }) => kind === "unknown")).toEqual([]);
    const blank = form.fields.filter(({ key, required, kind }) => required && kind !== "file" && !form.answers[key]);
    expect(blank).toEqual([]);
    expect(server.state.requested.filter((line) => !line.startsWith("GET "))).toEqual([]);
    expect(server.state.submissions).toEqual([]);
    expect(server.state.uploads).toEqual([]);
  }, 120_000);

  it("submits once after approval and stores the confirmation", async () => {
    const form = filled(await prepare(posting));
    const result = await submitForm(target(posting), approved(form));
    expect(result).toEqual({ state: "submitted", confirmation: expect.stringMatching(/received|submitted/i) as string });
    expect(server.state.submissions).toHaveLength(1);
    const sent = server.state.submissions[0]!.body;
    expect(sent).toContain("deniz.karera@example.invalid");
    expect(sent).toContain("PostgreSQL".slice(0, posting === lever ? 10 : 0));
    expect(posting === lever ? sent : server.state.uploads[0]).toContain("%PDF-1.4 synthetic");
    // Reading the CV on the provider's side would have changed the answers.
    expect(server.state.otherWrites).toEqual([]);
  }, 120_000);

  it("stops at a CAPTCHA while preparing and never submits past one", async () => {
    const form = filled(await prepare(posting));
    server.state.variant = { captcha: true };
    expect(filled(await prepare(posting)).captcha).toBe(true);
    expect(await submitForm(target(posting), approved(form))).toEqual({ state: "not_sent", reason: "captcha" });
    expect(server.state.submissions).toEqual([]);
    expect(server.state.requested.some((line) => /captcha/.test(line))).toBe(false);
  }, 120_000);

  it("hands over a login page, a closed posting and a changed form", async () => {
    const form = filled(await prepare(posting));
    server.state.variant = { login: true };
    expect(await prepare(posting)).toEqual({ state: "login" });
    expect(await submitForm(target(posting), approved(form))).toEqual({ state: "not_sent", reason: "login" });
    server.state.variant = { closed: true };
    expect(await prepare(posting)).toEqual({ state: "closed" });
    expect(await submitForm(target(posting), approved(form))).toEqual({ state: "not_sent", reason: "posting_closed" });
    server.state.variant = { extraQuestion: true };
    expect(await submitForm(target(posting), approved(form))).toEqual({ state: "not_sent", reason: "form_changed" });
    expect(server.state.submissions).toEqual([]);
    expect(server.state.uploads).toEqual([]);
  }, 120_000);

  it("waits for a slow reply", async () => {
    const form = filled(await prepare(posting));
    server.state.reply = "slow";
    expect((await submitForm(target(posting), approved(form))).state).toBe("submitted");
    expect(server.state.submissions).toHaveLength(1);
  }, 120_000);

  it.each([["lost", "unknown"], ["error", "unknown"], ["refuse", "not_sent"]] as const)("reports a %s reply as %s and tries only once", async (reply, state) => {
    const form = filled(await prepare(posting));
    server.state.reply = reply;
    expect((await submitForm(target(posting), approved(form))).state).toBe(state);
    expect(server.state.submissions).toHaveLength(1);
  }, 170_000);
});

describe("answers on the page", () => {
  it("asks a follow-up question that appears after an answer", async () => {
    const yes = filled(await prepare(greenhouse, { ...own, question_105: "Yes" }));
    expect(yes.fields.some(({ key }) => key === "question_110")).toBe(false);
    const no = filled(await prepare(greenhouse, own));
    expect(no.openHash).toBe(yes.openHash);
    expect(no.filledHash).not.toBe(yes.filledHash);
    expect(no.answers.question_110?.value).toBe("In March");
    // Approved without the follow-up, so the form no longer matches.
    const { question_110: _late, ...early } = approved(no).answers;
    expect(await submitForm(target(greenhouse), { ...approved(no), answers: early })).toEqual({ state: "not_sent", reason: "form_changed" });
    expect(server.state.submissions).toEqual([]);
  }, 120_000);

  it("tells countries with the same dial code apart, though the form shows only the code", async () => {
    const form = filled(await prepare(greenhouse, { ...own, country: "Canada +1" }));
    expect(form.notTaken).toEqual([]);
    expect(form.answers.country?.value).toBe("Canada +1");
    expect((await submitForm(target(greenhouse), { ...approved(form), answers: { ...approved(form).answers, country: "United States +1" } })).state).toBe("submitted");
    expect(server.state.submissions[0]!.body).toContain("United States +1");
  }, 120_000);

  it("records the city the provider found and drops one it does not know", async () => {
    const found = filled(await prepare(lever));
    expect(found.answers.location?.value).toBe("Istanbul, Turkey");
    const missing = filled(await prepare(lever, { ...own, location: "Nowhere" }));
    expect(missing.notTaken).toEqual(["location"]);
    expect(missing.answers.location).toBeUndefined();
  }, 120_000);

  it("shows a preselected option for review and marks an unreadable required field", async () => {
    server.state.variant = { preselected: true, unknownRequired: true };
    const { question_102: _team, ...rest } = own;
    const form = filled(await prepare(greenhouse, rest));
    expect(form.answers.question_102).toEqual({ value: "Platform", source: { kind: "form" } });
    expect(form.fields.find(({ key }) => key === "question_198")).toMatchObject({ kind: "unknown", required: true });
    expect(await submitForm(target(greenhouse), approved(form))).toEqual({ state: "not_sent", reason: "form_changed" });
    expect(server.state.submissions).toEqual([]);
  }, 120_000);

  it.each([
    ["Greenhouse", greenhouse, "question_103[]", "Python"], ["Lever", lever, "consent[marketing]", "Yes, Example Company can contact me about future job opportunities."],
  ] as const)("removes a choice the %s form made in advance when the person leaves it blank", async (_name, posting, key, option) => {
    server.state.variant = { preselected: true };
    const { [key]: _own, ...rest } = own;
    expect(filled(await prepare(posting, rest)).answers[key]).toEqual({ value: [option], source: { kind: "form" } });
    const form = filled(await prepare(posting, { ...own, [key]: [] }));
    expect(form.answers[key]).toEqual({ value: [], source: { kind: "person" } });
    expect(form.notTaken).toEqual([]);
    expect((await submitForm(target(posting), approved(form))).state).toBe("submitted");
    const sent = server.state.submissions[0]!.body;
    if (posting === lever) expect(sent).not.toMatch(/name="consent\[marketing\]"\r\n\r\n1/);
    else expect((JSON.parse(sent) as { job_application: Record<string, unknown> }).job_application[key] ?? []).toEqual([]);
  }, 120_000);

  it("keeps the person's choice when the form had chosen something else", async () => {
    server.state.variant = { preselected: true };
    const form = filled(await prepare(greenhouse, { ...own, "question_103[]": ["Go"] }));
    expect(form.notTaken).toEqual([]);
    expect(form.answers["question_103[]"]?.value).toEqual(["Go"]);
    expect(form.answers["question_106[]"]?.value).toEqual(["At work", "In open source"]);
  }, 120_000);

  it("submits a form that has no place for a CV", async () => {
    server.state.variant = { noResume: true };
    const form = filled(await prepare(lever));
    expect(form.resumeAttached).toBe(false);
    expect((await submitForm(target(lever), { ...approved(form), resume: null })).state).toBe("submitted");
  }, 120_000);

  it("does not follow a board to another website", async () => {
    server.state.variant = { elsewhere: true };
    expect(await prepare(greenhouse)).toEqual({ state: "unrecognised" });
  }, 60_000);

  it("closes the browser when the job is cancelled", async () => {
    const stop = new AbortController();
    const visit = prepareForm({ posting: greenhouse, signal: stop.signal, settings: server.settings }, {
      resume, answer: () => new Promise((_, reject) => { stop.signal.addEventListener("abort", () => reject(new Error("stopped"))); stop.abort(); }),
    });
    await expect(visit).rejects.toThrow("timeout");
    // The slot is free again for the next visit.
    expect((await prepare(greenhouse)).state).toBe("filled");
  }, 120_000);
});
