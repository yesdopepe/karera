/** Calls one outreach procedure. The error message is written for the person and can be shown as it is. */
export class RequestError extends Error {}

const offline = "Karera could not be reached. Check your connection and try again.";

async function call<T>(name: string, input: unknown, change: boolean, signal?: AbortSignal): Promise<T> {
  const path = "/api/trpc/outreach." + name;
  let response: Response;
  let body: { result?: { data?: T }; error?: { message?: string; data?: { code?: string; zodError?: unknown } } } | null;
  try {
    response = await fetch(change || input === undefined ? path : path + "?input=" + encodeURIComponent(JSON.stringify(input)), {
      cache: "no-store", credentials: "same-origin", signal,
      ...(change ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : {}),
    });
    body = await response.json() as typeof body;
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestError(offline);
  }
  if (response.ok && body?.result && "data" in body.result) return body.result.data as T;
  if (response.status === 401) throw new RequestError("You are signed out. Sign in again to continue.");
  throw new RequestError(readable(body?.error?.message) ?? "Something went wrong and nothing was changed. Try again.");
}

/** Input errors arrive as a list. Show the first one in words. */
function readable(message: string | undefined): string | null {
  if (!message || message === "Internal server error") return null;
  if (!message.startsWith("[")) return message;
  try {
    const [first] = JSON.parse(message) as { message?: string }[];
    return first?.message ?? null;
  } catch { return null; }
}

export const read = <T>(name: string, input?: unknown, signal?: AbortSignal) => call<T>(name, input, false, signal);
export const change = <T>(name: string, input: unknown) => call<T>(name, input, true);

export const messageOf = (error: unknown) => error instanceof RequestError ? error.message : "Something went wrong and nothing was changed. Try again.";
