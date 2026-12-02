import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { describe, expect, it } from "vitest";

import type { TRPCContext } from "./context";
import { protectedProcedure, publicProcedure, router } from "./init";

const testRouter = router({
  failed: publicProcedure.query(() => {
    throw new Error("private diagnostic marker");
  }),
  rejected: publicProcedure.query(() => {
    throw new TRPCError({ code: "CONFLICT", message: "Approval is no longer pending" });
  }),
  protected: protectedProcedure.query(() => "unreachable"),
});

function call(procedure: keyof typeof testRouter._def.procedures) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: new Request("http://localhost/api/trpc/" + procedure),
    router: testRouter,
    // All three procedures deliberately avoid the database.
    createContext: () => ({ db: {} as TRPCContext["db"], session: null, requestId: "req-redaction" }),
  });
}

describe("public tRPC errors", () => {
  it("returns a generic internal message, status, and request ID without diagnostic details", async () => {
    const response = await call("failed");
    expect(response.status).toBe(500);
    const payload = await response.json();
    expect(payload.error).toMatchObject({
      message: "Internal server error",
      data: { code: "INTERNAL_SERVER_ERROR", requestId: "req-redaction" },
    });
    expect(payload.error.data).not.toHaveProperty("stack");
    expect(JSON.stringify(payload)).not.toContain("private diagnostic marker");
  });

  it("preserves intentional application failures but drops their stack", async () => {
    const response = await call("rejected");
    expect(response.status).toBe(409);
    const payload = await response.json();
    expect(payload.error).toMatchObject({
      message: "Approval is no longer pending",
      data: { code: "CONFLICT", requestId: "req-redaction" },
    });
    expect(payload.error.data).not.toHaveProperty("stack");
  });

  it("keeps unauthenticated access distinguishable and correlatable", async () => {
    const response = await call("protected");
    expect(response.status).toBe(401);
    const payload = await response.json();
    expect(payload.error).toMatchObject({
      message: "Authentication required",
      data: { code: "UNAUTHORIZED", requestId: "req-redaction" },
    });
    expect(payload.error.data).not.toHaveProperty("stack");
  });
});
