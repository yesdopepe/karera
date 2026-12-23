import { describe, expect, it, vi } from "vitest";
import { readRankingApproval, readRankingResult } from "./chat-ranking-contract";

const first = {
  posting: { provider: "Greenhouse", board: "gitlab", postingId: "1234567" },
  title: "Data engineer",
  company: "GitLab",
  location: null,
  sourceUrl: "https://job-boards.greenhouse.io/gitlab/jobs/1234567",
  reviewHref: "/account/application-preview/greenhouse/1234567",
  reasons: [{ relationship: "related_experience", listingQuote: "Build reporting pipelines." }],
  unknowns: ["requirements"],
};
const second = {
  ...first, posting: { provider: "Lever", board: "getmidas", postingId: "12345678-1234-1234-1234-123456789abc" },
  title: "Software engineer", company: "Midas",
  sourceUrl: "https://jobs.lever.co/getmidas/12345678-1234-1234-1234-123456789abc",
  reviewHref: "/account/application-preview/lever/getmidas/12345678-1234-1234-1234-123456789abc",
};
const result = (...recommendations: unknown[]) =>
  ({ status: "ranked", recommendations, considered: recommendations.length + 1, partial: true, unranked: 1 });

describe("chat ranking response boundary", () => {
  it("only uses a nonexpired opaque approval", () => {
    const options = { status: "context-approved", approvalCapability: "opaque", expiresAt: new Date(Date.now() + 60_000).toISOString() };
    expect(readRankingApproval(options)).toBe("opaque");
    expect(readRankingApproval({ ...options, expiresAt: new Date(0).toISOString() })).toBeNull();
    expect(readRankingApproval({ ...options, approvalCapability: { value: "opaque" } })).toBeNull();
  });

  it("requires a fresh ranking approval exactly at expiry, without discarding the public review route", () => {
    const expiresAt = new Date("2026-12-18T18:00:00.000Z");
    const approval = { status: "context-approved", approvalCapability: "fictional_approval", expiresAt: expiresAt.toISOString() };
    vi.useFakeTimers();
    try {
      vi.setSystemTime(expiresAt.getTime() - 1);
      expect(readRankingApproval(approval)).toBe("fictional_approval");
      vi.setSystemTime(expiresAt);
      expect(readRankingApproval(approval)).toBeNull();
      expect(readRankingApproval({ ...approval, expiresAt: "unknown" })).toBeNull();
      expect(readRankingResult({ status: "approval-invalid", partial: false })).toMatchObject({
        status: "approval-invalid",
        message: "This CV review expired or changed. Check the excerpt again before ranking.",
      });
      const publicOnly = readRankingResult(result(first));
      expect(publicOnly).toMatchObject({ status: "ranked", jobs: [
        { reviewHref: "/account/applications?url=https%3A%2F%2Fjob-boards.greenhouse.io%2Fgitlab%2Fjobs%2F1234567" },
      ] });
      if (publicOnly.status === "ranked") expect(publicOnly.jobs[0].applicationEvidence).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("derives the exact in-chat posting routes and reports uncertainty", () => {
    const actual = readRankingResult(result(first, second));
    expect(actual).toMatchObject({ status: "ranked", considered: 3, unranked: 1, partial: true, jobs: [
      { reviewHref: "/account/applications?url=https%3A%2F%2Fjob-boards.greenhouse.io%2Fgitlab%2Fjobs%2F1234567", unknowns: ["Other requirements not verified", "Eligibility not determined"] },
      { reviewHref: "/account/applications?url=https%3A%2F%2Fjobs.lever.co%2Fgetmidas%2F12345678-1234-1234-1234-123456789abc" },
    ] });
  });

  it("keeps optional opaque application evidence separate from exact review URL", () => {
    const sample = "fixture_" + "x".repeat(52);
    const actual = readRankingResult(result({ ...first, applicationEvidence: sample }, { ...second, applicationEvidence: sample }));
    expect(actual).toMatchObject({ status: "ranked", jobs: [
      { applicationEvidence: { scope: "greenhouse/1234567", capability: sample } },
      { applicationEvidence: { scope: "lever/getmidas/12345678-1234-1234-1234-123456789abc", capability: sample } },
    ] });
    if (actual.status === "ranked") expect(actual.jobs.every(job => !job.reviewHref.includes(sample))).toBe(true);
    for (const applicationEvidence of ["https://example.invalid?proof=" + sample, "abc", "x".repeat(65_537), {}]) {
      const malformed = readRankingResult(result({ ...first, applicationEvidence }));
      expect(malformed.status).toBe("ranked");
      if (malformed.status === "ranked") expect(malformed.jobs[0].applicationEvidence).toBeUndefined();
    }
  });

  it("refuses contradictory ids, foreign links and unsolicited routes", () => {
    for (const invalid of [
      { ...first, sourceUrl: "https://not-a-job-board.invalid/gitlab/jobs/1234567" },
      { ...first, sourceUrl: "https://job-boards.greenhouse.io/gitlab/jobs/42" },
      { ...first, sourceUrl: first.sourceUrl + "?q=unknown" },
      { ...first, reviewHref: "/account/assistant?review=campaign" },
      { ...second, posting: { ...second.posting, board: "unknown" } },
    ]) expect(readRankingResult(result(invalid)).status).toBe("unavailable");
  });

  it("refuses duplicate rows and malformed reasons", () => {
    expect(readRankingResult(result(first, first)).status).toBe("unavailable");
    expect(readRankingResult(result({ ...first, reasons: [] })).status).toBe("unavailable");
    expect(readRankingResult(result({ ...first, reasons: [{ relationship: "unreviewed-note", listingQuote: "My email" }] })).status).toBe("unavailable");
  });

  it("does not collapse no matches, partial evidence and provider error", () => {
    expect(readRankingResult({ status: "abstained", partial: false, considered: 3 })).toEqual({ status: "abstained", partial: false, considered: 3 });
    expect(readRankingResult({ status: "no-matches", partial: true })).toMatchObject({ status: "no-matches", partial: true });
    expect(readRankingResult({ status: "provider-unavailable" })).toMatchObject({ status: "provider-unavailable", partial: false });
    expect(readRankingResult({ status: "ranked", partial: true, considered: 0, unranked: 0, recommendations: [] }).status).toBe("unavailable");
  });
});
