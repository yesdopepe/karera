import test from "node:test";
import assert from "node:assert/strict";
import {
  assertAllowedRecipient,
  createApprovalRequest,
  createEvidence,
  decideApproval,
  parseAllowedRecipients,
  sendApprovedDraft,
  validateDraftClaims
} from "../src/index.js";

function validDraft() {
  const evidence = createEvidence({
    url: "https://example.com/careers",
    title: "Example Careers",
    excerpt: "We are hiring engineers to build developer tools.",
    fetchedAt: "2026-12-02T00:00:00.000Z"
  });
  return {
    recipient: "test@example.com",
    subject: "Developer tools at Example",
    body: "I saw that Example is hiring engineers to build developer tools.",
    evidence: [evidence],
    claims: [{ text: "Example is hiring engineers to build developer tools.", kind: "company", evidenceHashes: [evidence.contentHash] }]
  };
}

test("company claims require evidence", () => {
  const draft = validDraft();
  draft.claims[0].evidenceHashes = [];
  assert.equal(validateDraftClaims(draft).ok, false);
  assert.throws(() => createApprovalRequest(draft), /unsupported company claim/);
});

test("sending requires explicit approval", async () => {
  const pending = createApprovalRequest(validDraft());
  await assert.rejects(() => sendApprovedDraft({ approval: pending, allowedRecipients: parseAllowedRecipients("test@example.com") }), /explicit approval/);
});

test("demo recipient allowlist is enforced", () => {
  assert.throws(() => assertAllowedRecipient("outside@example.com", parseAllowedRecipients("test@example.com")), /not in DEMO_ALLOWED_RECIPIENTS/);
});

test("approved draft can dry-run safely", async () => {
  const approved = decideApproval(createApprovalRequest(validDraft()), "approve");
  const result = await sendApprovedDraft({ approval: approved, allowedRecipients: parseAllowedRecipients("test@example.com"), dryRun: true });
  assert.equal(result.provider, "dry-run");
  assert.equal(result.recipient, "test@example.com");
});
