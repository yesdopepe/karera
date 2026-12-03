import crypto from "node:crypto";

export function parseAllowedRecipients(value = "") {
  return new Set(value.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean));
}

export function assertAllowedRecipient(recipient, allowedRecipients) {
  if (!allowedRecipients.has(recipient.trim().toLowerCase())) {
    throw new Error(`Recipient ${recipient} is not in DEMO_ALLOWED_RECIPIENTS`);
  }
}

export function createEvidence({ url, title, excerpt, fetchedAt = new Date().toISOString() }) {
  if (!/^https:\/\//i.test(url)) throw new Error("Evidence URL must use HTTPS");
  const contentHash = crypto.createHash("sha256").update(`${url}\n${excerpt}`).digest("hex");
  return { url, title, excerpt, fetchedAt, contentHash };
}

export function validateDraftClaims(draft) {
  const evidenceIds = new Set(draft.evidence.map((item) => item.contentHash));
  const unsupported = draft.claims.filter((claim) =>
    claim.kind === "company" && !claim.evidenceHashes.some((hash) => evidenceIds.has(hash))
  );
  return { ok: unsupported.length === 0, unsupported };
}

export function createApprovalRequest(draft) {
  const validation = validateDraftClaims(draft);
  if (!validation.ok) {
    throw new Error(`Draft has ${validation.unsupported.length} unsupported company claim(s)`);
  }
  return {
    id: crypto.randomUUID(),
    status: "pending",
    createdAt: new Date().toISOString(),
    draft
  };
}

export function decideApproval(request, decision, editedDraft = null) {
  if (request.status !== "pending") throw new Error("Approval request is already decided");
  if (!new Set(["approve", "edit", "reject"]).has(decision)) throw new Error("Invalid approval decision");
  if (decision === "edit") {
    if (!editedDraft) throw new Error("Edited draft is required");
    const validation = validateDraftClaims(editedDraft);
    if (!validation.ok) throw new Error("Edited draft contains unsupported company claims");
    // The caller replaces the previous review request with this new pending one.
    return { ...createApprovalRequest(editedDraft), supersedesApprovalId: request.id };
  }
  return { ...request, status: decision === "reject" ? "rejected" : "approved", decidedAt: new Date().toISOString() };
}

function encodeBase64Url(input) {
  return Buffer.from(input).toString("base64url");
}

export async function sendApprovedDraft({ approval, allowedRecipients, gmail, dryRun = true }) {
  if (approval.status !== "approved") throw new Error("Cannot send without explicit approval");
  assertAllowedRecipient(approval.draft.recipient, allowedRecipients);

  if (dryRun) {
    return { provider: "dry-run", messageId: `dry-${crypto.randomUUID()}`, recipient: approval.draft.recipient };
  }

  if (!gmail?.accessToken || !gmail?.sender) throw new Error("Gmail access token and sender are required");
  const raw = [
    `From: ${gmail.sender}`,
    `To: ${approval.draft.recipient}`,
    `Subject: ${approval.draft.subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    approval.draft.body
  ].join("\r\n");

  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${gmail.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: encodeBase64Url(raw) })
  });
  if (!response.ok) throw new Error(`Gmail send failed: ${response.status} ${await response.text()}`);
  const data = await response.json();
  return { provider: "gmail", messageId: data.id, recipient: approval.draft.recipient };
}
