import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { makeGreenhouseQuestionReader } from "../../apps/web/server/leads/greenhouse-questions";
import { buildReview, type ApplicationDraft } from "../../apps/web/app/account/application-preview/greenhouse/answers";
import { reviewEmployerProject, summarizeEmployerDrafts } from "../../apps/web/app/account/application-preview/greenhouse/employer-answer";
import { approvedCvFactsSchema } from "../../apps/web/app/account/application-preview/profile/cv/facts";

type Group = { id: string; label: string; kinds: string[]; names: string[]; requiredness: string };
type Form = { postingId: string; state: string; source: string; groups: Group[] };
const corpus: { syntheticApprovedFacts: ApplicationDraft; forms: Form[] } =
  JSON.parse(readFileSync(new URL("real-corpus-greenhouse.json", import.meta.url), "utf8"));

// Reconstruct the frozen core inputs only. No raw HTML, choices, hidden controls,
// or supplemental sections. Never inject draftKind or read any gold answers.
async function readQuestions(form: Form) {
  assert.equal(form.state, "observed");
  const groups = form.groups.filter(({ id }) => /^q\d+$/u.test(id));
  const questions = groups.map(({ id, label, kinds, names, requiredness }, i) => {
    assert.equal(id, "q" + (i + 1));
    assert.equal(kinds.length, names.length);
    assert.ok(requiredness === "required" || requiredness === "optional");
    return { label, required: requiredness === "required", fields: kinds.map((type, j) => ({ type, name: names[j] })) };
  });
  const reader = makeGreenhouseQuestionReader(async (url, init) => {
    assert.equal(url, form.source);
    assert.equal(init?.method, "GET");
    assert.equal(init?.body, undefined);
    return Response.json({ id: form.postingId, title: "Offline fixture", questions,
      absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/" + form.postingId });
  });
  const result = await reader(form.postingId);
  assert.equal(result.status, "ready");
  assert.equal(result.questions.length, groups.length);
  return result.questions;
}

const approved = (project: string) => approvedCvFactsSchema.parse({
  v: 1, approvedAt: "2026-12-10T12:00:00Z",
  facts: { role: "Developer", skills: "Go, Ruby, AI, testing", project },
});

// Expected IDs and evidence are fixed independently of the reader's predictions.
// Each row is a separate synthetic profile, not facts combined into one CV.
const profiles = [
  { id: "release", cv: approved("I wrote a Ruby deployment script to prevent stale builds. It saved 2.5 hours."),
    target: "8916232002:q14", quotes: ["I wrote a Ruby deployment script", "to prevent stale builds", "It saved 2.5 hours"], gaps: [] },
  { id: "ai", cv: approved("I developed an agentic code review and testing workflow in Rust."),
    target: "8935315002:q15", quotes: ["I developed an agentic code review and testing workflow in Rust"], gaps: [] },
  { id: "partial", cv: approved("I created a Go release CLI to reduce manual steps."),
    target: "8916232002:q14", quotes: ["I created a Go release CLI", "to reduce manual steps"], gaps: ["outcome"] },
  { id: "unapproved", cv: null },
  { id: "skills-only", cv: approved("") },
  { id: "unrelated", cv: approved("I implemented a billing dashboard in Go.") },
  { id: "ambiguous", cv: approved("I created a Go release service with another person.") },
  { id: "sensitive", cv: approved("I wrote an AI-assisted code review and testing tool for medical records.") },
];

test("frozen project answers have traceable quotes and never enter the ready numerator", async () => {
  const targets = new Set(["8916232002", "8935315002"]);
  const seen = new Set<string>();
  const counts = {
    targeted: { postings: 0, groups: 0, trials: 0, drafts: 0 },
    controls: { postings: 0, groups: 0, trials: 0, drafts: 0 },
  };
  const hits: string[] = [];
  for (const form of corpus.forms) {
    assert.ok(!seen.has(form.postingId));
    seen.add(form.postingId);
    const bucket = targets.has(form.postingId) ? counts.targeted : counts.controls;
    const questions = await readQuestions(form);
    const { answers } = buildReview(questions, corpus.syntheticApprovedFacts);
    bucket.postings++;
    bucket.groups += questions.length;
    for (const profile of profiles) {
      let drafts = 0;
      for (const [i, question] of questions.entries()) {
        bucket.trials++;
        const key = form.postingId + ":q" + (i + 1);
        const review = reviewEmployerProject(question, profile.cv);
        if (key !== profile.target) {
          assert.equal(review.state, "manual", profile.id + " " + key);
          continue;
        }
        assert.equal(question.required, true);
        assert.equal(review.state, "draft", profile.id + " " + key);
        assert.equal(review.answer, profile.cv?.facts.project);
        assert.equal(review.source.field, "project");
        assert.deepEqual(review.evidence.map(({ quote }) => quote), profile.quotes);
        assert.deepEqual(review.gaps, profile.gaps);
        assert.equal(answers[i].state, "manual");
        assert.ok(!("value" in answers[i]));
        hits.push(profile.id);
        drafts++;
      }
      assert.deepEqual(summarizeEmployerDrafts(questions, profile.cv), { draftCount: drafts });
      bucket.drafts += drafts;
    }
  }
  assert.deepEqual(hits.sort(), ["ai", "partial", "release"]);
  assert.deepEqual(counts, {
    targeted: { postings: 2, groups: 32, trials: 256, drafts: 3 },
    controls: { postings: 6, groups: 91, trials: 728, drafts: 0 },
  });
});
