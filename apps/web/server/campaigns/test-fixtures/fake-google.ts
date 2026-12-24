import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A local HTTP server that behaves like the parts of Google used by Karera.
 * Tests put it at the network boundary; no product code knows about it.
 */
export type SendFault =
  | { kind: "status"; status: number; body?: unknown; headers?: Record<string, string>; accept?: boolean }
  | { kind: "hang_after_accept" }
  | { kind: "hang_before_accept" }
  | { kind: "drop_after_accept" }
  | { kind: "malformed_success" }
  | { kind: "delay"; ms: number };

export type StoredMail = {
  id: string; threadId: string; labels: string[]; headers: Record<string, string>; text: string; at: number; account: string;
};
type Account = { email: string; refreshToken: string; scope: string; revoked: boolean; sub: string };

const gmailScope = "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.metadata openid email profile";
const id = () => randomBytes(8).toString("hex");

function decodeWords(value: string) {
  return value.replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, data: string) => Buffer.from(data, "base64").toString("utf8"));
}

export function parseMail(raw: string) {
  const source = Buffer.from(raw, "base64url").toString("utf8");
  const split = source.indexOf("\r\n\r\n");
  const headers: Record<string, string> = {};
  for (const line of source.slice(0, split).replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const at = line.indexOf(":");
    headers[line.slice(0, at).toLowerCase()] = decodeWords(line.slice(at + 1).trim());
  }
  return { headers, text: Buffer.from(source.slice(split + 4).replace(/\s/g, ""), "base64").toString("utf8") };
}

export class FakeGoogle {
  readonly mail: StoredMail[] = [];
  readonly requests: { path: string; at: number }[] = [];
  readonly revokedTokens: string[] = [];
  /** Consumed one per send call, in order. */
  sendFaults: SendFault[] = [];
  /** Applies to every request of that kind until cleared. */
  readStatus: number | null = null;
  readReason = "backendError";
  tokenError: { status: number; body: unknown } | null = null;
  historyExpired = false;
  onSend: ((mail: StoredMail) => void | Promise<void>) | null = null;
  /** Called when a request will never get an answer, so a test can stop the sender. */
  onHang: (() => void | Promise<void>) | null = null;
  private accounts = new Map<string, Account>();
  private tokens = new Map<string, { email: string; expires: number }>();
  private codes = new Map<string, { email: string; scope: string }>();
  private history: { id: number; message: StoredMail }[] = [];
  private position = 1000;
  private server = createServer((request, response) => {
    this.handle(request, response).catch(() => response.destroy());
  });

  async start(port = 0) {
    await new Promise<void>((resolve) => this.server.listen(port, "127.0.0.1", resolve));
    return this;
  }
  get origin() { return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`; }
  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** Sends product requests for Google hosts here instead. Everything else is refused. */
  readonly http = (url: string, init: RequestInit) => {
    const target = new URL(url);
    if (target.hostname !== "gmail.googleapis.com" && target.hostname !== "oauth2.googleapis.com") throw new Error("Unexpected host " + target.hostname);
    return fetch(this.origin + target.pathname + target.search, init);
  };

  addAccount(email: string, scope = gmailScope) {
    const account = { email, refreshToken: "1//fake-refresh-" + id(), scope, revoked: false, sub: this.accounts.get(email)?.sub ?? id() };
    this.accounts.set(email, account);
    return account;
  }
  issueToken(email: string, lifetimeMs = 3_600_000) {
    const token = "ya29.fake-" + id();
    this.tokens.set(token, { email, expires: Date.now() + lifetimeMs });
    return token;
  }
  expireTokens() { this.tokens.clear(); }
  revokeAccess(email: string) {
    const account = this.accounts.get(email);
    if (account) account.revoked = true;
    for (const [token, value] of this.tokens) if (value.email === email) this.tokens.delete(token);
  }
  issueCode(email: string, scope = gmailScope) {
    const code = "fake-code-" + id();
    this.codes.set(code, { email, scope });
    return code;
  }

  sentTo(recipient: string) { return this.mail.filter((mail) => mail.labels.includes("SENT") && mail.headers.to === recipient); }

  private store(mail: StoredMail) {
    this.mail.push(mail);
    this.position += 1;
    this.history.push({ id: this.position, message: mail });
    return mail;
  }

  /** Mail arriving in the account's inbox. */
  receive(account: string, input: { from: string; subject: string; threadId?: string; headers?: Record<string, string> }) {
    return this.store({
      id: id(), threadId: input.threadId ?? id(), labels: ["INBOX", "UNREAD"], text: "", at: Date.now(), account,
      headers: { from: input.from, to: account, subject: input.subject, "message-id": `<${id()}@example.com>`, ...input.headers },
    });
  }
  reply(sent: StoredMail, subject = "Re: " + sent.headers.subject) {
    return this.receive(sent.account, { from: `"Person" <${sent.headers.to}>`, subject, threadId: sent.threadId });
  }
  bounce(sent: StoredMail, options: { sameThread?: boolean; delayed?: boolean } = {}) {
    return this.receive(sent.account, {
      from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
      subject: `Delivery Status Notification (${options.delayed ? "Delay" : "Failure"})`,
      threadId: options.sameThread === false ? undefined : sent.threadId,
      headers: { "x-failed-recipients": sent.headers.to ?? "" },
    });
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://fake");
    this.requests.push({ path: request.method + " " + url.pathname, at: Date.now() });
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString("utf8");
    const reply = (status: number, value: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", ...headers });
      response.end(JSON.stringify(value));
    };

    if (url.pathname === "/token") return this.token(new URLSearchParams(body), reply);
    if (url.pathname === "/revoke") {
      const token = new URLSearchParams(body).get("token") ?? "";
      const account = [...this.accounts.values()].find((item) => item.refreshToken === token && !item.revoked);
      if (!account) return reply(400, { error: "invalid_token" });
      this.revokedTokens.push(token);
      this.revokeAccess(account.email);
      return reply(200, {});
    }
    const token = this.tokens.get((request.headers.authorization ?? "").replace(/^Bearer /, ""));
    const path = url.pathname.replace("/gmail/v1/users/me", "");
    if (path === "/messages/send") return this.send(token?.email, JSON.parse(body) as { raw: string; threadId?: string }, reply, response);
    if (!token || token.expires < Date.now()) return reply(401, { error: { errors: [{ reason: "authError" }] } });
    if (this.readStatus) return reply(this.readStatus, { error: { errors: [{ reason: this.readReason }] } });
    const own = this.mail.filter((mail) => mail.account === token.email);
    const shape = (mail: StoredMail) => ({
      id: mail.id, threadId: mail.threadId, labelIds: mail.labels, internalDate: String(mail.at),
      payload: { headers: Object.entries(mail.headers).map(([name, value]) => ({ name, value })) },
    });
    if (path === "/profile") return reply(200, { emailAddress: token.email, historyId: String(this.position) });
    if (path === "/history") {
      if (this.historyExpired) return reply(404, { error: { errors: [{ reason: "notFound" }] } });
      const since = Number(url.searchParams.get("startHistoryId"));
      const records = this.history.filter((item) => item.id > since && item.message.account === token.email);
      return reply(200, {
        history: records.map((item) => ({ id: String(item.id), messagesAdded: [{ message: { id: item.message.id, threadId: item.message.threadId, labelIds: item.message.labels } }] })),
        historyId: String(this.position),
      });
    }
    if (path.startsWith("/threads/")) {
      const messages = own.filter((mail) => mail.threadId === path.slice("/threads/".length));
      return messages.length ? reply(200, { messages: messages.map(shape) }) : reply(404, {});
    }
    if (path.startsWith("/messages/")) {
      const found = own.find((mail) => mail.id === path.slice("/messages/".length));
      return found ? reply(200, shape(found)) : reply(404, {});
    }
    return reply(404, {});
  }

  private token(form: URLSearchParams, reply: (status: number, value: unknown) => void) {
    if (this.tokenError) return reply(this.tokenError.status, this.tokenError.body);
    if (form.get("grant_type") === "authorization_code") {
      const code = this.codes.get(form.get("code") ?? "");
      if (!code) return reply(400, { error: "invalid_grant" });
      this.codes.delete(form.get("code") ?? "");
      const account = this.addAccount(code.email, code.scope);
      const claims = { sub: account.sub, email: account.email, email_verified: true, name: "Synthetic Person", iss: "https://accounts.google.com" };
      return reply(200, {
        access_token: this.issueToken(account.email), refresh_token: account.refreshToken, expires_in: 3600, scope: account.scope, token_type: "Bearer",
        id_token: [{ alg: "none" }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".x",
      });
    }
    const account = [...this.accounts.values()].find((item) => item.refreshToken === form.get("refresh_token"));
    if (!account || account.revoked) return reply(400, { error: "invalid_grant" });
    return reply(200, { access_token: this.issueToken(account.email), expires_in: 3600, scope: account.scope, token_type: "Bearer" });
  }

  private accept(email: string, input: { raw: string; threadId?: string }) {
    const { headers, text } = parseMail(input.raw);
    const parent = input.threadId && this.mail.find((mail) => mail.account === email && mail.threadId === input.threadId && mail.headers["message-id"] === headers["in-reply-to"]);
    // Gmail keeps a reply in its conversation only when the id, the headers and the subject agree.
    const sameThread = parent && headers.subject?.replace(/^Re: /, "") === parent.headers.subject?.replace(/^Re: /, "");
    // Gmail may replace the Message-ID, so the product must read the real one back.
    return this.store({
      id: id(), threadId: sameThread ? parent.threadId : id(), labels: ["SENT"], text, at: Date.now(), account: email,
      headers: { ...headers, "message-id": `<CA${id()}@mail.gmail.com>` },
    });
  }

  private async send(email: string | undefined, input: { raw: string; threadId?: string }, reply: (status: number, value: unknown, headers?: Record<string, string>) => void, response: ServerResponse) {
    const fault = this.sendFaults.shift();
    if (fault?.kind === "status" && !fault.accept) return reply(fault.status, fault.body ?? {}, fault.headers);
    if (fault?.kind === "hang_before_accept") return void await this.onHang?.();
    if (!email) return reply(401, { error: { errors: [{ reason: "authError" }] } });
    const mail = this.accept(email, input);
    await this.onSend?.(mail);
    if (fault?.kind === "hang_after_accept") return void await this.onHang?.();
    if (fault?.kind === "drop_after_accept") return void response.destroy();
    if (fault?.kind === "malformed_success") return reply(200, { ok: true });
    if (fault?.kind === "status") return reply(fault.status, fault.body ?? {}, fault.headers);
    if (fault?.kind === "delay") await new Promise((resolve) => setTimeout(resolve, fault.ms));
    return reply(200, { id: mail.id, threadId: mail.threadId, labelIds: ["SENT"] });
  }
}
