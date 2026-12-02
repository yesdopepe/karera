import {
  createApprovalRequest,
  createEvidence,
  decideApproval,
  parseAllowedRecipients,
  sendApprovedDraft
} from "../packages/outreach-core/src/index.js";

const recipient = process.argv[2] ?? "test@example.com";
const evidence = createEvidence({
  url: "https://example.com/careers",
  title: "Example careers",
  excerpt: "Example is hiring engineers to build developer tools."
});
const draft = {
  recipient,
  subject: "Developer tools at Example",
  body: "I saw that Example is hiring engineers to build developer tools. I would love to learn more about the team.",
  evidence: [evidence],
  claims: [{ text: "Example is hiring engineers to build developer tools.", kind: "company", evidenceHashes: [evidence.contentHash] }]
};

const pending = createApprovalRequest(draft);
console.log("Approval required before send:", JSON.stringify(pending, null, 2));

if (process.env.DEMO_APPROVE !== "yes") {
  console.log("Dry-run stopped before approval. Re-run with DEMO_APPROVE=yes to exercise the approved send path.");
  process.exit(0);
}

const approved = decideApproval(pending, "approve");
const allowedRecipients = parseAllowedRecipients(process.env.DEMO_ALLOWED_RECIPIENTS ?? "test@example.com");
const result = await sendApprovedDraft({ approval: approved, allowedRecipients, dryRun: true });
console.log("Approved dry-run result:", result);
