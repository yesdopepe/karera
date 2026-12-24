import { afterEach, expect, it, vi } from "vitest";

import { openStream, readEvents, Refused } from "./stream";

afterEach(() => vi.unstubAllGlobals());

const bodyOf = (bytes: Uint8Array, size: number) => new ReadableStream<Uint8Array>({
  start(controller) {
    for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
    controller.close();
  },
});
const read = async (text: string, size: number) => {
  const events = [];
  for await (const event of readEvents(bodyOf(new TextEncoder().encode(text), size))) events.push(event);
  return events;
};

it.each([1, 3, 1_000])("puts lines together from pieces of %i bytes, also inside a letter", async (size) => {
  expect(await read('{"type":"text","delta":"İş ilanı 🙂"}\n{"type":"busy"}\n', size)).toEqual([{ type: "text", delta: "İş ilanı 🙂" }, { type: "busy" }]);
});

it("leaves out a line that was cut off", async () => {
  expect(await read('{"type":"busy"}\n{"type":"te', 7)).toEqual([{ type: "busy" }]);
});

it("passes on the server's reason and hides anything else", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ error: "This chat no longer exists." }, { status: 404 })).mockResolvedValueOnce(new Response("<html>", { status: 502 })));
  await expect(openStream("/api/chat", {})).rejects.toEqual(new Refused("This chat no longer exists."));
  await expect(openStream("/api/chat", {})).rejects.toEqual(new Refused("Something went wrong. Try again."));
});
