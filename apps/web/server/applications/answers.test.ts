import { describe, expect, it } from "vitest";

import type { Llm } from "../llm/client";
import { missingAnswers, resolveAnswers, savedAnswerFor, type ApprovedFacts } from "./answers";
import { draftAnswers, draftFacts } from "./drafts";
import type { FormField } from "./form";
import { normalizeText, questionTopic } from "./questions";

const field = (label: string, more: Partial<FormField> = {}): FormField =>
  ({ key: normalizeText(label).replace(/ /g, "_"), label, kind: "text", required: true, section: "main", ...more });
const yesNo = { kind: "select" as const, options: ["Yes", "No"] };
const facts: ApprovedFacts = {
  contact: {
    firstName: "Deniz", lastName: "KareraDemo", email: "deniz@example.invalid", phone: "+90 555 010 0203", city: "Istanbul",
    residenceCountry: "Türkiye", githubUrl: "https://github.com/karera-example", bachelorUniversity: "Karera University", bachelorGraduationYear: "2022",
  },
  work: { role: "Data analyst", facts: [{ label: "Skills", text: "Python, SQL" }, { label: "Project", text: "Built a job tracker used by 40 students" }] },
};
const resolve = (fields: FormField[], extra: Partial<Parameters<typeof resolveAnswers>[0]> = {}) => resolveAnswers({ fields, facts, saved: [], previous: {}, previousFields: fields, ...extra });

describe("who answers a question", () => {
  it.each([
    ["Are you legally authorized to work in Türkiye?", "visa"], ["Will you require visa sponsorship?", "visa"], ["Çalışma izniniz var mı?", "visa"],
    ["What are your salary expectations?", "salary"], ["Maaş beklentiniz nedir?", "salary"],
    ["What is your gender?", "demographic"], ["Doğum tarihiniz", "demographic"], ["Do you have a disability?", "demographic"],
    ["Have you ever been convicted of a crime?", "legal"], ["Are you bound by a non-compete agreement?", "legal"], ["TC Kimlik No", "legal"], ["Are you subject to any employment agreements?", "legal"],
    ["I agree to the privacy notice", "consent"], ["KVKK aydınlatma metnini okudum", "consent"], ["Can we send you marketing emails?", "consent"],
    ["Do you have the right to live and work in Germany?", "visa"], ["Can you work in the US without restriction?", "visa"], ["Do you hold a valid residence permit?", "visa"],
    ["How much do you want to earn?", "salary"], ["What is your expected annual package?", "salary"],
    ["Do you identify as a person of color?", "demographic"], ["Are you married?", "demographic"],
    ["Have you ever been arrested?", "legal"], ["Are you a U.S. person?", "legal"], ["Are you over 21?", "legal"],
    ["Legal first name", "general"], ["Why do you want this role?", "general"], ["Do you have a degree in Marketing?", "general"],
  ])("%s is %s", (label, topic) => expect(questionTopic(field(label))).toBe(topic));

  it("does not carry an answer over to another question under the same id", () => {
    const before = field("Are you willing to travel?", { ...yesNo, key: "cards[1][field0]" });
    const after = field("Have you worked here before?", { ...yesNo, key: "cards[1][field0]" });
    const previous = { "cards[1][field0]": { value: "Yes", source: { kind: "person" as const } } };
    expect(resolve([before], { previous })).toEqual(previous);
    expect(resolve([after], { previous, previousFields: [before] })).toEqual({});
  });

  it("leaves personal questions blank even when a saved answer matches", () => {
    const fields = [field("Will you require visa sponsorship?", yesNo), field("What are your salary expectations?")];
    const saved = fields.map(({ label }) => ({ questionKey: normalizeText(label), answer: "No" }));
    expect(resolve(fields, { saved })).toEqual({});
    // It is offered for the person to choose instead.
    expect(savedAnswerFor(fields[0]!, saved)).toBe("No");
  });
});

describe("answers from approved facts", () => {
  it("fills whole questions and leaves similar ones alone", () => {
    const answers = resolve([
      field("First Name"), field("Full name"), field("Email address", { kind: "email" }), field("GitHub URL"),
      field("Country", { key: "country", kind: "select", options: ["United States +1", "Turkey +90"] }),
      field("Which country are you based in?", { kind: "select", options: ["Turkey", "Germany"] }),
      field("Which city would you like to work in?"), field("Emergency contact phone"), field("Name of your referee"), field("LinkedIn profile"),
    ]);
    expect(Object.values(answers).map(({ value }) => value)).toEqual([
      "Deniz", "Deniz KareraDemo", "deniz@example.invalid", "https://github.com/karera-example", "Turkey +90", "Turkey",
    ]);
  });

  it("says where the person lives only when the question names countries", () => {
    const answer = (label: string) => Object.values(resolve([field(label, yesNo)]))[0]?.value;
    expect(answer("Are you currently based in Türkiye?")).toBe("Yes");
    expect(answer("Do you live in the United States or Canada?")).toBe("No");
    expect(answer("Are you located in Istanbul?")).toBeUndefined();
    expect(answer("Are you based in Turkey and willing to travel?")).toBeUndefined();
    expect(answer("Are you located in Poland or willing to relocate there?")).toBeUndefined();
  });

  it("does not choose between two countries that share a dial code", () => {
    const shared = field("Country", { key: "country", kind: "select", options: ["United States +1", "Canada +1"] });
    const abroad = { ...facts, contact: { ...facts.contact!, phone: "+1 555 010 0203" } };
    expect(resolve([shared], { facts: abroad })).toEqual({});
  });

  it("reuses a saved answer only when it is still a choice", () => {
    const question = "Where did you hear about us?";
    const saved = [{ questionKey: normalizeText(question), answer: "LinkedIn" }];
    const at = (options: string[]) => resolve([field(question, { kind: "select", options })], { saved });
    expect(Object.values(at(["LinkedIn", "Friend"]))).toEqual([{ value: "LinkedIn", source: { kind: "saved" } }]);
    expect(at(["Friend", "Event"])).toEqual({});
  });

  it("keeps the person's own choice, also a blank one, until the form no longer offers it", () => {
    const team = field("Team", { kind: "select", options: ["Data", "Web"] });
    const own = (value: string) => ({ team: { value, source: { kind: "person" as const } }, first_name: { value: "", source: { kind: "person" as const } } });
    const name = field("First name");
    expect(resolve([team, name], { previous: own("Data") })).toEqual(own("Data"));
    expect(missingAnswers([team, name], own("Data"))).toEqual([name]);
    expect(resolve([team], { previous: own("Sales") })).toEqual({});
  });
});

describe("drafts", () => {
  const story = field("Tell us about a project", { kind: "textarea" });
  const language = field("Main language", { kind: "select", options: ["Python", "Java"] });
  const pay = field("What are your salary expectations?");
  const reply = (...answers: { question: string; values: string[]; sources: { fact: string; quote: string }[] }[]) => {
    const sent: unknown[] = [];
    const llm: Llm = { model: "test", json: (request) => { sent.push(request.data); return Promise.resolve(request.schema.parse({ answers }) as never); } };
    return { llm, sent };
  };
  const draft = (llm: Llm) => draftAnswers({ fields: [story, language, pay], answers: {}, facts, llm, job: { title: "Analyst", company: "Acme" } });
  const good = { question: "q0", values: ["I built a job tracker used by 40 students."], sources: [{ fact: "fact2", quote: "job tracker used by 40 students" }] };

  it("sends approved work facts but no contact details or personal questions", async () => {
    const { llm, sent } = reply(good);
    const answers = await draft(llm);
    expect(answers.tell_us_about_a_project).toMatchObject({ value: good.values[0], source: { kind: "draft" } });
    const text = JSON.stringify(sent);
    expect(text).toContain("Python, SQL");
    for (const hidden of ["deniz@example.invalid", "KareraDemo", "555", "Istanbul", "salary"]) expect(text).not.toContain(hidden);
    expect(draftFacts({ contact: null, work: null })).toEqual([]);
  });

  it.each([
    ["a quote that is not in the fact", { ...good, sources: [{ fact: "fact2", quote: "led a team" }] }],
    ["no source", { ...good, sources: [] }], ["an unknown fact", { ...good, sources: [{ fact: "salary", quote: "x" }] }],
    ["a number the facts do not have", { ...good, values: ["I have 7 years of experience."] }],
    ["an option that is not offered", { question: "q1", values: ["Rust"], sources: [{ fact: "fact1", quote: "Python" }] }],
    ["a question that was not sent", { ...good, question: "q2" }],
  ])("drops an answer with %s", async (_name, answer) => expect(await draft(reply(answer).llm)).toEqual({}));
});
