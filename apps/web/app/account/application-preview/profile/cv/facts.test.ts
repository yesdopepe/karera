import { describe, expect, it } from "vitest";

import { approvedCvFactsSchema, blankCvFacts, cvTextLimit, experienceDryRun, extractCvFactDraft } from "./facts";

describe("CV fact extraction", () => {
  it("accepts only supported labelled lines and ignores personal and unknown fields", () => {
    const review = extractCvFactDraft(
      "Synthetic applicant\nRole: Data Analyst\nSkills: SQL, Python\nProject: Built a dashboard\n" +
      "Email: sample@example.com\nPhone: +90 555 555 0150\nAddress: Private\nWork authorized: Yes",
    );
    expect(review).toEqual({
      facts: { role: "Data Analyst", skills: "SQL, Python", project: "Built a dashboard" }, ambiguous: [],
    });
  });

  it("handles explicit Turkish labels without interpreting unlabelled text", () => {
    const review = extractCvFactDraft("Ünvan: Veri analisti\nBECERİLER: SQL\nProje: Örnek pano\nI know R.");
    expect(review.facts).toEqual({ role: "Veri analisti", skills: "SQL", project: "Örnek pano" });
  });

  it("omits conflicts, oversized values, and contact material inside a recognized field", () => {
    const review = extractCvFactDraft(
      `Role: Analyst\nTitle: Intern\nSkills: ${"x".repeat(161)}\nProject: Contact sample@example.com`,
    );
    expect(review).toEqual({ facts: blankCvFacts, ambiguous: ["role"] });
    expect(extractCvFactDraft("x".repeat(cvTextLimit) + "\nSkills: SQL").facts).toEqual(blankCvFacts);
  });
});

describe("approved experience dry run", () => {
  it("does not generate from unapproved, empty, or unknown fact structures", () => {
    expect(experienceDryRun(null)).toBeNull();
    expect(approvedCvFactsSchema.safeParse({ v: 1, approvedAt: "2026-12-06T00:00:00.000Z", facts: blankCvFacts }).success).toBe(false);
    expect(approvedCvFactsSchema.safeParse({
      v: 1, approvedAt: "2026-12-06T00:00:00.000Z", facts: { ...blankCvFacts, project: "Built a demo", workAuthorization: "Yes" },
    }).success).toBe(false);
  });

  it("uses approved facts only and leaves missing claims out", () => {
    const approved = approvedCvFactsSchema.parse({
      v: 1, approvedAt: "2026-12-06T00:00:00.000Z",
      facts: { role: "", skills: "SQL", project: "Built a sample dashboard." },
    });
    expect(experienceDryRun(approved)).toEqual({
      answer: "My skills include SQL. One project contribution: Built a sample dashboard.",
      sources: [{ label: "Skills", value: "SQL" }, { label: "Project contribution", value: "Built a sample dashboard." }],
    });
  });
});

describe("structured resume sections", () => {
  it("extracts whole recognized terms from skill groups without contact data", () => {
    const input = [
      "Work Experience", "Software Developer\tJan 2024 – Present", "SKILLS",
      "Programming Languages: Java, sample@example.invalid, SQL",
      "Tools: Docker, java", "Education", "Tools: Kubernetes",
    ].join("\n");
    expect(extractCvFactDraft(input).facts).toEqual({
      role: "Software Developer", skills: "Java, Docker, SQL", project: "",
    });
  });
  it("does not treat unrelated tool mentions as skills or override explicit entries", () => {
    expect(extractCvFactDraft("Summary\nTools: Java").facts).toEqual(blankCvFacts);
    expect(extractCvFactDraft("Skills: Java\nTechnical skills\nTools: Docker").facts.skills).toBe("Java");
  });
});
