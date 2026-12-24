import { describe, expect, it } from "vitest";

import { contactStatus, problemOf, removedReason } from "./wording";

describe("outreach wording", () => {
  it("explains each way a reading can end, never with the catch-all text", () => {
    const fallback = problemOf("a code nobody wrote text for");
    for (const code of ["blocked_by_site", "moved", "unreachable", "no_text", "stopped", "no_claims", "claims_limit", "claims_unavailable"]) {
      expect(problemOf(code), code).not.toEqual(fallback);
    }
    expect(problemOf(null)).toBeNull();
  });

  it("does not call an address confirmed when the check was not certain", () => {
    const of = (verification: "verified" | "risky" | "unverified", verifiedBy: string | null, blocked = false) => contactStatus({ verification, verifiedBy, blocked });
    expect(of("verified", "company_official").label).toBe("On the company's site");
    expect(of("verified", "hunter").label).toBe("Address confirmed");
    expect(of("risky", "hunter").note).toContain("cannot be used in a campaign");
    expect(of("verified", "hunter", true).label).toBe("Do not contact");
  });

  it("does not say a removed link was an unsupported claim", () => {
    expect(removedReason([{ reason: "no_evidence" }])).toBe("Nothing on this page or in your facts supports it.");
    expect(removedReason([{ reason: "link" }])).not.toContain("supports");
    expect(removedReason([{ reason: "link" }, { reason: "no_evidence" }])).toMatch(/^Links.*supports the rest\.$/);
    expect(removedReason([{ reason: "placeholder" }])).toMatch(/blank/);
    expect(removedReason([{ reason: "no_evidence" }, { reason: "unclear" }])).toMatch(/points back.*supports the rest\.$/);
  });
});
