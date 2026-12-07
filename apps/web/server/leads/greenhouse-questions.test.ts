import { describe, expect, it, vi } from "vitest";
import { makeGreenhouseQuestionReader } from "./greenhouse-questions";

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
        { id: "question-1", label: "First Name", required: true, suggest: "firstName" },
        { id: "question-2", label: "Last Name", required: true, suggest: "lastName" },
        { id: "question-3", label: "Email", required: true, suggest: "email" },
        { id: "question-4", label: "Phone", required: false, suggest: "phone" },
        { id: "question-5", label: "Résumé /CV", required: true, suggest: null },
        { id: "question-6", label: "Work authorization?", required: true, suggest: null },
      ],
    });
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
