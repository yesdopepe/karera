import { describe, expect, it, vi } from "vitest";

const getSession = vi.hoisted(() => vi.fn(async (_options: { headers: Headers }) => ({
  user: { id: "synthetic-owner" },
})));
vi.mock("@/server/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("@/server/db/client", () => ({ db: {} }));

import { createTRPCContext } from "./context";

describe("tRPC request correlation", () => {
  it("assigns a fresh server UUID without changing session lookup", async () => {
    const headers = new Headers({ "x-request-id": "synthetic-client-reference" });
    const first = await createTRPCContext({ headers });
    const second = await createTRPCContext({ headers });
    const serverId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    expect(first.requestId).toMatch(serverId);
    expect(second.requestId).toMatch(serverId);
    expect(first.requestId).not.toEqual(second.requestId);
    expect(first.session?.user.id).toBe("synthetic-owner");
    expect(getSession.mock.calls).toEqual([[{ headers }], [{ headers }]]);
  });
});
