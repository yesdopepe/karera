import { randomUUID } from "node:crypto";
import { z } from "zod";

import { gmailControlledPurpose } from "../approval-purpose";
import { fixtureRecipient, fixtureSender } from "../gmail-dispatch-claim";
import { gmailTestPayloadHash } from "../gmail-test-client";

const reviewLifetimeMs = 15 * 60_000;
const contentSchema = z.object({ subject: z.string(), text: z.string() }).strict();
const commandSchema = z.object({
  approvalId: z.uuid(),
  expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/),
  decision: z.enum(["approve", "reject"]),
}).strict();

type Message = Readonly<{ from: typeof fixtureSender; to: typeof fixtureRecipient; subject: string; text: string }>;
type Request = Readonly<{
  purpose: typeof gmailControlledPurpose;
  approvalId: string;
  ownerId: string;
  payload: Message;
  payloadHash: string;
  createdAt: string;
  expiresAt: string;
}>;
export type SyntheticReview = Request & (
  { readonly status: "pending" } |
  { readonly status: "approved" | "rejected"; readonly decidedAt: string }
);

// Test-fixture only. Never import into application code. No store, route,
// transport or live authority. A regular dry-run receipt is not a review.
export function prepareSyntheticReview(ownerId: string, content: unknown, now: Date): SyntheticReview {
  const { subject, text } = contentSchema.parse(content);
  const payload = Object.freeze({ from: fixtureSender, to: fixtureRecipient, subject, text });
  return Object.freeze({
    purpose: gmailControlledPurpose, approvalId: randomUUID(), ownerId: z.uuid().parse(ownerId),
    payload, payloadHash: gmailTestPayloadHash(payload), status: "pending",
    createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + reviewLifetimeMs).toISOString(),
  });
}

/** Pure transition; the fixture owner must supply the current review snapshot. */
export function decideSyntheticReview(
  current: SyntheticReview, ownerId: string, input: unknown, now: Date,
): SyntheticReview | null {
  const command = commandSchema.safeParse(input);
  const time = now.getTime();
  const createdAt = Date.parse(current.createdAt);
  const expiresAt = Date.parse(current.expiresAt);
  if (!command.success || current.purpose !== gmailControlledPurpose || current.status !== "pending" ||
      current.ownerId !== ownerId || command.data.approvalId !== current.approvalId ||
      command.data.expectedPayloadHash !== current.payloadHash || !Number.isFinite(time) ||
      expiresAt - createdAt !== reviewLifetimeMs || !(time >= createdAt && time < expiresAt) ||
      current.payload.from !== fixtureSender || current.payload.to !== fixtureRecipient) return null;
  try {
    if (gmailTestPayloadHash(current.payload) !== current.payloadHash) return null;
  } catch {
    return null;
  }
  return Object.freeze({
    ...current,
    payload: Object.freeze({ ...current.payload }),
    status: command.data.decision === "approve" ? "approved" : "rejected",
    decidedAt: now.toISOString(),
  });
}
