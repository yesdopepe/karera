import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createGmailMailbox, retryAfterMs, type HttpFetch } from "./gmail";
import type { OutgoingMail } from "./provider";

const mail: OutgoingMail = {
  messageId: randomUUID(), from: { address: "sender@example.com" }, to: "deniz@example.com", subject: "Hello", text: "Hello", date: new Date("2026-12-24T09:00:00Z"),
};
const mailbox = (http: HttpFetch, sendTimeoutMs?: number) => createGmailMailbox({ address: "sender@example.com", accessToken: "synthetic", http, sendTimeoutMs });
const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => async () => new Response(JSON.stringify(body), { status, headers });
const reason = (value: string) => ({ error: { errors: [{ reason: value }] } });

describe("Gmail send result", () => {
  it.each([
    [200, { id: "m1", threadId: "t1" }, { outcome: "sent", providerMessageId: "m1", providerThreadId: "t1" }],
    [200, { ok: true }, { outcome: "unknown", reason: "unconfirmed_response" }],
    [202, { id: "m1", threadId: "t1" }, { outcome: "unknown", reason: "unconfirmed_response" }],
    [400, {}, { outcome: "rejected", reason: "invalid_message" }],
    [401, {}, { outcome: "reconnect", reason: "unauthorized" }],
    [403, reason("userRateLimitExceeded"), { outcome: "retry", reason: "rate_limited", retryAfterMs: undefined }],
    [403, reason("insufficientPermissions"), { outcome: "reconnect", reason: "permission" }],
    [403, reason("somethingNew"), { outcome: "unknown", reason: "unconfirmed_response" }],
    [429, {}, { outcome: "retry", reason: "rate_limited", retryAfterMs: undefined }],
    [500, {}, { outcome: "unknown", reason: "unconfirmed_response" }],
    [503, {}, { outcome: "unknown", reason: "unconfirmed_response" }],
  ])("reads %i %j", async (status, body, expected) => {
    expect(await mailbox(answer(status, body)).send(mail)).toEqual(expected);
  });

  it("posts once to Gmail's send address, with the token in the header and redirects refused", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    await mailbox(async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 503 }); }).send(mail);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(calls[0]?.init).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: "Bearer synthetic" } });
  });

  it("says not sent, not unknown, when the email could not even be written", async () => {
    let calls = 0;
    const http: HttpFetch = async () => { calls += 1; return new Response(); };
    expect(await mailbox(http).send({ ...mail, to: "deniz@example.com\r\nBcc: other@example.com" })).toEqual({ outcome: "rejected", reason: "invalid_message" });
    expect(calls).toBe(0);
  });

  it("calls a timeout unknown, because Google may have the email", async () => {
    const hang: HttpFetch = (_url, init) => new Promise((_resolve, reject) => { init.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error)); });
    expect(await mailbox(hang, 20).send(mail)).toEqual({ outcome: "unknown", reason: "timeout" });
  });

  it("retries only when the connection was never made", async () => {
    const failing = (code: string): HttpFetch => async () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) }); };
    expect(await mailbox(failing("ECONNREFUSED")).send(mail)).toEqual({ outcome: "retry", reason: "unreachable" });
    expect(await mailbox(failing("ECONNRESET")).send(mail)).toEqual({ outcome: "unknown", reason: "connection_lost" });
  });
});

describe("reading Gmail", () => {
  it.each([
    [401, {}, "token_rejected"], [403, reason("insufficientPermissions"), "reconnect"], [403, reason("rateLimitExceeded"), "temporary"], [500, {}, "temporary"],
  ])("turns %i %j into %s", async (status, body, expected) => {
    await expect(mailbox(answer(status, body)).readThread("t1")).rejects.toMatchObject({ reason: expected });
  });

  it("says when the history is gone instead of reporting no changes", async () => {
    expect(await mailbox(answer(404)).changesSince("10")).toBeNull();
  });

  it("continues from the last record it read when there is more than one run can take", async () => {
    let page = 0;
    const endless: HttpFetch = async () => {
      page += 1;
      return new Response(JSON.stringify({
        history: [{ id: String(100 + page), messagesAdded: [{ message: { id: "m" + page, threadId: "t" } }] }], nextPageToken: "next", historyId: "999",
      }));
    };
    const result = await mailbox(endless).changesSince("100");
    expect(result?.cursor).toBe("10" + page);
    expect(result?.changes).toHaveLength(page);
  });

  it("reads Retry-After as seconds or a date, with a sensible ceiling", () => {
    const wait = (value: string) => retryAfterMs({ headers: new Headers({ "retry-after": value }) }, Date.parse("2026-12-24T09:00:00Z"));
    expect(wait("120")).toBe(120_000);
    expect(wait("Thu, 24 Dec 2026 09:05:00 GMT")).toBe(300_000);
    expect(wait("999999")).toBe(86_400_000);
    expect(wait("soon")).toBeUndefined();
  });
});
