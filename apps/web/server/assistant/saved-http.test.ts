import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import type { AssistantExchange, SavedAssistantConversation } from "./contract";
import { createSavedConversationHandlers } from "./saved-http";

const origin = "https://karera.example.test";
const sample: AssistantExchange[] = [{
  user: "Find me a data engineer job",
  assistant: {
    mode: "deterministic", text: "Where would you like to work?", suggestions: ["Remote"],
    handoff: { label: "Review leads", href: "/account/leads?search=1&keyword=data+engineer" },
  },
}];

function req(method: string, data?: unknown, options: { origin?: string; auth?: string } = {}) {
  const headers = new Headers();
  if (options.auth !== "signed-out") headers.set("test-identity", options.auth ?? "owner");
  if (options.origin !== "omitted") headers.set("Origin", options.origin ?? origin);
  if (data !== undefined) headers.set("Content-Type", "application/json");
  return new Request(origin + "/api/assistant/conversation", {
    method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}

function setup() {
  const rows = new Map<string, SavedAssistantConversation>();
  const storage = {
    read: vi.fn(async (userId: string) => rows.get(userId) ?? null),
    write: vi.fn(async (userId: string, revision: string | null, exchanges: AssistantExchange[]) => {
      if ((rows.get(userId)?.revision ?? null) !== revision) return null;
      const conversation = { revision: randomUUID(), exchanges, updatedAt: "2026-12-06T10:00:00.000Z" };
      rows.set(userId, conversation);
      return conversation;
    }),
    remove: vi.fn(async (userId: string, revision: string) => {
      if (rows.get(userId)?.revision !== revision) return false;
      return rows.delete(userId);
    }),
  };
  return { storage, ...createSavedConversationHandlers({
    getUserId: async (request) => request.headers.get("test-identity"),
    trustedOrigins: () => [origin],
    storage,
  }) };
}

describe("saved assistant conversation HTTP handlers", () => {
  it("requires authentication and does not let a body select an owner", async () => {
    const { GET, PUT, DELETE, storage } = setup();
    const revision = randomUUID();
    expect((await GET(req("GET", undefined, { auth: "signed-out" }))).status).toBe(401);
    expect((await PUT(req("PUT", { revision: null, exchanges: sample }, { auth: "signed-out" }))).status).toBe(401);
    expect((await DELETE(req("DELETE", { revision }, { auth: "signed-out" }))).status).toBe(401);
    expect((await PUT(req("PUT", { revision: null, exchanges: sample, userId: "other" }))).status).toBe(400);
    expect(storage.read).not.toHaveBeenCalled();
    expect(storage.write).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("requires a trusted origin on writes/deletes and does not cache reads", async () => {
    const { GET, PUT, DELETE, storage } = setup();
    expect((await PUT(req("PUT", { revision: null, exchanges: sample }, { origin: "omitted" }))).status).toBe(403);
    expect((await DELETE(req("DELETE", { revision: randomUUID() }, { origin: "https://untrusted.example" }))).status).toBe(403);
    expect((await GET(req("GET", undefined, { origin: "https://untrusted.example" }))).status).toBe(403);
    const read = await GET(req("GET", undefined, { origin: "omitted" }));
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(await read.json()).toEqual({ conversation: null });
    expect(storage.write).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("isolates account snapshots and rejects stale or copied revision tokens", async () => {
    const { GET, PUT, DELETE } = setup();
    const created = await PUT(req("PUT", { revision: null, exchanges: sample }));
    expect(created.status).toBe(200);
    const { conversation } = await created.json() as { conversation: SavedAssistantConversation };
    expect((await (await GET(req("GET"))).json()).conversation).toEqual(conversation);
    expect((await (await GET(req("GET", undefined, { auth: "other" }))).json()).conversation).toBeNull();
    expect((await PUT(req("PUT", { revision: conversation.revision, exchanges: sample }, { auth: "other" }))).status).toBe(409);
    expect((await DELETE(req("DELETE", { revision: conversation.revision }, { auth: "other" }))).status).toBe(409);
    expect((await PUT(req("PUT", { revision: null, exchanges: sample }))).status).toBe(409);
    const updated = await PUT(req("PUT", { revision: conversation.revision, exchanges: sample }));
    const current = (await updated.json()).conversation as SavedAssistantConversation;
    expect(current.revision).not.toBe(conversation.revision);
    expect((await DELETE(req("DELETE", { revision: conversation.revision }))).status).toBe(409);
    expect((await DELETE(req("DELETE", { revision: current.revision }))).status).toBe(200);
    expect(await (await GET(req("GET"))).json()).toEqual({ conversation: null });
  });

  it("bounds input and rejects links outside the fixed account handoffs", async () => {
    const { PUT, storage } = setup();
    expect((await PUT(req("PUT", { revision: null, exchanges: Array(13).fill(sample[0]) }))).status).toBe(400);
    expect((await PUT(req("PUT", { revision: null, exchanges: [{ ...sample[0], user: "x".repeat(62_000) }] }))).status).toBe(413);
    for (const href of ["javascript:alert(1)", "https://example.test", "/account/leads?next=https://example.test", "/account/leads?search=1&search=0"]) {
      expect((await PUT(req("PUT", { revision: null, exchanges: [{
        ...sample[0], assistant: { ...sample[0].assistant, handoff: { label: "Review", href } },
      }] }))).status).toBe(400);
    }
    expect(storage.write).not.toHaveBeenCalled();
  });
});
