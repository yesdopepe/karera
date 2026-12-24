import { z } from "zod";

import type { OutgoingMail } from "./provider";
import { mailboxSchema, outgoingTextSchema, subjectSchema } from "./rules";

// Copied from received mail, so treat it as hostile: one token, no line breaks.
const messageIdHeader = z.string().max(900).regex(/^<[^<>\s]+>$/);

export const kareraIdHeader = "X-Karera-Message-Id";

/** RFC 2047 words stay below 75 characters and never split a UTF-8 code point. */
function encodeWords(text: string) {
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

/** Builds one plain-text message, base64url encoded the way the Gmail API expects. */
export function encodeMail(mail: OutgoingMail): string {
  const from = mailboxSchema.parse(mail.from.address);
  const to = mailboxSchema.parse(mail.to);
  const subject = subjectSchema.parse(mail.subject);
  const name = mail.from.name?.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu, " ").trim().slice(0, 100);
  const id = z.uuid().parse(mail.messageId);
  const content = outgoingTextSchema.parse(mail.text).replace(/\r\n?|\n/g, "\r\n");
  const lines = Buffer.from(content, "utf8").toString("base64").match(/.{1,76}/g) ?? [];
  const thread = mail.thread && {
    inReplyTo: messageIdHeader.parse(mail.thread.inReplyTo),
    references: mail.thread.references.map((value) => messageIdHeader.parse(value)),
  };
  return Buffer.from([
    name ? `From: ${encodeWords(name)}\r\n <${from}>` : `From: ${from}`,
    `To: ${to}`,
    "Subject: " + encodeWords(subject),
    "Date: " + mail.date.toUTCString().replace("GMT", "+0000"),
    `Message-ID: <karera-${id}@${from.split("@")[1]}>`,
    `${kareraIdHeader}: ${id}`,
    ...(thread ? [`In-Reply-To: ${thread.inReplyTo}`, "References: " + thread.references.join("\r\n ")] : []),
    `List-Unsubscribe: <mailto:${from}?subject=unsubscribe>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...lines,
    "",
  ].join("\r\n"), "utf8").toString("base64url");
}
