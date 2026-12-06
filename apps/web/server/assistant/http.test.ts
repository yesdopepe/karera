import { describe, expect, it, vi } from "vitest";

import { createAssistantPost } from "./http";
import { deterministicAssistantProvider } from "./provider";

const origin = "https://karera.example.test";
function makeRequest(body: string, headers: Record<string, string> = {}) {
  return new Request(origin + "/api/assistant", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", ...headers },
    body,
  });
}
function setup(userId: string | null) {
  const hasSavedProfile = vi.fn().mockResolvedValue(true);
  const reply = vi.fn(deterministicAssistantProvider.reply);
  const post = createAssistantPost({
    getUserId: async () => userId,
    trustedOrigins: () => [origin],
    provider: () => ({ reply }),
    hasSavedProfile,
  });
  return { post, hasSavedProfile, reply };
}

describe("assistant HTTP transport", () => {
  it("requires a session before any tool lookup", async () => {
    const { post, reply, hasSavedProfile } = setup(null);
    const response = await post(makeRequest('{"turns":["Check my profile"]}'));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(reply).not.toHaveBeenCalled();
    expect(hasSavedProfile).not.toHaveBeenCalled();
  });

  it("uses the signed-in identity for profile existence, never a supplied identity", async () => {
    const { post, hasSavedProfile } = setup("signed-in-user");
    const rejected = await post(makeRequest('{"turns":["Check my profile"],"userId":"other-user"}'));
    expect(rejected.status).toBe(400);
    expect(hasSavedProfile).not.toHaveBeenCalled();
    const valid = await post(makeRequest('{"turns":["Check my profile"]}'));
    expect(valid.status).toBe(200);
    expect(valid.headers.get("cache-control")).toBe("no-store");
    expect(await valid.json()).toMatchObject({ mode: "deterministic", text: expect.stringMatching(/saved career profile/i) });
    expect(hasSavedProfile).toHaveBeenCalledExactlyOnceWith("signed-in-user");
  });

  it("rejects cross-origin and non-JSON requests without invoking the provider", async () => {
    const { post, reply } = setup("signed-in-user");
    expect((await post(makeRequest('{"turns":["hi"]}', { Origin: "https://different.example.test" }))).status).toBe(403);
    expect((await post(makeRequest('{"turns":["hi"]}', { "Content-Type": "text/plain" }))).status).toBe(415);
    expect(reply).not.toHaveBeenCalled();
  });

  it("limits the request body and conversation history", async () => {
    const { post, reply } = setup("signed-in-user");
    expect((await post(makeRequest(JSON.stringify({ turns: [("x").repeat(33_000)] })))).status).toBe(413);
    expect((await post(makeRequest(JSON.stringify({ turns: Array(13).fill("hi") })))).status).toBe(400);
    expect((await post(makeRequest('{broken'))).status).toBe(400);
    expect(reply).not.toHaveBeenCalled();
  });
});
