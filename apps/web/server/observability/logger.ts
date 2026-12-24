/**
 * Structured logs with masking. Values are masked by key and by shape, so a
 * token or address is hidden even when it arrives inside an error message.
 * Prefer ids, counts and closed labels; do not log bodies or profile data.
 */
type Level = "info" | "warn" | "error";
type Sink = (level: Level, line: string) => void;

const secretKey = /token|secret|password|authorization|cookie|api[-_]?key|credential|refresh|session/i;
const privateKey = /e-?mail|recipient|phone|address|^name$|first_?name|last_?name|subject|^body$|answer|resume|^cv$|payload|content/i;
const patterns: [RegExp, string][] = [
  // Database errors repeat every value of the query: names, answers, whole emails.
  [/(Failed query:[\s\S]*?)\nparams:[\s\S]*/g, "$1 [values removed]"],
  [/\b(?:postgres(?:ql)?|https?):\/\/[^\s/@:]+:[^\s/@]+@/gi, "[credentials]@"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [secret]"],
  [/\bya29\.[A-Za-z0-9._-]+|\b1\/\/[A-Za-z0-9_-]{20,}|\bGOCSPX-[A-Za-z0-9_-]+|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[secret]"],
  [/\b(?:tgp_v1_|sk-)[A-Za-z0-9_-]{12,}/g, "[secret]"],
  [/[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi, "[email]"],
  [/(?<![\w-])\+?\d(?:[ ().-]?\d){9,14}(?![\w-])/g, "[phone]"],
];

export function maskText(value: string): string {
  return patterns.reduce((text, [pattern, label]) => text.replace(pattern, label), value).slice(0, 2_000);
}

export function mask(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return maskText(value);
  if (value === null || typeof value === "number" || typeof value === "boolean" || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    const code = (value as { code?: unknown }).code;
    return { name: value.name, message: maskText(value.message), ...(typeof code === "string" ? { code } : {}) };
  }
  if (depth >= 4) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => mask(item, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).slice(0, 40).map(([key, item]) => [
      key, secretKey.test(key) ? "[secret]" : privateKey.test(key) ? "[private]" : mask(item, depth + 1),
    ]));
  }
  return "[" + typeof value + "]";
}

const consoleSink: Sink = (level, line) => {
  // The one permitted console call: everything reaching it is masked.
  // eslint-disable-next-line no-console
  console[level](line);
};

export function createLogger(service: string, sink: Sink = consoleSink) {
  const write = (level: Level) => (event: string, fields: Record<string, unknown> = {}) =>
    sink(level, JSON.stringify({ ...(mask(fields) as object), at: new Date().toISOString(), level, service, event }));
  return { info: write("info"), warn: write("warn"), error: write("error") };
}

export type Logger = ReturnType<typeof createLogger>;
export const logger = createLogger("karera-web");
