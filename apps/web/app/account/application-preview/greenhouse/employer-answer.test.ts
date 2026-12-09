import { describe, expect, it } from "vitest";
import { releaseToolQuestionLabel, makeGreenhouseQuestionReader } from "../../../../server/leads/greenhouse-questions";
import { draftEmployerProject, reviewEmployerProject } from "./employer-answer";

const question = { label: releaseToolQuestionLabel, draftKind: "release_tool" as const };
const approved = (project: string) => ({
  v: 1 as const, approvedAt: "2026-12-06T10:00:00Z", facts: { role: "Engineer", skills: "Go, Ruby, CI/CD", project },
});

describe("drafting for the verified GitLab release engineering question", () => {
  const contribution = "I built a CI/CD release tool in Go to make rollbacks easier.";
  it("uses the exact approved project without inventing a measurable outcome", () => {
    expect(draftEmployerProject(question, approved(contribution))).toBe(contribution);
    expect(reviewEmployerProject(question, approved(contribution))).toEqual({
      state: "draft",
      answer: contribution,
      source: { field: "project", label: "Approved project contribution" },
      evidence: [
        { detail: "personal_work", quote: "I built a CI/CD release tool in Go" },
        { detail: "problem", quote: "to make rollbacks easier" },
      ],
      gaps: ["outcome"],
    });
  });
  it("quotes a problem, personal work and an explicitly reported outcome from one fact", () => {
    const project = "I built a CI/CD release tool in Go to reduce rollback delays. It cut rollback time from 20 to 8 minutes.";
    expect(reviewEmployerProject(question, approved(project))).toEqual({
      state: "draft",
      answer: project,
      source: { field: "project", label: "Approved project contribution" },
      evidence: [
        { detail: "personal_work", quote: "I built a CI/CD release tool in Go" },
        { detail: "problem", quote: "to reduce rollback delays" },
        { detail: "outcome", quote: "It cut rollback time from 20 to 8 minutes" },
      ],
      gaps: [],
    });
  });
  it("preserves an owned Ruby script and distinguishes an explicit outcome from an unstated problem", () => {
    const project = "I created an internal Ruby deployment script. It saved 3 minutes per rollout.";
    const review = reviewEmployerProject(question, approved(project));
    expect(review).toMatchObject({ state: "draft", answer: project, gaps: ["problem"] });
  });
  it("does not use separate skills, missing approval, ambiguous ownership, or a different question", () => {
    for (const project of ["I built an internal deployment pipeline.", "I wrote a parser in Go.", "I wrote a parser in Go for post-deployment logs.",
      "I planned to build a release tool in Go.", "I helped a team member build a deployment tool in Go.",
      "I built a deployment tool without Ruby.", "We built a CI/CD tool in Ruby.",
      "I built a CI/CD release tool in Python. I also wrote a parser in Go.",
      "I built a deployment script in Go-style Python.",
      "I built a deployment script with Go tutorials.",
      "I built a deployment script in Go, using Python for the implementation.",
      "I built a deployment tool in Go/no-go planning."]) {
      expect(draftEmployerProject(question, approved(project))).toBeNull();
    }
    expect(draftEmployerProject(question, null)).toBeNull();
    expect(draftEmployerProject({ label: "Are you authorized to work?" }, approved(contribution))).toBeNull();
    expect(reviewEmployerProject({ ...question, label: "Describe a different project" }, approved(contribution)))
      .toEqual({ state: "manual", reason: "unsupported" });
    expect(reviewEmployerProject(question, approved(""))).toEqual({ state: "manual", reason: "missing_approval" });
  });
  it("classifies only the exact employer label using a standalone textarea", async () => {
    const reader = makeGreenhouseQuestionReader(async () => Response.json({
      id: 8916232002, title: "Software Engineer, Delivery : Release",
      absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/8916232002",
      questions: [
        { label: releaseToolQuestionLabel, required: true, fields: [{ name: "question_93", type: "textarea" }] },
        { label: releaseToolQuestionLabel, required: true, fields: [{ name: "question_94", type: "input_text" }] },
        { label: "Why do you want to join GitLab?", required: true, fields: [{ name: "question_95", type: "textarea" }] },
      ],
    }));
    const result = await reader("8916232002");
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.questions.map((q) => q.draftKind)).toEqual(["release_tool", undefined, undefined]);
      expect(result.questions.every((q) => q.suggest === null)).toBe(true);
    }
  });
});
