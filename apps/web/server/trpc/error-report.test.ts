import { describe, expect, it } from "vitest";
import { trpcErrorReport } from "./error-report";

describe("tRPC error reporting", () => {
  const procedures = new Set(["system.ping", "account.session"]);
  const requestId = "b6c24e20-e3bd-42c9-bfd4-6073552d600b";

  it("reports a known procedure and server-assigned correlation ID", () => {
    expect(trpcErrorReport(procedures, { code: "UNAUTHORIZED", path: "account.session", requestId })).toEqual({
      event: "trpc_error", code: "UNAUTHORIZED", path: "account.session", requestId,
    });
  });

  it("does not include unclassified paths, messages, session data or inputs", () => {
    const diagnostics = {
      code: "NOT_FOUND" as const,
      path: "synthetic-unregistered-procedure",
      requestId,
      message: "synthetic diagnostic",
      session: { user: { id: "synthetic-owner" } },
      input: { note: "synthetic input" },
    };
    const report = trpcErrorReport(procedures, diagnostics);
    expect(report).toEqual({ event: "trpc_error", code: "NOT_FOUND", path: null, requestId });
    expect(JSON.stringify(report)).not.toContain("synthetic");
  });

  it("does not invent a request ID when context creation did not complete", () => {
    expect(trpcErrorReport(procedures, { code: "INTERNAL_SERVER_ERROR" })).toEqual({
      event: "trpc_error", code: "INTERNAL_SERVER_ERROR", path: null, requestId: null,
    });
  });
});
