// Preloaded into Karera's own processes (node --import). It sends calls for the
// model to the local stand-in, so the product runs unchanged and spends nothing.
const target = new URL(process.env.KARERA_E2E_MODEL_ORIGIN ?? "");
if (target.hostname !== "127.0.0.1") throw new Error("KARERA_E2E_MODEL_ORIGIN must be on 127.0.0.1");

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "api.together.ai") return realFetch(input, init);
  return realFetch(new URL(url.pathname, target), init);
};
