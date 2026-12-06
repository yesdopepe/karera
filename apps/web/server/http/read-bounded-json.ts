export async function readBoundedJson(request: Request, maxBodyBytes: number): Promise<{ value: unknown } | "too-large" | "invalid"> {
  const advertisedLength = Number(request.headers.get("content-length"));
  if (advertisedLength > maxBodyBytes) return "too-large";
  const reader = request.body?.getReader();
  if (!reader) return "invalid";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel().catch(() => undefined);
        return "too-large";
      }
      text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();
    return { value: JSON.parse(text) };
  } catch {
    await reader.cancel().catch(() => undefined);
    return "invalid";
  } finally {
    reader.releaseLock();
  }
}

