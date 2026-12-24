import type { StreamEvent } from "@/server/chat/view";

/** Reads the answer line by line. A line can arrive in pieces, also in the middle of a letter. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += decoder.decode(value, { stream: !done });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) if (line) yield JSON.parse(line) as StreamEvent;
      // A last line without its end was cut off, so it is not used.
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

/** The server said no before it started. The message is written for the person. */
export class Refused extends Error {}
export const offline = "Karera could not be reached. Check your connection and try again.";

export async function openStream(path: string, body: unknown): Promise<ReadableStream<Uint8Array>> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  if (response.ok && response.body) return response.body;
  const answer = await response.json().catch(() => null) as { error?: unknown } | null;
  throw new Refused(typeof answer?.error === "string" ? answer.error : "Something went wrong. Try again.");
}
