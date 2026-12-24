import { expect, it } from "vitest";
import { createLogger, maskText } from "./logger";

it("masks secrets and personal data by key and by shape", () => {
  const lines: string[] = [];
  const log = createLogger("test", (_level, line) => lines.push(line));
  log.error("provider_failed", {
    accessToken: "ya29.very-secret-token", email: "person@example.com", messageId: "m-1", count: 3,
    nested: { note: "write to person@example.com or +90 532 123 45 67", list: ["Bearer abc.def.ghi"] },
    error: new Error("connect postgres://karera:hunter2@db.example.com/x failed for GOCSPX-abcdef123"),
  });
  const line = lines[0]!;
  for (const secret of ["very-secret", "person@", "532", "hunter2", "abc.def", "GOCSPX-a"]) expect(line).not.toContain(secret);
  expect(JSON.parse(line)).toMatchObject({ service: "test", event: "provider_failed", messageId: "m-1", count: 3, accessToken: "[secret]", email: "[private]" });
});

it("keeps identifiers and cannot be broken by circular values", () => {
  expect(maskText("job 4f9d2c1e-7a51-4d1c-9a53-0123456789ab")).toContain("4f9d2c1e-7a51-4d1c-9a53-0123456789ab");
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  expect(() => createLogger("test", () => {}).info("loop", loop)).not.toThrow();
});

it("drops the values that a database error repeats", async () => {
  const { DrizzleQueryError } = await import("drizzle-orm/errors");
  const lines: string[] = [];
  const error = new DrizzleQueryError('insert into "outreach_drafts" ("body") values ($1)', ["Dear Deniz,\nparams: I live in Ankara"], new Error("duplicate key"));
  createLogger("test", (_level, line) => lines.push(line)).error("job_failed", { error });
  expect(lines[0]).toContain("outreach_drafts");
  for (const text of ["Deniz", "Ankara"]) expect(lines[0]).not.toContain(text);
});
