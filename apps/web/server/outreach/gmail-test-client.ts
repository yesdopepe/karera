import { z } from "zod";

import { hashPayload } from "../security/payload-hash";
import { gmailControlledPurpose } from "./approval-purpose";

export const GMAIL_TEST_SEND_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
export const GMAIL_SEND_ONLY_SCOPE = "https://www.googleapis.com/auth/gmail.send";

const MAX_APPROVAL_LIFETIME_MS = 24 * 60 * 60 * 1000;
const mailbox = z.string().max(254).email().refine(
  (value) => /^[a-zA-Z0-9_+%-]+(?:\.[a-zA-Z0-9_+%-]+)*@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(value),
  "Use one plain mailbox address.",
);
const payloadSchema = z.object({
  from: mailbox,
  to: mailbox,
  subject: z.string().max(200).refine(
    (value) => value.trim().length > 0 && !/[\u0000-\u001f\u007f-\u009f]/u.test(value),
    "Use one nonempty subject without control characters.",
  ),
  text: z.string().max(12_000).refine(
    (value) => value.trim().length > 0 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value),
    "Use nonempty plain text.",
  ),
}).strict();
const approvalSchema = z.object({
  purpose: z.literal(gmailControlledPurpose),
  approvalId: z.uuid(),
  ownerId: z.string().min(1).max(128),
  approvedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const attemptSchema = z.object({ approval: approvalSchema, payload: payloadSchema }).strict();

const policySchema = z.object({
  mode: z.literal("controlled-test"),
  ownerId: approvalSchema.shape.ownerId.optional(),
  senderMailbox: mailbox,
  allowedRecipient: mailbox,
  // Verified grant metadata from a trusted credential adapter, never
  // browser input. Wider grants are not accepted by this isolated client.
  grantedScopes: z.array(z.string()).max(20),
  timeoutMs: z.number().int().min(1).max(30_000).default(8_000),
}).strict().refine((value) => value.senderMailbox !== value.allowedRecipient);

type Payload = z.infer<typeof payloadSchema>;
type Approval = z.infer<typeof approvalSchema>;
type Policy = z.input<typeof policySchema>;

export type GmailTestTransport = (request: {
  url: typeof GMAIL_TEST_SEND_ENDPOINT;
  method: "POST";
  redirect: "error";
  headers: { "Content-Type": "application/json" };
  body: string;
  signal: AbortSignal;
}) => Promise<{ status: number; body: unknown }>;

export type GmailTestOutcome =
  | { outcome: "accepted"; providerMessageId: string }
  | { outcome: "unknown"; reason: "timeout" | "transport-failure" | "unconfirmed-response" }
  | { outcome: "blocked"; reason: "invalid-input" | "scope" | "mailbox" | "stale-approval" | "payload-mismatch" | "already-attempted" }
  | { outcome: "rejected"; reason: "unauthorized" | "permission-denied" | "invalid-message" };

export function gmailTestPayloadHash(input: unknown): string {
  const payload = payloadSchema.parse(input);
  return hashPayload({ purpose: gmailControlledPurpose, payload });
}

function encodeSubject(text: string) {
  // RFC 2047 words stay below 75 characters and never split a UTF-8 code point.
  const chunks: string[] = [];
  let chunk = "";
  for (const point of text) {
    if (Buffer.byteLength(chunk + point, "utf8") > 42) {
      chunks.push(chunk);
      chunk = "";
    }
    chunk += point;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((word) => "=?UTF-8?B?" + Buffer.from(word, "utf8").toString("base64") + "?=").join("\r\n ");
}

function encodeMessage(payload: Payload, approval: Approval) {
  const content = payload.text.replace(/\r\n?|\n/g, "\r\n");
  const words = Buffer.from(content, "utf8").toString("base64").match(/.{1,76}/g) ?? [];
  return Buffer.from([
    `From: ${payload.from}`,
    `To: ${payload.to}`,
    "Subject: " + encodeSubject(payload.subject),
    "Date: " + new Date(approval.approvedAt).toUTCString(),
    // Local correlation metadata only, not a Gmail idempotency mechanism.
    `Message-ID: <karera-${approval.approvalId}@${payload.from.split("@")[1]}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...words,
    "",
  ].join("\r\n"), "utf8").toString("base64url");
}

const providerId = z.string().min(1).max(512).regex(/^[a-zA-Z0-9_-]+$/);
const providerReasons = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })).min(1).max(10) }),
});
const deniedReasons = new Set(["insufficientPermissions", "forbidden", "domainPolicy"]);

function classify(status: number, body: unknown): GmailTestOutcome {
  if (status === 200) {
    const response = z.object({ id: providerId }).safeParse(body);
    if (response.success) return { outcome: "accepted", providerMessageId: response.data.id };
    return { outcome: "unknown", reason: "unconfirmed-response" };
  }
  if (status === 400) return { outcome: "rejected", reason: "invalid-message" };
  if (status === 401) return { outcome: "rejected", reason: "unauthorized" };
  if (status === 403) {
    // Gmail also uses 403 for rate-limit reasons. Classify only explicitly
    // known denials, and discard all diagnostic payload fields.
    const reasons = providerReasons.safeParse(body);
    if (reasons.success && reasons.data.error.errors.every(({ reason }) => deniedReasons.has(reason))) {
      return { outcome: "rejected", reason: "permission-denied" };
    }
  }
  return { outcome: "unknown", reason: "unconfirmed-response" };
}

/**
 * Unwired, one-use adapter. Instantiate only after a durable, atomic dispatch
 * claim. API callers must obtain the approval record and payload from trusted
 * storage. The injected transport must attach only that sender's credential
 * and must not redirect, refresh and resend, or retry.
 */
export function createGmailTestClient(config: Policy, transport: GmailTestTransport, clock = () => new Date()) {
  const policy = policySchema.safeParse(config);
  if (!policy.success) throw new Error("Invalid controlled-test Gmail configuration.");
  const { senderMailbox, allowedRecipient, grantedScopes, timeoutMs } = policy.data;
  const sendOnly = grantedScopes.length === 1 && grantedScopes[0] === GMAIL_SEND_ONLY_SCOPE;
  let attempted = false;

  return {
    async dispatchOnce(input: unknown): Promise<GmailTestOutcome> {
      if (attempted) return { outcome: "blocked", reason: "already-attempted" };
      if (!sendOnly) return { outcome: "blocked", reason: "scope" };
      const attempt = attemptSchema.safeParse(input);
      if (!attempt.success) return { outcome: "blocked", reason: "invalid-input" };
      const { approval, payload } = attempt.data;
      if (policy.data.ownerId !== undefined && approval.ownerId !== policy.data.ownerId) {
        return { outcome: "blocked", reason: "invalid-input" };
      }
      if (payload.from !== senderMailbox || payload.to !== allowedRecipient) {
        return { outcome: "blocked", reason: "mailbox" };
      }
      const now = clock().getTime();
      const approvedAt = Date.parse(approval.approvedAt);
      const expiresAt = Date.parse(approval.expiresAt);
      if (!Number.isFinite(now) || approvedAt > now || expiresAt <= now ||
          expiresAt - approvedAt > MAX_APPROVAL_LIFETIME_MS) {
        return { outcome: "blocked", reason: "stale-approval" };
      }
      if (gmailTestPayloadHash(payload) !== approval.payloadHash) {
        return { outcome: "blocked", reason: "payload-mismatch" };
      }

      // Consume the in-process attempt before invoking any transport. The future
      // persistent dispatch claim is still required across processes and restarts.
      attempted = true;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const body = JSON.stringify({ raw: encodeMessage(payload, approval) });
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            // Settle the deadline first: abort listeners can synchronously
            // resolve the transport and otherwise win the race with a late reply.
            reject(new Error("Controlled-test request timed out."));
            controller.abort();
          }, timeoutMs);
        });
        const response = await Promise.race([transport({
          url: GMAIL_TEST_SEND_ENDPOINT,
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        }), deadline]);
        return classify(response.status, response.body);
      } catch {
        // A failed call may have been accepted by the provider. Never retry
        // or include the exception/response body in an outward result.
        return { outcome: "unknown", reason: controller.signal.aborted ? "timeout" : "transport-failure" };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
  };
}
