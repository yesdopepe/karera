import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { createCampaignPlanHandlers } from "./campaign-plan-http";

const origin = "https://karera.example.invalid";
const payload = { id: randomUUID(), revision: null, plan: { name: " ML teams ", audience: "Berlin startups", days: [3, 7] } };
const url = origin + "/api/assistant/campaign-plans";

function build() {
  const list = vi.fn(async () => []);
  const write = vi.fn(async (_userId: string, data: import("./campaign-plan-contract").CampaignPlanWrite) => ({
    id: data.id, revision: randomUUID(), ...data.plan,
  }));
  const handlers = createCampaignPlanHandlers({ getUserId: async (request) => request.headers.get("X-Fixture-User"),
    trustedOrigins: () => [origin], list, write });
  return { ...handlers, list, write };
}

function put(body: unknown = payload, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "PUT", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: origin, "X-Fixture-User": "owner", ...headers },
  });
}

describe("campaign plans in chat", () => {
  it("uses the session owner and writes only an explicit allowed draft, with no-cache responses", async () => {
    const { GET, PUT, list, write } = build();
    const result = await PUT(put());
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    const response = await result.json();
    expect(response).toEqual({ draft: { ...payload.plan, name: "ML teams", id: payload.id, revision: expect.any(String) } });
    expect(write).toHaveBeenCalledExactlyOnceWith("owner", { ...payload, plan: { ...payload.plan, name: "ML teams" } });
    expect(await (await GET(new Request(url, { headers: { "X-Fixture-User": "peer" } }))).json()).toEqual({ drafts: [] });
    expect(list).toHaveBeenCalledExactlyOnceWith("peer");
  });

  it("rejects unavailable sessions, untrusted origins and bad content types before persistence", async () => {
    const { PUT, GET, list, write } = build();
    expect((await GET(new Request(url))).status).toBe(401);
    expect((await PUT(put(undefined, { "X-Fixture-User": "" }))).status).toBe(401);
    expect((await PUT(put(undefined, { Origin: "https://untrusted.invalid" }))).status).toBe(403);
    expect((await PUT(put(undefined, { "Content-Type": "text/plain" }))).status).toBe(415);
    expect(list).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("rejects contact emails, payload overflows, invalid cadence and delivery actions", async () => {
    const { PUT, write } = build();
    for (const plan of [
      { ...payload.plan, audience: "person@example.invalid" },
      { ...payload.plan, days: [7, 3] },
      { ...payload.plan, days: [1] },
      { ...payload.plan, days: [31] },
      { ...payload.plan, send: true },
    ]) expect((await PUT(put({ ...payload, plan }))).status).toBe(400);
    expect((await PUT(put({ ...payload, ownerId: "someone-else" }))).status).toBe(400);
    expect((await PUT(put({ ...payload, plan: { ...payload.plan, audience: "a".repeat(5000) } }))).status).toBe(413);
    expect(write).not.toHaveBeenCalled();
  });
});
