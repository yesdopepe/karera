/** Counts the model calls that go through the product's own client. */
export function countUsage() {
  const usage: Record<string, { calls: number; prompt: number; completion: number }> = {};
  const counted: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    const body = await response.clone().json().catch(() => null) as { usage?: { prompt_tokens: number; completion_tokens: number } } | null;
    const { model = "unknown" } = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { model?: string };
    const total = usage[model] ??= { calls: 0, prompt: 0, completion: 0 };
    total.calls += 1;
    total.prompt += body?.usage?.prompt_tokens ?? 0;
    total.completion += body?.usage?.completion_tokens ?? 0;
    return response;
  };
  return { counted, usage };
}
