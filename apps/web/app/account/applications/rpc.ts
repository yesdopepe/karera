/** Calls one application procedure. The error message is written for the person. */
export async function call<T>(name: string, input: object, kind: "query" | "mutation" = "mutation"): Promise<T> {
  const query = kind === "query" ? `?input=${encodeURIComponent(JSON.stringify(input))}` : "";
  let response: Response;
  let envelope: { result?: { data?: T }; error?: { message?: string } };
  try {
    response = await fetch(`/api/trpc/application.${name}${query}`, {
      method: kind === "query" ? "GET" : "POST", cache: "no-store",
      ...(kind === "mutation" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : {}),
    });
    envelope = await response.json() as typeof envelope;
  } catch {
    throw new Error("Karera could not be reached. Check your connection and try again.");
  }
  if (response.status === 401) throw new Error("You are signed out. Sign in again to continue.");
  const message = envelope.error?.message;
  if (!response.ok || !envelope.result) {
    throw new Error(!message || message === "Internal server error" || message.startsWith("[") ? "Something went wrong. Nothing was changed. Try again." : message);
  }
  return envelope.result.data as T;
}

export const messageOf = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";
