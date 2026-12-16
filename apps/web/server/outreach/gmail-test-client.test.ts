import { describe, expect, it, vi } from "vitest";

import {
  createGmailTestClient,
  GMAIL_SEND_ONLY_SCOPE,
  GMAIL_TEST_SEND_ENDPOINT,
  gmailTestPayloadHash,
  type GmailTestTransport,
} from "./gmail-test-client";

const now = new Date("2026-12-06T12:00:00Z");
const policy = {
  mode: "controlled-test", senderMailbox: "synthetic-sender@example.test",
  allowedRecipient: "synthetic-recipient@example.test", grantedScopes: [GMAIL_SEND_ONLY_SCOPE],
} as const;
const payload = {
  from: policy.senderMailbox,
  to: policy.allowedRecipient,
  subject: "Kariyer denemesi " + "Çığ ve ölçüm 🧪 ".repeat(9),
  text: "Merhaba,\nYalnızca yerel test. İki satır.\r\n" + "é".repeat(120),
};
const approval = {
  purpose: "gmail-controlled-test/v1", approvalId: "0b7dc7ce-7d2c-4768-80cc-81339de95f3a",
  ownerId: "test-owner", approvedAt: "2026-12-06T11:59:00Z", expiresAt: "2026-12-06T18:00:00Z",
  payloadHash: gmailTestPayloadHash(payload),
};
const input = { approval, payload };
const fake = (status = 200, body: unknown = { id: "fff000", threadId: "discard-this" }) =>
  vi.fn<GmailTestTransport>().mockResolvedValue({ status, body });
const client = (transport: GmailTestTransport, options = {}) => createGmailTestClient(
  { ...policy, grantedScopes: [...policy.grantedScopes], ...options }, transport, () => now,
);

describe("unwired controlled-test Gmail client", () => {
  it("passes only the fixed single-message endpoint and encodes the exact approved fixture", async () => {
    const transport = fake();
    const service = client(transport);
    await expect(service.dispatchOnce(input)).resolves.toEqual({
      outcome: "accepted", providerMessageId: "fff000",
    });
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    expect(transport).toHaveBeenCalledTimes(1);
    const [req] = transport.mock.calls[0];
    expect(req).toMatchObject({
      url: GMAIL_TEST_SEND_ENDPOINT, method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json" },
    });
    expect(req.url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const json = JSON.parse(req.body) as { raw: string };
    expect(Object.keys(json)).toEqual(["raw"]);
    expect(json.raw).toMatch(/^[A-Za-z0-9_-]+$/);
    const [header, message] = Buffer.from(json.raw, "base64url").toString("utf8").split("\r\n\r\n", 2);
    expect(header).toContain(`From: ${payload.from}\r\nTo: ${payload.to}\r\n`);
    expect(header).not.toMatch(/^(Cc|Bcc|Reply-To|Sender):/im);
    expect(header).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(header).toContain(`Message-ID: <karera-${approval.approvalId}@example.test>`);
    const subject = /Subject: ([^\r\n]+(?:\r\n [^\r\n]+)*)/.exec(header)?.[1] ?? "";
    const words = subject.split("\r\n ");
    expect(words.length).toBeGreaterThan(1);
    expect(words.every((word) => word.length <= 75)).toBe(true);
    expect(words.map((word) => Buffer.from(word.match(/^=\?UTF-8\?B\?(.+)\?=$/)?.[1] ?? "", "base64").toString("utf8")).join(""))
      .toBe(payload.subject);
    expect(message.split("\r\n").every((line) => line.length <= 76)).toBe(true);
    expect(Buffer.from(message, "base64").toString("utf8")).toBe(payload.text.replace(/\r\n?|\n/g, "\r\n"));
  });

  it.each([
    { ...input, payload: { ...payload, to: "other@example.test" } },
    { ...input, payload: { ...payload, to: "SYNTHETIC-RECIPIENT@example.test" } },
    { ...input, payload: { ...payload, from: "wrong-sender@example.test" } },
  ])("requires exact server mailboxes", async (value) => {
    const transport = fake();
    await expect(client(transport).dispatchOnce(value)).resolves.toEqual({ outcome: "blocked", reason: "mailbox" });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    { ...input, payload: { ...payload, subject: "Hello\r\nBcc: not-approved@example.test" } },
    { ...input, payload: { ...payload, to: `${policy.allowedRecipient}, two@example.test` } },
    { ...input, payload: { ...payload, cc: "second@example.test" } },
    { ...input, payload: { ...payload, attachments: [] } },
    { ...input, approval: { ...approval, purpose: "campaign-dry-run/v1" } },
    { ...input, approval: { ...approval, approvalId: "invalid-id" } },
    { ...input, endpoint: "https://different.example.test" },
  ])("rejects malformed or extra inputs before transport", async (value) => {
    const transport = fake();
    await expect(client(transport).dispatchOnce(value)).resolves.toEqual({ outcome: "blocked", reason: "invalid-input" });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    [],
    ["https://www.googleapis.com/auth/gmail.readonly"],
    [GMAIL_SEND_ONLY_SCOPE, "https://www.googleapis.com/auth/gmail.modify"],
  ])("blocks absent, mismatched or broader Gmail grants", async (...scopes) => {
    const transport = fake();
    await expect(client(transport, { grantedScopes: scopes }).dispatchOnce(input))
      .resolves.toEqual({ outcome: "blocked", reason: "scope" });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    { approvedAt: "2026-12-06T12:01:00Z" },
    { expiresAt: "2026-12-06T12:00:00Z" },
    { expiresAt: "2026-12-07T12:00:00Z" },
  ])("blocks expired, future or long-lived approvals", async (dates) => {
    const transport = fake();
    await expect(client(transport).dispatchOnce({ ...input, approval: { ...approval, ...dates } }))
      .resolves.toEqual({ outcome: "blocked", reason: "stale-approval" });
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects a payload whose canonical hash no longer matches the approved message", async () => {
    const transport = fake();
    await expect(client(transport).dispatchOnce({ ...input, payload: { ...payload, text: "Changed body" } }))
      .resolves.toEqual({ outcome: "blocked", reason: "payload-mismatch" });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    [400, { outcome: "rejected", reason: "invalid-message" }],
    [401, { outcome: "rejected", reason: "unauthorized" }],
    [403, { outcome: "unknown", reason: "unconfirmed-response" }],
    [302, { outcome: "unknown", reason: "unconfirmed-response" }],
    [429, { outcome: "unknown", reason: "unconfirmed-response" }],
    [500, { outcome: "unknown", reason: "unconfirmed-response" }],
    [200, { outcome: "unknown", reason: "unconfirmed-response" }],
  ] as const)("redacts provider details and never retries status %s", async (status, expected) => {
    const transport = fake(status, { error: "sensitive provider diagnostic", id: "\r\ninvalid" });
    const service = client(transport);
    await expect(service.dispatchOnce(input)).resolves.toEqual(expected);
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["insufficientPermissions", { outcome: "rejected", reason: "permission-denied" }],
    ["userRateLimitExceeded", { outcome: "unknown", reason: "unconfirmed-response" }],
  ] as const)("distinguishes Gmail 403 reason %s without exposing provider details", async (reason, expected) => {
    const transport = fake(403, { error: { errors: [{ reason, message: "do not expose" }] } });
    const service = client(transport);
    await expect(service.dispatchOnce(input)).resolves.toEqual(expected);
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("treats an ambiguous transport error as unknown and never calls transport twice", async () => {
    const transport = vi.fn<GmailTestTransport>().mockRejectedValue(new Error("fake sensitive provider detail"));
    const service = client(transport);
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "unknown", reason: "transport-failure" });
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([200, 401])("keeps timeout terminal when abort synchronously resolves a %s reply", async (status) => {
    const transport = vi.fn<GmailTestTransport>().mockImplementation(({ signal }) => new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve({ status, body: { id: "too-late" } }), { once: true });
    }));
    const service = client(transport, { timeoutMs: 5 });
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "unknown", reason: "timeout" });
    await expect(service.dispatchOnce(input)).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][0].signal.aborted).toBe(true);
  });

  it("times out and aborts a fake hung request while blocking concurrent and later attempts", async () => {
    const transport = vi.fn<GmailTestTransport>().mockImplementation(() => new Promise(() => {}));
    const service = client(transport, { timeoutMs: 5 });
    const first = service.dispatchOnce(input);
    const second = service.dispatchOnce(input);
    await expect(second).resolves.toEqual({ outcome: "blocked", reason: "already-attempted" });
    await expect(first).resolves.toEqual({ outcome: "unknown", reason: "timeout" });
    expect(transport.mock.calls[0][0].signal.aborted).toBe(true);
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
