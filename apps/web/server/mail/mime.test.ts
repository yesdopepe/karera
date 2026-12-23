import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { encodeMail } from "./mime";
import type { OutgoingMail } from "./provider";

const mail: OutgoingMail = {
  messageId: randomUUID(), from: { address: "sender@example.com", name: "Ayşe Yılmaz" }, to: "deniz@example.com",
  subject: "Yazılım ekibi hakkında iki soru 👋 ".repeat(4).trim(), text: "Merhaba,\n\nİlk satır.\r\nSon satır. " + "uzun ".repeat(60), date: new Date("2026-12-24T09:00:00Z"),
};
const source = (input: OutgoingMail) => Buffer.from(encodeMail(input), "base64url").toString("utf8");
const headerOf = (text: string, name: string) => text.split("\r\n\r\n")[0]?.replace(/\r\n[ \t]+/g, " ").split("\r\n").find((line) => line.startsWith(name + ": "))?.slice(name.length + 2);

describe("outgoing mail", () => {
  it("keeps Turkish text and emoji intact within the line limits of email", () => {
    const text = source(mail);
    const [head = "", body = ""] = text.split("\r\n\r\n");
    expect(head).toMatch(/^[\x20-\x7e\r\n]+$/);
    for (const word of head.match(/=\?UTF-8\?B\?[^?]*\?=/g) ?? []) expect(word.length).toBeLessThanOrEqual(75);
    const words = [...(headerOf(text, "Subject") ?? "").matchAll(/=\?UTF-8\?B\?([^?]*)\?=/g)].map(([, data]) => Buffer.from(data ?? "", "base64").toString("utf8"));
    expect(words.join("")).toBe(mail.subject);
    for (const line of body.split("\r\n")) expect(line.length).toBeLessThanOrEqual(76);
    expect(Buffer.from(body.replace(/\s/g, ""), "base64").toString("utf8")).toBe(mail.text.trim().replace(/\r\n|\n/g, "\r\n"));
  });

  it("puts a follow-up in its conversation and names one unsubscribe address", () => {
    const text = source({ ...mail, thread: { id: "thread", inReplyTo: "<b@mail.gmail.com>", references: ["<a@mail.gmail.com>", "<b@mail.gmail.com>"] } });
    expect(headerOf(text, "In-Reply-To")).toBe("<b@mail.gmail.com>");
    expect(headerOf(text, "References")).toBe("<a@mail.gmail.com> <b@mail.gmail.com>");
    expect(headerOf(text, "List-Unsubscribe")).toBe("<mailto:sender@example.com?subject=unsubscribe>");
    expect(headerOf(source(mail), "In-Reply-To")).toBeUndefined();
  });

  it.each([
    ["recipient", { to: "deniz@example.com\r\nBcc: other@example.com" }],
    ["several recipients", { to: "deniz@example.com, other@example.com" }],
    ["subject", { subject: "Hello\r\nBcc: other@example.com" }],
    ["sender", { from: { address: "sender@example.com>\r\nBcc: <other@example.com" } }],
    ["message id copied from received mail", { thread: { id: "t", inReplyTo: "<a@b>\r\nBcc: other@example.com", references: [] } }],
  ])("refuses a header added through the %s", (_name, change) => {
    expect(() => encodeMail({ ...mail, ...change })).toThrow();
  });

  it("strips line breaks from the display name", () => {
    expect(source({ ...mail, from: { address: mail.from.address, name: "A\r\nBcc: other@example.com" } })).not.toMatch(/^Bcc:/m);
  });
});
