/** What Karera needs from a mail provider. Gmail is the first implementation. */

export type OutgoingMail = {
  /** Karera's own message id, sent as a header so an unconfirmed send can be recognised later. */
  messageId: string;
  from: { address: string; name?: string };
  to: string;
  subject: string;
  text: string;
  date: Date;
  /** Present on a follow-up: keeps it in the conversation the first email started. */
  thread?: { id: string; inReplyTo: string; references: string[] };
};

/**
 * The result of one send call. Only "retry" and "reconnect" prove the provider
 * did not accept the email. "unknown" must never lead to another send.
 */
export type SendOutcome =
  | { outcome: "sent"; providerMessageId: string; providerThreadId: string }
  | { outcome: "retry"; reason: "rate_limited" | "unreachable"; retryAfterMs?: number }
  | { outcome: "reconnect"; reason: "unauthorized" | "permission" }
  | { outcome: "rejected"; reason: "invalid_message" }
  | { outcome: "unknown"; reason: "timeout" | "connection_lost" | "unconfirmed_response" };

/** Headers only. Karera does not ask for permission to read message text. */
export type MailHeaders = {
  id: string;
  threadId: string;
  labels: string[];
  receivedAt: Date | null;
  from: string;
  subject: string;
  messageIdHeader: string | null;
  references: string[];
  failedRecipients: string[];
  kareraId: string | null;
};

export type MailChange = { messageId: string; threadId: string; labels: string[] };

export interface Mailbox {
  readonly address: string;
  send(mail: OutgoingMail): Promise<SendOutcome>;
  readThread(threadId: string): Promise<MailHeaders[]>;
  readHeaders(messageId: string): Promise<MailHeaders | null>;
  /** A position in the mailbox. Changes are listed from there on. */
  currentCursor(): Promise<string>;
  /** Null when the provider no longer keeps history that far back. */
  changesSince(cursor: string): Promise<{ changes: MailChange[]; cursor: string } | null>;
}

/** "token_rejected" only says this access token is spent; "reconnect" needs the person. */
export type MailUnavailableReason = "not_configured" | "not_connected" | "reconnect" | "token_rejected" | "temporary";

/** The mailbox could not be used. Nothing was sent. */
export class MailUnavailableError extends Error {
  readonly reason: MailUnavailableReason;
  readonly retryAfterMs?: number;
  constructor(reason: MailUnavailableReason, retryAfterMs?: number) {
    super("Mailbox unavailable: " + reason);
    this.name = "MailUnavailableError";
    this.reason = reason;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface MailProvider {
  open(userId: string): Promise<Mailbox>;
  /** After a 401 on a send: the next open() asks for a new token. */
  expireToken(userId: string): Promise<void>;
  markReconnect(userId: string): Promise<void>;
}
