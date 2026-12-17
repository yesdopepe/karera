import { describe, expect, it, vi } from "vitest";

import { gmailControlledPurpose } from "./approval-purpose";
import { createGmailDeliveryClient } from "./gmail-delivery";
import { GMAIL_SEND_ONLY_SCOPE, GMAIL_TEST_SEND_ENDPOINT, gmailTestPayloadHash } from "./gmail-test-client";

const policy = {
  mode: "controlled-test",
  senderMailbox: "sender@example.invalid",
  allowedRecipient: "recipient@example.invalid",
} as const;
const grant = {
  ownerId: "synthetic-owner",
  senderMailbox: policy.senderMailbox,
  grantedScopes: [GMAIL_SEND_ONLY_SCOPE],
  accessToken: "synthetic-only",
};
const payload = {
  from: policy.senderMailbox, to: policy.allowedRecipient, subject: "Synthetic", text: "Hello",
};
const approval = {
  purpose: gmailControlledPurpose,
  ownerId: grant.ownerId,
  approvalId: "eeaa9940-f4e9-4a71-8601-63bfea2c8f59",
  approvedAt: "2026-01-01T00:00:00Z",
  expiresAt: "2026-01-01T01:00:00Z",
  payloadHash: gmailTestPayloadHash(payload),
};
const attempt = { approval, payload };
const clock = () => new Date("2026-01-01T00:30:00Z");
const fakePost = () => vi.fn<Parameters<typeof createGmailDeliveryClient>[2]>();

describe("controlled Gmail HTTP delivery", () => {
  it("authenticates one approved POST and consumes concurrent attempts", async () => {
    const post = fakePost().mockResolvedValue(Response.json({ id: "msg_1", extra: "private" }));
    const client = createGmailDeliveryClient(policy, grant, post, clock);
    const first = client.dispatchOnce(attempt);
    await expect(client.dispatchOnce(attempt)).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    await expect(first).resolves.toEqual({ outcome: "accepted", providerMessageId: "msg_1" });
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0]!;
    expect(url).toBe(GMAIL_TEST_SEND_ENDPOINT);
    expect(init).toEqual({
      method: "POST", redirect: "error", credentials: "omit", signal: expect.any(AbortSignal),
      headers: { Authorization: "Bearer synthetic-only", "Content-Type": "application/json" },
      body: expect.any(String),
    });
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ raw: expect.any(String) });
    const mime = Buffer.from(body.raw, "base64url").toString();
    expect(mime).toContain(`From: ${payload.from}\r\nTo: ${payload.to}\r\n`);
    expect(mime).not.toContain(grant.accessToken);
  });

  it("fails closed before HTTP for invalid grants or unapproved content", async () => {
    const post = fakePost();
    for (const change of [{ accessToken: "" }, { accessToken: "bad\r\nheader" },
      { senderMailbox: payload.to }, { ownerId: "" }]) {
      expect(() => createGmailDeliveryClient(policy, { ...grant, ...change }, post, clock))
        .toThrow("Invalid controlled-test Gmail grant.");
    }
    const broad = { ...grant, grantedScopes: [GMAIL_SEND_ONLY_SCOPE, "extra"] };
    await expect(createGmailDeliveryClient(policy, broad, post, clock).dispatchOnce(attempt))
      .resolves.toEqual({ outcome: "blocked", reason: "scope" });
    const client = createGmailDeliveryClient(policy, grant, post, clock);
    for (const input of [
      { approval: { ...approval, ownerId: "other" }, payload },
      { approval, payload: { ...payload, text: "changed" } },
      { approval, payload: { ...payload, to: "other@example.invalid" } },
    ]) {
      await expect(client.dispatchOnce(input)).resolves.toMatchObject({ outcome: "blocked" });
    }
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    [401, "", "rejected", "unauthorized"],
    [403, '{"error":{"errors":[{"reason":"forbidden"}]}}', "rejected", "permission-denied"],
    [403, '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}', "unknown", "unconfirmed-response"],
    [200, "private malformed reply", "unknown", "unconfirmed-response"],
    [503, "private", "unknown", "unconfirmed-response"],
  ] as const)("classifies HTTP %i without retry or diagnostics", async (status, body, outcome, reason) => {
    const post = fakePost().mockResolvedValue(new Response(body, { status }));
    const client = createGmailDeliveryClient(policy, grant, post, clock);
    await expect(client.dispatchOnce(attempt)).resolves.toEqual({ outcome, reason });
    await expect(client.dispatchOnce(attempt)).resolves.toMatchObject({ reason: "already-attempted" });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("discards thrown diagnostics and propagates timeout cancellation", async () => {
    const post = fakePost().mockRejectedValueOnce(new Error(grant.accessToken))
      .mockImplementationOnce(() => new Promise<never>(() => {}));
    await expect(createGmailDeliveryClient(policy, grant, post, clock).dispatchOnce(attempt))
      .resolves.toEqual({ outcome: "unknown", reason: "transport-failure" });
    const slow = createGmailDeliveryClient({ ...policy, timeoutMs: 5 }, grant, post, clock);
    await expect(slow.dispatchOnce(attempt)).resolves.toEqual({ outcome: "unknown", reason: "timeout" });
    expect(post.mock.calls[1]![1].signal?.aborted).toBe(true);
    expect(post).toHaveBeenCalledTimes(2);
  });
});
