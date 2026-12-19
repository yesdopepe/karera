import { languagePromptLabel, priorEmploymentPromptLabel, sponsorshipPromptLabel } from "./greenhouse-questions";
import { describe, expect, it, vi } from "vitest";
import { blankDraft, buildReview } from "../../app/account/application-preview/greenhouse/answers";
import { confirmApplicantAnswer, selectApplicantPrompts }
  from "../../app/account/application-preview/greenhouse/applicant-prompts";
import { aiReviewToolQuestionLabel, makeGreenhouseQuestionReader, releaseToolQuestionLabel } from "./greenhouse-questions";

const id = "8916232002";
const field = (name: string, type = "input_text") => ({ name, type });
const question = (label: string, fields: unknown[], required = true) => ({ label, fields, required });
const body = (questions: unknown = [], extra = {}) => ({
  id: Number(id), title: "Delivery &amp; Release", absolute_url: `https://boards.greenhouse.io/gitlab/jobs/${id}/?utm_source=example`,
  questions, ...extra,
});
const json = (data: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(data), {
  ...init, headers: { "Content-Type": "application/json", ...init.headers },
});
const reader = (data: unknown) => makeGreenhouseQuestionReader(vi.fn<typeof fetch>(async () => json(data)));

describe("public Greenhouse application questions", () => {
  it("uses only a positive numeric job id on an allowlisted fixed GET", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(body()));
    const read = makeGreenhouseQuestionReader(fetcher);
    for (const bad of ["0", "0001", "-1", "+1", "1\n", "1/2", "1?x", "١٢٣", "1234567890123456789", "https://example.org/1"]) {
      await expect(read(bad)).resolves.toEqual({ status: "not_found" });
    }
    expect(fetcher).not.toHaveBeenCalled();
    await expect(read(id)).resolves.toEqual({ status: "no_questions" });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      `https://boards-api.greenhouse.io/v1/boards/gitlab/jobs/${id}?questions=true`,
      expect.objectContaining({ method: "GET", redirect: "error", cache: "no-store", signal: expect.any(AbortSignal) }),
    );
    expect(fetcher.mock.calls[0][1]?.body).toBeUndefined();
  });

  it("keeps a closed posting separate from a similarly titled live listing and a transient outage", async () => {
    const liveId = "8916232003";
    let unavailable = false;
    const fetcher = vi.fn<typeof fetch>(async (request) => {
      const requested = new URL(String(request)).pathname.split("/").at(-1);
      if (requested === id) return new Response(null, { status: unavailable ? 503 : 410 });
      if (requested === liveId) return json(body([question("Describe your accounting experience", [field("question_124", "textarea")])], {
        id: Number(liveId), absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/${liveId}`,
      }));
      throw new Error("Unexpected job request");
    });
    const read = makeGreenhouseQuestionReader(fetcher);
    await expect(read(id)).resolves.toEqual({ status: "not_found" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(read(liveId)).resolves.toMatchObject({
      status: "ready", url: `https://job-boards.greenhouse.io/gitlab/jobs/${liveId}`,
      questions: [expect.objectContaining({ label: "Describe your accounting experience" })],
    });
    unavailable = true;
    await expect(read(id)).resolves.toEqual({ status: "unavailable" });
    expect(fetcher.mock.calls.map(([request]) => new URL(String(request)).pathname.split("/").at(-1)))
      .toEqual([id, liveId, id]);
  });

  it("maps four known singleton fields, normalizes URLs, and groups alternatives as one question", async () => {
    const read = reader(body([
      question(" First  Name ", [field("first_name")]),
      question("Last Name", [field("last_name")]),
      question("Email", [field("email")]),
      question("Phone", [field("phone")], false),
      question("R&#233;sum&#233;&nbsp;/CV", [field("resume", "input_file"), field("resume_text", "textarea")]),
      question("<b>Work authorization?</b> <script>code</script>", [field("question_974", "multi_value_single_select")]),
      question("Hidden", [field("latitude", "input_hidden")]),
    ]));
    await expect(read(id)).resolves.toEqual({
      status: "ready", title: "Delivery & Release", url: `https://job-boards.greenhouse.io/gitlab/jobs/${id}`,
      questions: [
        { id: "question-1", label: "First Name", required: true, suggest: "firstName", controls: [{ kind: "text" }] },
        { id: "question-2", label: "Last Name", required: true, suggest: "lastName", controls: [{ kind: "text" }] },
        { id: "question-3", label: "Email", required: true, suggest: "email", controls: [{ kind: "text" }] },
        { id: "question-4", label: "Phone", required: false, suggest: "phone", controls: [{ kind: "text" }] },
        { id: "question-5", label: "Résumé /CV", required: true, suggest: null, controls: [{ kind: "file upload" }, { kind: "long text" }] },
        { id: "question-6", label: "Work authorization?", required: true, suggest: null, controls: [{ kind: "single choice" }] },
      ],
    });
  });

  it("guides exact applicant questions without supplying an answer or changing the review score", async () => {
    const options = [{ label: "No", value: 100 }, { label: "Yes", value: "101" }];
    const language = field("question_42");
    const visa = { ...field("question_43", "multi_value_single_select"), values: options };
    const get = async (items: unknown[]) => {
      const result = await reader(body(items))(id);
      if (result.status !== "ready") throw new Error("Fixture did not load");
      return buildReview(result.questions, blankDraft);
    };
    const good = await get([
      question(languagePromptLabel, [language]), question(sponsorshipPromptLabel, [visa]),
      question("Resume/CV", [field("resume", "input_file")]),
    ]);
    expect(selectApplicantPrompts(good.answers)).toEqual([
      { id: "question-1", label: languagePromptLabel, kind: "short-text" },
      { id: "question-2", label: sponsorshipPromptLabel, kind: "yes-no" },
    ]);
    expect(good).toMatchObject({ ready: 0, requiredOutstanding: 3 });
    expect(good.answers.every(answer => answer.state === "manual")).toBe(true);
    for (const bad of [
      [question(languagePromptLabel, [language], false)],
      [{ label: languagePromptLabel, fields: [language] }],
      [question(languagePromptLabel, [{ ...language, maxlength: 5 }])],
      [question(languagePromptLabel, [language, field("extra", "input_hidden")])],
      [question(languagePromptLabel + "<small>for professional work only</small>", [language])],
      [question(languagePromptLabel, [language]), question(languagePromptLabel, [field("question_44")])],
      [question(languagePromptLabel, [language]), question("Another prompt", [language])],
      [{ ...question(sponsorshipPromptLabel, [visa]), conditional: true }],
      [question(sponsorshipPromptLabel, [{ ...visa, disabled: true }])],
      [question(sponsorshipPromptLabel, [{ ...visa, values: [{ ...options[0], disabled: true }, options[1]] }])],
      [question(sponsorshipPromptLabel, [{ ...visa, values: [options[0], { label: "Yes", value: "100" }] }])],
      [question(sponsorshipPromptLabel, [{ ...visa, values: [options[0], { label: "Yes — if eligible", value: 101 }] }])],
      [question(sponsorshipPromptLabel, [{ ...visa, values: [...options, { label: "Unsure", value: 102 }] }])],
    ]) expect(selectApplicantPrompts((await get(bad)).answers)).toEqual([]);
    expect(confirmApplicantAnswer("yes-no", "Yes")).toBe("Yes");
    expect(confirmApplicantAnswer("yes-no", "No")).toBe("No");
    for (const candidate of ["", "yes", " No", "Maybe"]) expect(confirmApplicantAnswer("yes-no", candidate)).toBeNull();
    expect(confirmApplicantAnswer("short-text", "  Rust and TypeScript ")).toBe("Rust and TypeScript");
    for (const candidate of ["", " -- ", "x".repeat(161), "Rust\nGo", "Rust\u202eGo"]) {
      expect(confirmApplicantAnswer("short-text", candidate)).toBeNull();
    }
  });

  it("asks for the captured GitLab scripting self-assessment only when the exact required Yes/No control is present", async () => {
    // Q3 metadata pins this posting, label, name, type and requiredness;
    // the particular Yes/No option IDs below are synthetic.
    const posting = "8556658002";
    const label = "Do you have strong proficiency in at least one modern scripting language (Python, JavaScript/TypeScript, or similar) and a solid understanding of REST APIs, GraphQL, and integration patterns?";
    const control = {
      ...field("question_36667494002", "multi_value_single_select"),
      values: [{ label: "Yes", value: 840 }, { label: "No", value: "841" }],
    };
    const get = async (items: unknown[], job = posting) => {
      const result = await reader(body(items, { id: Number(job), absolute_url: `https://boards.greenhouse.io/gitlab/jobs/${job}` }))(job);
      if (result.status !== "ready") throw new Error("Fixture did not load");
      return buildReview(result.questions, { ...blankDraft, firstName: "Synthetic" });
    };

    const exact = await get([question(label, [control])]);
    expect(exact).toMatchObject({ ready: 0, requiredOutstanding: 1, answers: [{ state: "manual", suggest: null }] });
    expect(exact.answers[0]).not.toHaveProperty("value");
    expect(selectApplicantPrompts(exact.answers)).toEqual([{ id: "question-1", label, kind: "yes-no" }]);
    expect(selectApplicantPrompts((await get([question(label, [control])], id)).answers)).toEqual([]);
    for (const items of [
      [question(label, [{ ...control, name: "question_36667494003" }])],
      [question(label + " <small>Commercial work only</small>", [control])],
      [question(label, [control], false)],
      [{ ...question(label, [control]), conditional: true }],
      [question(label, [control, field("other", "input_hidden")])],
      [question(label, [{ ...control, values: [{ label: "Yes (with GraphQL)", value: 840 }, control.values[1]] }])],
      [question(label, [control]), question("Another question", [control])],
    ]) {
      const review = await get(items);
      expect(review.ready).toBe(0);
      expect(selectApplicantPrompts(review.answers)).toEqual([]);
    }
  });

  it("asks the applicant about exactly the known GitLab prior work question, without treating No as a default", async () => {
    const label = "Have you previously worked at or consulted for GitLab?";
    expect(priorEmploymentPromptLabel).toBe(label);
    const control = {
      ...field("question_39382477002", "multi_value_single_select"),
      values: [{ label: "Yes", value: 56 }, { label: "No", value: 57 }],
    };
    const readReview = async (items: unknown[]) => {
      const result = await reader(body(items))(id);
      if (result.status !== "ready") throw new Error("Fixture did not load");
      return buildReview(result.questions, blankDraft);
    };

    const good = await readReview([question(label, [control])]);
    expect(good).toMatchObject({ ready: 0, requiredOutstanding: 1, answers: [{ state: "manual" }] });
    expect(selectApplicantPrompts(good.answers)).toEqual([{ id: "question-1", label, kind: "yes-no" }]);
    for (const unsupported of [
      [question(label, [control], false)],
      [{ label, fields: [control] }],
      [question(label + " (in the last two years)", [control])],
      [question(label + "<small>Employees only</small>", [control])],
      [question(label + "\u200b", [control])],
      [question("Have you previously worked at or consulted for Another Employer?", [control])],
      [{ ...question(label, [control]), depends_on: { question_id: 3 } }],
      [question(label, [{ ...control, values: [{ label: "Yes", value: 56 }, { label: "No, not as an employee", value: 57 }] }])],
      [question(label, [{ ...control, values: [{ label: "Yes", value: 56 }, { label: "No", value: "56" }] }])],
      [question(label, [{ ...control, type: "multi_value_multi_select" }])],
      [question(label, [control, field("extra", "input_hidden")])],
      [question(label, [control]), question(label, [{ ...control, name: "question_39412345" }])],
      [question(label, [control]), question("Another prompt", [control])],
    ]) expect(selectApplicantPrompts((await readReview(unsupported)).answers)).toEqual([]);
  });

  it("does not suggest from label guesses, wrong field kinds, or multiple alternatives", async () => {
    const read = reader(body([
      question("Email", [field("question_974")]),
      question("Work authorization", [field("email")]),
      question("First Name", [field("first_name", "textarea")]),
      question("Phone", [field("phone"), field("other_phone")]),
      question("Last Name", [field("last_name", "multi_value_single_select")]),
    ]));
    const result = await read(id);
    expect(result.status).toBe("ready");
    if (result.status === "ready") expect(result.questions.map((q) => q.suggest)).toEqual([null, null, null, null, null]);
  });

  it("maps exact reusable questions but rejects lookalikes and different controls", async () => {
    const read = reader(body([
      question("Portfolio URL", [field("website")]),
      question("Earliest start date", [field("start_date", "input_date")]),
      question("LinkedIn profile URL", [field("question_974")]),
      question("Your reference's LinkedIn URL", [field("question_975")]),
      question("Portfolio URL", [field("website", "input_file")]),
      question("Earliest start date", [field("start_date"), field("other")]),
      question("LinkedIn URL", [field("question_976", "multi_value_single_select")]),
      question("Portfolio URL", [field("question_977")]),
    ]));
    const result = await read(id);
    expect(result.status).toBe("ready");
    if (result.status === "ready") expect(result.questions.map((q) => q.suggest)).toEqual([
      "portfolioUrl", "earliestStartDate", "linkedinUrl", null, null, null, null, null,
    ]);
  });

  it.each([
    [aiReviewToolQuestionLabel, "question_39446330002", "ai_review_tool"],
    [releaseToolQuestionLabel, "question_39053070002", "release_tool"],
  ])("recognises exact standalone project prompts but never marks them filled: %s", async (label, name, kind) => {
    const text = field(name, "textarea");
    const result = await reader(body([
      question(label, [text]),
      question(label, [text], false),
      { label, fields: [text] },
      question(label, [field(name)]),
      question(label, [field("resume_text", "textarea")]),
      question(label, [text, field("metadata", "input_hidden")]),
      question(label + " Include your legal status.", [text]),
      question("<b>" + label + "</b>", [text]),
    ], { compliance: [question(label, [text])], location_questions: [question(label, [text])] }))(id);
    if (result.status !== "ready") throw new Error("Expected parsed questions");
    expect(result.questions.filter(q => q.draftKind).map(q => [q.id, q.draftKind])).toEqual([
      ["question-1", kind], ["question-2", kind],
    ]);
    const review = buildReview(result.questions.slice(0, 2), blankDraft);
    expect(review.ready).toBe(0);
    expect(review.requiredOutstanding).toBe(1);
  });

  it("allows the trailing ASCII space on GitLab 8935315002 without trusting display normalization", async () => {
    const jobId = "8935315002";
    const text = field("question_39446330002", "textarea");
    const label = aiReviewToolQuestionLabel + " ";
    const result = await reader(body([
      question(label, [text]),
      question(" " + label, [text]),
      question(label.replace("code review", "code  review"), [text]),
      question("Extra: " + label, [text]),
      question(label + "and your age", [text]),
      question(label + "<br>", [text]),
      question(label + "&nbsp;", [text]),
      question(label + "\u200b", [text]),
      question(label + "\u00a0", [text]),
      question(label, [field(text.name)]),
      { label, fields: [text] },
    ], { id: Number(jobId), absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/" + jobId }))(jobId);
    if (result.status !== "ready") throw new Error("Expected parsed questions");
    expect(result.questions.filter(q => q.draftKind).map(q => q.id)).toEqual(["question-1", "question-2"]);
    expect(result.questions[0]).toMatchObject({
      label: aiReviewToolQuestionLabel, required: true, draftKind: "ai_review_tool", suggest: null,
    });
    expect(buildReview(result.questions.slice(0, 1), blankDraft)).toMatchObject({ ready: 0, requiredOutstanding: 1 });
  });

  it("prepares an exact published residence option from an approved fact only", async () => {
    const option = (label: string) => ({ label, value: 1 });
    const single = (values: unknown[]) => [{ ...field("question_123", "multi_value_single_select"), values }];
    const label = "What is your current country of residence?";
    const result = await reader(body([
      question(label, single([option("Turkey"), option("Germany")])),
      question(label, single([option("Turkey"), option("Türkiye")])),
      question(label, single([option("Germany")])),
      question(label, single([option("<b>Turkey</b>")])),
      question("Are you authorized to work in Turkey?", single([option("Turkey")])),
      question("Please choose the country in which you are located.", single([option("Turkey")])),
    ]))(id);
    if (result.status !== "ready") throw new Error("Expected parsed questions");
    const approved = buildReview(result.questions, { ...blankDraft, residenceCountry: "Türkiye" });
    expect(approved.answers.map((answer) => answer.state)).toEqual(["ready", "manual", "manual", "manual", "manual", "manual"]);
    expect(approved.answers[0]).toMatchObject({ value: "Turkey", controls: [{ kind: "single choice", choiceCount: 2 }] });
    expect(buildReview(result.questions, blankDraft).ready).toBe(0);
  });

  it("keeps groups separate and never treats missing requiredness as optional", async () => {
    const result = await reader(body([{ label: "Email", fields: [field("email")] }], {
      location_questions: [
        question("City", [field("location")]),
        question("Street", [field("street")], false),
        { label: "Extra city control", fields: [field("other")] },
        question("Hidden latitude", [field("latitude", "input_hidden")]),
      ],
      compliance: [question("Sensitive attest", [field("other")], false)],
      demographic_questions: { questions: [{ required: false }, { required: true }] },
    }))(id);
    if (result.status !== "ready") throw new Error("Expected parsed questions");
    expect(result.questions.map((q) => [q.id, q.requirementUnverified ? "unknown" : q.required, q.suggest])).toEqual([
      ["question-1", "unknown", null], ["manual-location", true, null], ["manual-location-2", false, null], ["manual-location-3", "unknown", null],
      ["manual-compliance-1", false, null], ["manual-demographics", false, null], ["manual-demographics-2", true, null],
    ]);
    expect(JSON.stringify(result)).not.toMatch(/Sensitive attest|Hidden latitude/);
  });

  it("shows minimal supplemental manual groups without exposing answer options or hidden metadata", async () => {
    const read = reader(body([question("First Name", [field("first_name")])], {
      location_questions: [question("Location", [field("location")], false), question("Latitude", [field("latitude", "input_hidden")])],
      data_compliance: [{ requires_processing_consent: true, requires_retention_consent: true }],
      demographic_questions: { questions: [{ label: "Sensitive attribute", required: false, answer_options: ["Private answer"] }] },
    }));
    const result = await read(id);
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.questions.slice(1).map(({ id, required, suggest }) => [id, required, suggest])).toEqual([
        ["manual-location", false, null], ["manual-consent", true, null], ["manual-demographics", false, null],
      ]);
      expect(JSON.stringify(result)).not.toMatch(/Private answer|Sensitive attribute|Latitude/);
    }
  });

  it("reads nested compliance questions without exposing sensitive content or guessing", async () => {
    const result = await reader(body([question("Email", [field("email")])], {
      compliance: [{ type: "eeoc", questions: [
        question("Sensitive optional attribute", [field("attr", "multi_value_single_select")], false),
        question("Sensitive required attestation", [field("attestation", "multi_value_single_select")]),
        { label: "Sensitive unverified metadata", fields: [field("unknown")] },
      ] }],
    }))(id);
    if (result.status !== "ready") throw new Error("Expected parsed questions");
    expect(result.questions.slice(1).map((q) => [q.id, q.required, q.requirementUnverified, q.suggest])).toEqual([
      ["manual-compliance-1", false, undefined, null],
      ["manual-compliance-2", true, undefined, null],
      ["manual-compliance-3", false, true, null],
    ]);
    expect(JSON.stringify(result)).not.toContain("Sensitive");
  });

  it("reports an incomplete inventory if a nested compliance section exceeds the cap", async () => {
    const result = await reader(body([question("Email", [field("email")])], {
      compliance: [{ type: "eeoc", questions: Array.from({ length: 121 }, () => question("Sensitive", [field("a")], false)) }],
    }))(id);
    if (result.status !== "ready") throw new Error("Expected parsed questions");
    expect(result.questions).toHaveLength(122);
    expect(result.questions.at(-1)).toMatchObject({ id: "manual-compliance-more", requirementUnverified: true, suggest: null });
  });

  it.each([
    [[], undefined],
    [[question("Hidden location", [field("latitude", "input_hidden")])], undefined],
    [null, true],
    [undefined, true],
  ] as const)("keeps published supplemental questions when core metadata is empty or missing: %j", async (core, expectedCoreUnavailable) => {
    const result = await reader(body(core, {
      questions: core,
      location_questions: [question("Location", [field("location")])],
      data_compliance: [{ requires_processing_consent: true }],
      demographic_questions: { questions: [{ label: "Private choice", required: false }] },
    }))(id);
    if (result.status !== "ready") throw new Error("Expected supplemental questions");
    expect(result.questions.map((q) => q.id)).toEqual([
      "manual-location", "manual-consent", "manual-demographics",
    ]);
    const review = buildReview(result.questions, blankDraft);
    expect(review).toMatchObject({ ready: 0, requiredOutstanding: 2 });
    expect(result.coreMetadataUnavailable).toBe(expectedCoreUnavailable);
    expect(review.answers.every((q) => q.state === "manual")).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/Private choice|Hidden location/);
  });

  it("rejects different posting IDs or disallowed destinations even on otherwise valid responses", async () => {
    for (const extra of [
      { id: 1 },
      { absolute_url: `https://job-boards.greenhouse.io/different/jobs/${id}` },
      { absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/${id}/apply` },
      { absolute_url: `https://job-boards.greenhouse.io.example.com/gitlab/jobs/${id}` },
      { absolute_url: `https://user@boards.greenhouse.io/gitlab/jobs/${id}` },
    ]) {
      await expect(reader(body([question("Email", [field("email")])], extra))(id)).resolves.toEqual({ status: "unavailable" });
    }
  });

  it("distinguishes removed jobs, missing questions, and supplier failure or corruption", async () => {
    const withStatus = (status: number) => makeGreenhouseQuestionReader(vi.fn<typeof fetch>(async () => new Response(null, { status })));
    for (const status of [404, 410]) await expect(withStatus(status)(id)).resolves.toEqual({ status: "not_found" });
    for (const status of [301, 429, 500]) await expect(withStatus(status)(id)).resolves.toEqual({ status: "unavailable" });
    await expect(reader(body([], { questions: undefined }))(id)).resolves.toEqual({ status: "no_questions" });
    await expect(reader(body({ unexpected: true }))(id)).resolves.toEqual({ status: "unavailable" });
    await expect(reader(body([question("Email", [])]))(id)).resolves.toEqual({ status: "unavailable" });
    const disconnected = makeGreenhouseQuestionReader(vi.fn<typeof fetch>().mockRejectedValue(new Error("disconnected")));
    await expect(disconnected(id)).resolves.toEqual({ status: "unavailable" });
  });

  it("bounds supplier body size and maximum field count instead of silently hiding required inputs", async () => {
    const bigResponse = makeGreenhouseQuestionReader(vi.fn<typeof fetch>(async () =>
      json(body(), { headers: { "Content-Length": String(2 * 1024 * 1024) } })));
    await expect(bigResponse(id)).resolves.toEqual({ status: "unavailable" });
    const streamedTooLarge = makeGreenhouseQuestionReader(vi.fn<typeof fetch>(async () =>
      json(body([], { content: "a".repeat(1024 * 1024) }))));
    await expect(streamedTooLarge(id)).resolves.toEqual({ status: "unavailable" });
    await expect(reader(body(Array.from({ length: 121 }, () => question("Test", [field("other")]))))(id))
      .resolves.toEqual({ status: "unavailable" });
  });
});
