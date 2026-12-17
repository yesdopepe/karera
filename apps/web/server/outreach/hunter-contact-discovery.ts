import { isIP } from "node:net";

const endpoint = "https://api.hunter.io/v2/domain-search";
const maxResults = 10; // One free-plan-compatible page; never paginate or retry.
const maxSources = 20;
const maxBodyBytes = 128 * 1024;
const deadlineMs = 3_000;
const publicDomainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const nonPublicTld = new Set(["localhost", "local", "internal", "lan", "test", "invalid", "example", "onion", "home", "corp"]);
const controlCharacter = /[\p{Cc}\p{Cf}]/u;

export type HunterContactCandidate = {
  kind: "mailbox";
  provider: "hunter";
  domain: string;
  email: string;
  name: string;
  position: string;
  sourceUrl: string;
  provenance: "provider-reported-public";
  confidence: number | null;
  verification: "unverified";
  canSend: false;
};

export type HunterContactSearchResult =
  | { state: "available"; candidates: readonly HunterContactCandidate[] }
  | { state: "disabled" }
  | { state: "blocked"; reason: "invalid-domain" | "not-allowlisted" | "not-confirmed" }
  | { state: "unavailable"; reason: "timeout" | "invalid-response" | "provider-auth" | "provider-limited" | "provider-unavailable" };

type Options = {
  apiKey: string | undefined;
  allowedDomains: string | undefined;
  /** Close over the authenticated owner and server-checked domain confirmation.
   * Never take the return value from client JSON, an LLM, or provider content. */
  authorizeDomain: (domain: string, signal: AbortSignal) => boolean | Promise<boolean>;
  request?: typeof fetch;
};

function normalizeDomain(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 253 || /[^A-Za-z0-9.-]/u.test(value)) return null;
  const domain = value.toLowerCase();
  const labels = domain.split(".");
  const tld = labels[labels.length - 1];
  return labels.length >= 2 && labels.every((label) => publicDomainLabel.test(label)) &&
    /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/u.test(tld) && !nonPublicTld.has(tld) && !isIP(domain)
    ? domain : null;
}

function configuredDomains(value: string | undefined): ReadonlySet<string> | null {
  if (!value || value.length > 4096) return null;
  const domains = value.split(",").map((item) => normalizeDomain(item.trim()));
  if (domains.some((domain) => domain === null)) return null;
  return new Set(domains as string[]);
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function shortText(value: unknown, limit: number) {
  if (typeof value !== "string" || value.length > limit || controlCharacter.test(value)) return null;
  return value.trim() || null;
}

function contactEmail(value: unknown, domain: string) {
  if (typeof value !== "string" || value.length > 254) return null;
  const at = value.lastIndexOf("@");
  const local = value.slice(0, at);
  if (at < 1 || value.slice(at + 1).toLowerCase() !== domain || local.length > 64 ||
      /[^A-Za-z0-9!#$%&'*+\/=?^_`{|}~.-]/u.test(local) ||
      local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  return local + "@" + domain;
}

function sourceUrl(value: unknown, domain: string) {
  const source = object(value);
  if (!source || source.still_on_page !== true || typeof source.uri !== "string" ||
      source.uri.length > 2048 || controlCharacter.test(source.uri) ||
      !source.uri.startsWith("https://") || /[\\\s?#]/u.test(source.uri)) return null;
  try {
    const url = new URL(source.uri);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        normalizeDomain(source.domain) !== host || (host !== domain && !host.endsWith("." + domain))) return null;
    return url.href;
  } catch {
    return null;
  }
}

function contacts(payload: unknown, domain: string): HunterContactSearchResult {
  const envelope = object(payload);
  const data = object(envelope?.data);
  if (!data || envelope?.errors !== undefined || !Array.isArray(data.emails) || data.emails.length > maxResults)
    return { state: "unavailable", reason: "invalid-response" };
  // Hunter documents a null-domain empty response for unsupported domains.
  if (data.domain === null && data.emails.length === 0) return { state: "available", candidates: [] };
  if (normalizeDomain(data.domain) !== domain || typeof data.disposable !== "boolean" || typeof data.webmail !== "boolean")
    return { state: "unavailable", reason: "invalid-response" };
  if (data.disposable || data.webmail) return { state: "available", candidates: [] };

  const candidates: HunterContactCandidate[] = [];
  const seen = new Set<string>();
  for (const row of data.emails) {
    const entry = object(row);
    if (entry?.type !== "personal" || entry.provenance !== "found" || !Array.isArray(entry.sources)) continue;
    const email = contactEmail(entry.value, domain);
    const first = shortText(entry.first_name, 80);
    const last = shortText(entry.last_name, 80);
    const position = shortText(entry.position, 160);
    if (!email || !first || !last || !position || seen.has(email.toLowerCase())) continue;

    // Hunter reports this evidence; we neither fetch nor treat it as contact consent.
    const source = entry.sources.slice(0, maxSources).map((candidate) => sourceUrl(candidate, domain)).find(Boolean);
    if (!source) continue;
    const confidence = entry.confidence;
    seen.add(email.toLowerCase());
    candidates.push({
      kind: "mailbox", provider: "hunter", domain, email,
      name: first + " " + last, position, sourceUrl: source,
      provenance: "provider-reported-public",
      confidence: typeof confidence === "number" && Number.isInteger(confidence) && confidence >= 0 && confidence <= 100 ? confidence : null,
      verification: "unverified", canSend: false,
    });
  }
  return { state: "available", candidates };
}

function discard(response: Response) {
  void response.body?.cancel().catch(() => {});
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  const length = response.headers.get("content-length");
  if (mime !== "application/json" || !response.body || (length !== null && (!/^\d+$/u.test(length) || Number(length) > maxBodyBytes))) {
    discard(response);
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBodyBytes) return null;
      chunks.push(part.value);
    }
    signal.throwIfAborted();
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, total)));
  } catch {
    return null;
  } finally {
    cancel();
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

/** Server-only, unwired, read-only lookup. No route, storage, model, or send access. */
export function createHunterContactDiscovery({ apiKey, allowedDomains, authorizeDomain, request = fetch }: Options) {
  const allowlist = configuredDomains(allowedDomains);
  // A nonempty visible-ASCII token prevents surprises when creating the header.
  const key = typeof apiKey === "string" && apiKey.length >= 1 && apiKey.length <= 512 && !/[^\x21-\x7e]/u.test(apiKey) ? apiKey : null;
  return {
    async search(input: unknown): Promise<HunterContactSearchResult> {
      if (!key || !allowlist) return { state: "disabled" };
      const domain = normalizeDomain(input);
      if (!domain) return { state: "blocked", reason: "invalid-domain" };
      if (!allowlist.has(domain)) return { state: "blocked", reason: "not-allowlisted" };

      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<HunterContactSearchResult>((resolve) => {
        timer = setTimeout(() => {
          resolve({ state: "unavailable", reason: "timeout" });
          controller.abort();
        }, deadlineMs);
      });
      const run = async (): Promise<HunterContactSearchResult> => {
        let confirmed = false;
        try { confirmed = await authorizeDomain(domain, controller.signal) === true; }
        catch { /* A broken confirmation path fails closed. */ }
        if (!confirmed || controller.signal.aborted) return { state: "blocked", reason: "not-confirmed" };

        const url = new URL(endpoint);
        url.searchParams.set("domain", domain);
        url.searchParams.set("type", "personal");
        url.searchParams.set("provenance", "found");
        url.searchParams.set("required_field", "full_name,position");
        url.searchParams.set("limit", String(maxResults));
        try {
          const response = await request(url.href, {
            method: "GET", redirect: "error", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
            headers: { Accept: "application/json", "X-API-KEY": key }, signal: controller.signal,
          });
          if (controller.signal.aborted || response.redirected || (response.url !== "" && response.url !== url.href)) {
            discard(response);
            return { state: "unavailable", reason: "invalid-response" };
          }
          if (response.status !== 200) {
            discard(response);
            return { state: "unavailable", reason: response.status === 401 || response.status === 403
              ? "provider-auth" : response.status === 429 ? "provider-limited" : "provider-unavailable" };
          }
          return contacts(await readJson(response, controller.signal), domain);
        } catch {
          return { state: "unavailable", reason: "provider-unavailable" };
        }
      };
      try {
        return await Promise.race([run(), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
