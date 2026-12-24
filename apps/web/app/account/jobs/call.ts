/** Calls one of this page's procedures. The thrown message is safe to show. */
export async function call<T>(name: string, input?: object, mutation = false): Promise<T> {
  const query = !mutation && input ? "?input=" + encodeURIComponent(JSON.stringify(input)) : "";
  let response: Response;
  let body: { result?: { data: T }; error?: { message?: string; data?: { code?: string } } };
  try {
    response = await fetch(`/api/trpc/${name}${query}`, mutation
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input ?? {}), cache: "no-store" }
      : { cache: "no-store" });
    body = await response.json() as typeof body;
  } catch {
    throw new Error("Karera could not be reached. Check your connection and try again.");
  }
  if (response.ok && body.result) return body.result.data;
  const code = body.error?.data?.code;
  if (code === "UNAUTHORIZED") throw new Error("You are signed out. Sign in again to continue.");
  // Validation and server errors are written for developers, not for this page.
  if (!code || code === "INTERNAL_SERVER_ERROR" || (code === "BAD_REQUEST" && body.error?.message?.startsWith("["))) {
    throw new Error("Something went wrong. Nothing was changed. Try again.");
  }
  throw new Error(body.error?.message ?? "Something went wrong. Try again.");
}

export const messageOf = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";
