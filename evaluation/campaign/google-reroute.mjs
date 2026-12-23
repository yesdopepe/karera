// Preloaded into Karera's own processes (node --import). It sends their calls to
// Google to the local stand-in and refuses every other outside address, so the
// product code runs unchanged and nothing can reach a real mailbox.
const target = new URL(process.env.KARERA_EVAL_GOOGLE_ORIGIN ?? "");
if (target.hostname !== "127.0.0.1") throw new Error("KARERA_EVAL_GOOGLE_ORIGIN must be on 127.0.0.1");

const google = new Set(["gmail.googleapis.com", "oauth2.googleapis.com"]);
const local = new Set(["127.0.0.1", "localhost", "[::1]"]);
const realFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (local.has(url.hostname)) return realFetch(input, init);
  if (!google.has(url.hostname)) return Promise.reject(new TypeError("Blocked outside address during evaluation: " + url.hostname));
  const next = new URL(url.pathname + url.search, target);
  return realFetch(input instanceof Request ? new Request(next, input) : next, init);
};
