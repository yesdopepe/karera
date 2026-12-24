import { z } from "zod";

/** Used by the server and the campaign pages. Keep it free of server imports. */
export const gmailScopes = {
  send: "https://www.googleapis.com/auth/gmail.send",
  metadata: "https://www.googleapis.com/auth/gmail.metadata",
} as const;

export const mailboxSchema = z.string().max(254).email().refine(
  (value) => /^[a-zA-Z0-9_+%'-]+(?:\.[a-zA-Z0-9_+%'-]+)*@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(value),
  "Use one plain email address.",
);
export const subjectSchema = z.string().trim().min(1, "Write a subject.").max(200, "Keep the subject under 200 characters.").refine(
  (value) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value), "Use one line without special characters.",
);
const plainText = (value: string) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value);
/** What a person may write. */
export const bodySchema = z.string().trim().min(1, "Write the email text.").max(12_000, "Keep the email under 12,000 characters.").refine(plainText, "Use plain text only.");
/** What may leave: the written text plus the opt-out line and any filled-in names. */
export const outgoingTextSchema = z.string().min(1).max(16_000, "The email is too long.").refine(plainText, "Use plain text only.");
