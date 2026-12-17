import { expect, it } from "vitest";
import { jobRankingLimits, jobRankingModelJsonSchema, prepareJobRankingSnapshot,
  verifyJobRankingResult, type JobRankingInput } from "./job-ranking-contract";

const ghId = "6543219874";
const leverId = "5934d4a2-14d7-4056-a336-b470b60df581";
const sourceDate = "2026-12-17T01:00:00.000Z";
const revision = "08eae656-376f-4f8a-9026-ab756e3a0a74";
const replacement = "ad6d0ae8-be5f-43d1-b7c8-607bd87dbd26";
const skill = "PostgreSQL";
const input: JobRankingInput = {
  approvedMemoryRevision: revision,
  confirmedPreferencesVersion: "a".repeat(64),
  scopePartial: true,
  context: [
    { kind: "fact", recordId: "b".repeat(64), field: "skill", value: skill },
    { kind: "preference", field: "location", value: "İstanbul" },
    { kind: "preference", field: "role", value: "Data engineer" },
  ],
  listings: [
    { provider: "Greenhouse", id: "greenhouse:gitlab:" + ghId, url: "https://job-boards.greenhouse.io/gitlab/jobs/" + ghId,
      company: "Fixture board 1", title: "Data Engineer", location: null, workplace: null,
      description: "We use PostgreSQL and modern data tooling.", sourceVersion: "c".repeat(64), observedAt: sourceDate },
    { provider: "Lever", id: "lever:getmidas:" + leverId, url: "https://jobs.lever.co/getmidas/" + leverId,
      company: "Fixture board 2", title: "Data Engineer", location: "İstanbul, Türkiye", workplace: "Hybrid",
      description: null, sourceVersion: "d".repeat(64), observedAt: sourceDate },
  ],
};
const output = { schemaVersion: 1, recommendations: [
  { jobRef: "j1", reasons: [{ relationship: "related_experience", candidateRef: "c1",
    field: "description", quote: "We use PostgreSQL" }], uncertainties: [] },
  { jobRef: "j2", reasons: [{ relationship: "location_preference", candidateRef: "c2",
    field: "location", quote: "İstanbul" }], uncertainties: [] },
] };
function snapshot(data = input) {
  const found = prepareJobRankingSnapshot(data);
  if (!found) throw new Error("Fixture failed validation");
  return found;
}

it("uses the original title/links from exact ATS identities and shows the evidence and unknowns", () => {
  const ranked = verifyJobRankingResult(snapshot(), input, output);
  expect(ranked).toMatchObject({ status: "ranked", partial: true, considered: 2, unranked: 0, recommendations: [
    { posting: { provider: "Greenhouse", board: "gitlab", postingId: ghId },
      reviewHref: "/account/application-preview/greenhouse/" + ghId,
      reasons: [{ listingQuote: "We use PostgreSQL", context: { value: skill } }],
      unknowns: ["eligibility", "location", "workplace"] },
    { posting: { provider: "Lever", board: "getmidas", postingId: leverId },
      reviewHref: "/account/application-preview/lever/getmidas/" + leverId,
      reasons: [{ listingQuote: "İstanbul", context: { kind: "preference", field: "location", value: "İstanbul" } }],
      unknowns: ["eligibility", "requirements"] },
  ] });
});

it("gives the model short refs, never IDs, links, revisions or the complete candidate snapshot", () => {
  const ready = snapshot();
  expect(ready.modelInput.context[0]).toEqual({ ref: "c1", kind: "fact", field: "skill", value: skill });
  expect(ready.modelInput.jobs[0]).toMatchObject({ ref: "j1", title: "Data Engineer" });
  const payload = JSON.stringify(ready.modelInput);
  for (const hidden of [ghId, leverId, revision, "b".repeat(64), "https://job-boards.greenhouse.io"]) {
    expect(payload).not.toContain(hidden);
  }
  expect(jobRankingModelJsonSchema()).toMatchObject({ required: ["schemaVersion", "recommendations"] });
});

it("rejects substituted postings, duplicate identities even with a distinct source host, and unconfirmed context", () => {
  for (const listings of [
    [{ ...input.listings[0], url: input.listings[1].url }],
    [{ ...input.listings[1], url: input.listings[1].url.replace("getmidas", "commencis") }],
    [input.listings[0], { ...input.listings[0], url: input.listings[0].url.replace("job-boards.", "boards.") }],
    Array(jobRankingLimits.candidates + 1).fill(input.listings[0]),
  ]) expect(prepareJobRankingSnapshot({ ...input, listings })).toBeNull();
  expect(prepareJobRankingSnapshot({ ...input, approvedMemoryRevision: null })).toBeNull();
  expect(prepareJobRankingSnapshot({ ...input, confirmedPreferencesVersion: null })).toBeNull();
  expect(prepareJobRankingSnapshot({ ...input, context: [input.context[0], input.context[0]] })).toBeNull();
});

it("rejects unknown/bogus model refs, duplicate recommendations, or invented text and URLs", () => {
  const row = output.recommendations[0];
  for (const recommendations of [
    [{ ...row, jobRef: "j9" }], [row, row], [{ ...row, url: "https://example.invalid" }],
    [{ ...row, reasons: [{ ...row.reasons[0], candidateRef: "c9" }] }],
    [{ ...row, reasons: [{ ...row.reasons[0], quote: "We use Postgres" }] }],
    [{ ...row, reasons: [{ ...row.reasons[0], quote: "İstanbul" }] }],
    [{ ...row, reasons: [...row.reasons, ...row.reasons] }],
    [{ ...row, reasons: [{ ...row.reasons[0], candidateRef: "c2" }] }],
  ]) expect(verifyJobRankingResult(snapshot(), input, { schemaVersion: 1, recommendations })).toEqual({ status: "invalid_output" });
});

it("keeps title/location-only matches honest and abstention distinct from no jobs", () => {
  const noDescription = { ...input, listings: input.listings.map(row => ({ ...row, description: null })) };
  expect(verifyJobRankingResult(snapshot(noDescription), noDescription, output)).toEqual({ status: "invalid_output" });
  expect(verifyJobRankingResult(snapshot(), input, { schemaVersion: 1, recommendations: [] })).toEqual({
    status: "abstained", partial: true, considered: 2,
  });
});

it("detects revocation/preference/posting changes and accepts merely refreshed identical content", () => {
  const compiled = snapshot();
  for (const changed of [
    { ...input, approvedMemoryRevision: replacement }, { ...input, confirmedPreferencesVersion: "e".repeat(64) },
    { ...input, listings: input.listings.map(row => ({ ...row, title: "Different role" })) },
    { ...input, listings: input.listings.map(row => ({ ...row, sourceVersion: "e".repeat(64) })) },
  ]) expect(verifyJobRankingResult(compiled, changed, output)).toEqual({ status: "stale_context" });
  const refreshed = { ...input, listings: input.listings.map(row => ({ ...row, observedAt: "2026-12-17T01:01:00.000Z" })) };
  expect(verifyJobRankingResult(compiled, refreshed, output)).toMatchObject({
    status: "ranked", recommendations: [
      { observedAt: "2026-12-17T01:01:00.000Z" }, { observedAt: "2026-12-17T01:01:00.000Z" },
    ],
  });
});
