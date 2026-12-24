import { z } from "zod";

import { encodeMail, kareraIdHeader } from "./mime";
import { MailUnavailableError, type Mailbox, type MailChange, type MailHeaders, type SendOutcome } from "./provider";

const base = "https://gmail.googleapis.com/gmail/v1/users/me";
const sendTimeoutMs = 20_000;
const readTimeoutMs = 10_000;
const maxHistoryPages = 3;
const maxRetryAfterMs = 24 * 60 * 60 * 1000;

const providerId = z.string().min(1).max(512).regex(/^[a-zA-Z0-9_-]+$/);
const sentSchema = z.object({ id: providerId, threadId: providerId });
const errorSchema = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })).min(1).max(10) }),
});
const messageSchema = z.object({
  id: providerId, threadId: providerId, labelIds: z.array(z.string()).default([]), internalDate: z.string().regex(/^\d{1,16}$/).optional(),
  payload: z.object({ headers: z.array(z.object({ name: z.string(), value: z.string() })).default([]) }).default({ headers: [] }),
});
const threadSchema = z.object({ messages: z.array(messageSchema).default([]) });
const cursorSchema = z.string().regex(/^\d{1,32}$/);
const profileSchema = z.object({ emailAddress: z.email(), historyId: cursorSchema });
const historySchema = z.object({
  history: z.array(z.object({
    id: cursorSchema,
    messagesAdded: z.array(z.object({
      message: z.object({ id: providerId, threadId: providerId, labelIds: z.array(z.string()).default([]) }),
    })).default([]),
  })).default([]),
  nextPageToken: z.string().max(512).optional(),
  historyId: cursorSchema,
});

const rateReasons = new Set(["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "quotaExceeded"]);
const deniedReasons = new Set(["insufficientPermissions", "forbidden", "domainPolicy"]);
// The request never left this machine, so Google cannot have accepted it.
const neverConnected = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

function connectionCode(error: unknown, depth = 0): string | undefined {
  if (!(error instanceof Error) || depth > 3) return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") return code;
  if (error instanceof AggregateError) return connectionCode(error.errors[0], depth + 1);
  return connectionCode(error.cause, depth + 1);
}

export function retryAfterMs(response: Pick<Response, "headers">, now = Date.now()): number | undefined {
  const value = response.headers.get("retry-after");
  if (!value) return undefined;
  const wait = /^\d{1,6}$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(wait) && wait > 0 ? Math.min(wait, maxRetryAfterMs) : undefined;
}

async function readJson(response: Response): Promise<unknown> {
  try { return await response.json(); } catch { return undefined; }
}

async function errorReasons(response: Response) {
  const parsed = errorSchema.safeParse(await readJson(response));
  return parsed.success ? parsed.data.error.errors.map(({ reason }) => reason) : [];
}

/**
 * Decides whether Google accepted the email. Anything that is not an explicit
 * refusal stays unknown, including every 5xx: the message may have been queued
 * before the error was produced.
 */
async function classifySend(response: Response): Promise<SendOutcome> {
  if (response.status === 200) {
    const sent = sentSchema.safeParse(await readJson(response));
    return sent.success
      ? { outcome: "sent", providerMessageId: sent.data.id, providerThreadId: sent.data.threadId }
      : { outcome: "unknown", reason: "unconfirmed_response" };
  }
  if (response.status === 400) return { outcome: "rejected", reason: "invalid_message" };
  if (response.status === 401) return { outcome: "reconnect", reason: "unauthorized" };
  if (response.status === 429) return { outcome: "retry", reason: "rate_limited", retryAfterMs: retryAfterMs(response) };
  if (response.status === 403) {
    const reasons = await errorReasons(response);
    if (reasons.length && reasons.every((reason) => rateReasons.has(reason))) {
      return { outcome: "retry", reason: "rate_limited", retryAfterMs: retryAfterMs(response) };
    }
    if (reasons.length && reasons.every((reason) => deniedReasons.has(reason))) return { outcome: "reconnect", reason: "permission" };
  }
  return { outcome: "unknown", reason: "unconfirmed_response" };
}

function toHeaders(message: z.infer<typeof messageSchema>): MailHeaders {
  const read = (name: string) => message.payload.headers.find((header) => header.name.toLowerCase() === name)?.value ?? "";
  const ids = (value: string) => value.match(/<[^<>\s]{1,898}>/g) ?? [];
  return {
    id: message.id, threadId: message.threadId, labels: message.labelIds,
    receivedAt: message.internalDate ? new Date(Number(message.internalDate)) : null,
    from: read("from"), subject: read("subject"),
    messageIdHeader: ids(read("message-id"))[0] ?? null,
    references: ids(read("references")),
    failedRecipients: read("x-failed-recipients").toLowerCase().split(",").map((value) => value.trim()).filter(Boolean),
    kareraId: z.uuid().safeParse(read(kareraIdHeader.toLowerCase())).data ?? null,
  };
}

const headerQuery = ["From", "Subject", "Message-ID", "References", "X-Failed-Recipients", kareraIdHeader]
  .map((name) => "metadataHeaders=" + encodeURIComponent(name)).join("&");

export type HttpFetch = (url: string, init: RequestInit) => Promise<Response>;

type Options = { address: string; accessToken: string; http?: HttpFetch; sendTimeoutMs?: number };

function gmailHttp(accessToken: string, http: HttpFetch) {
  const authorization = { Authorization: "Bearer " + accessToken };

  /** Reads change nothing at Google, so any failure is simply "try again later". */
  async function read<T>(path: string, schema: z.ZodType<T>): Promise<T | null> {
    let response: Response;
    try {
      response = await http(base + path, { headers: authorization, redirect: "error", signal: AbortSignal.timeout(readTimeoutMs) });
    } catch {
      throw new MailUnavailableError("temporary");
    }
    if (response.status === 404) return null;
    if (response.status === 401) throw new MailUnavailableError("token_rejected");
    if (response.status === 403 && (await errorReasons(response)).some((reason) => deniedReasons.has(reason))) {
      throw new MailUnavailableError("reconnect");
    }
    if (response.status !== 200) throw new MailUnavailableError("temporary", retryAfterMs(response));
    const parsed = schema.safeParse(await readJson(response));
    if (!parsed.success) throw new MailUnavailableError("temporary");
    return parsed.data;
  }
  return { authorization, read };
}

export async function readGmailProfile(accessToken: string, http: HttpFetch = fetch) {
  const profile = await gmailHttp(accessToken, http).read("/profile", profileSchema);
  if (!profile) throw new MailUnavailableError("temporary");
  return { address: profile.emailAddress, cursor: profile.historyId };
}

export function createGmailMailbox({ address, accessToken, http = fetch, sendTimeoutMs: timeoutMs = sendTimeoutMs }: Options): Mailbox {
  const { authorization, read } = gmailHttp(accessToken, http);

  return {
    address,

    async send(mail) {
      let body: string;
      try {
        body = JSON.stringify({ raw: encodeMail(mail), ...(mail.thread ? { threadId: mail.thread.id } : {}) });
      } catch {
        // Refused here, before any call, so it certainly was not sent.
        return { outcome: "rejected", reason: "invalid_message" };
      }
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        return await classifySend(await http(base + "/messages/send", {
          method: "POST", redirect: "error", signal, body, headers: { ...authorization, "Content-Type": "application/json" },
        }));
      } catch (error) {
        if (signal.aborted) return { outcome: "unknown", reason: "timeout" };
        const code = connectionCode(error);
        if (code && neverConnected.has(code)) return { outcome: "retry", reason: "unreachable" };
        return { outcome: "unknown", reason: "connection_lost" };
      }
    },

    async readThread(threadId) {
      const thread = await read(`/threads/${encodeURIComponent(threadId)}?format=metadata&${headerQuery}`, threadSchema);
      return (thread?.messages ?? []).map(toHeaders);
    },

    async readHeaders(messageId) {
      const message = await read(`/messages/${encodeURIComponent(messageId)}?format=metadata&${headerQuery}`, messageSchema);
      return message && toHeaders(message);
    },

    async currentCursor() {
      return (await readGmailProfile(accessToken, http)).cursor;
    },

    async changesSince(cursor) {
      const changes: MailChange[] = [];
      let position = cursor;
      let page = "";
      for (let count = 0; count < maxHistoryPages; count += 1) {
        const result = await read(`/history?historyTypes=messageAdded&maxResults=100&startHistoryId=${encodeURIComponent(cursor)}` +
          (page && "&pageToken=" + encodeURIComponent(page)), historySchema);
        if (!result) return null;
        for (const record of result.history) {
          position = record.id;
          for (const { message } of record.messagesAdded) changes.push({ messageId: message.id, threadId: message.threadId, labels: message.labelIds });
        }
        if (!result.nextPageToken) return { changes, cursor: result.historyId };
        page = result.nextPageToken;
      }
      // Stop at the last record read and continue from there next minute.
      return { changes, cursor: position };
    },
  };
}
