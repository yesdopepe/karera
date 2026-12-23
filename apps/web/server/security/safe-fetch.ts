import { createHash } from "node:crypto";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

/**
 * The only way to read a URL that a user, a model or a web page supplied.
 * HTTPS on port 443 only. Every address a name resolves to must be public, and
 * the socket connects to the address that was checked, so DNS rebinding cannot
 * swap it. Each redirect repeats every check.
 */
export type SafeFetchErrorCode =
  | "blocked_url" | "blocked_address" | "dns_failed" | "timeout" | "too_large"
  | "too_many_redirects" | "unsupported_type" | "http_error" | "network_error";

export class SafeFetchError extends Error {
  constructor(readonly code: SafeFetchErrorCode, readonly status?: number) {
    super("Outbound read failed: " + code);
    this.name = "SafeFetchError";
  }
}

export type SafeDocument = {
  url: string; status: number; contentType: string; text: string; sha256: string; fetchedAt: string;
};

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Only global unicast (2000::/3) is reachable, minus ranges that embed or
// tunnel an IPv4 address and documentation space.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
  return false;
}

export function checkPublicUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new SafeFetchError("blocked_url"); }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.port || value.length > 2_048) {
    throw new SafeFetchError("blocked_url");
  }
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new SafeFetchError("blocked_address");
  } else if (!host.includes(".") || /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion|arpa)$/.test(host)) {
    throw new SafeFetchError("blocked_url");
  }
  url.hash = "";
  return url;
}

type Resolve = (host: string) => Promise<LookupAddress[]>;
const systemResolve: Resolve = (host) => new Promise((resolve, reject) => {
  dnsLookup(host, { all: true, verbatim: true }, (error, addresses) => error ? reject(error) : resolve(addresses));
});

export type SafeFetchOptions = {
  maxBytes?: number; timeoutMs?: number; maxRedirects?: number; contentTypes?: RegExp;
  /** Return false to refuse a host, for example one that left the company domain. */
  allowHost?: (host: string) => boolean;
};
type Hop = { status: number; location?: string; contentType: string; bytes: Buffer };
export type SafeTransport = (url: URL, addresses: LookupAddress[], limits: { maxBytes: number; signal: AbortSignal }) => Promise<Hop>;

const httpsTransport: SafeTransport = (url, addresses, { maxBytes, signal }) => new Promise((resolve, reject) => {
  const request = httpsRequest(url, {
    method: "GET", signal, agent: false,
    // Connect to a checked address. Never resolve the name a second time.
    lookup: (_host, options, callback) => {
      if (options.all) callback(null, addresses);
      else callback(null, addresses[0]!.address, addresses[0]!.family);
    },
    headers: {
      Accept: "text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8",
      "Accept-Encoding": "gzip, br, deflate", "Accept-Language": "en,tr;q=0.8",
      "User-Agent": "Mozilla/5.0 (compatible; KareraBot/1.0)",
    },
  }, (response) => {
    const status = response.statusCode ?? 0;
    const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
    if (status >= 300 && status < 400) {
      response.destroy();
      resolve({ status, location: response.headers.location, contentType, bytes: Buffer.alloc(0) });
      return;
    }
    const encoding = String(response.headers["content-encoding"] ?? "").toLowerCase();
    const decoder = encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress()
      : encoding === "deflate" ? createInflate() : null;
    const stream = decoder ? response.pipe(decoder) : response;
    const chunks: Buffer[] = [];
    let size = 0;
    const fail = (error: Error) => { response.destroy(); decoder?.destroy(); reject(error); };
    response.on("error", fail);
    stream.on("error", fail);
    // Count decoded bytes, so a small compressed body cannot expand without limit.
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) fail(new SafeFetchError("too_large"));
      else chunks.push(chunk);
    });
    stream.on("end", () => resolve({ status, contentType, bytes: Buffer.concat(chunks) }));
  });
  request.on("error", reject);
  request.end();
});

export function createSafeFetch({ resolve = systemResolve, transport = httpsTransport }: { resolve?: Resolve; transport?: SafeTransport } = {}) {
  return async function safeFetch(value: string, options: SafeFetchOptions = {}): Promise<SafeDocument> {
    const { maxBytes = 2_000_000, timeoutMs = 10_000, maxRedirects = 4, allowHost,
      contentTypes = /^(?:text\/(?:html|plain)|application\/(?:xhtml\+xml|json))\b/ } = options;
    // One deadline covers DNS, every redirect and the body.
    const signal = AbortSignal.timeout(timeoutMs);
    let url = checkPublicUrl(value);
    try {
      for (let hop = 0; ; hop += 1) {
        const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
        if (allowHost && !allowHost(host)) throw new SafeFetchError("blocked_url");
        const literal = isIP(host);
        const addresses = literal ? [{ address: host, family: literal }] : await Promise.race([
          resolve(host).catch(() => { throw new SafeFetchError("dns_failed"); }),
          new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new SafeFetchError("timeout")), { once: true })),
        ]);
        if (!addresses.length) throw new SafeFetchError("dns_failed");
        if (!addresses.every(({ address }) => isPublicAddress(address))) throw new SafeFetchError("blocked_address");
        const result = await transport(url, addresses, { maxBytes, signal });
        if (result.status >= 300 && result.status < 400) {
          if (!result.location) throw new SafeFetchError("http_error", result.status);
          if (hop >= maxRedirects) throw new SafeFetchError("too_many_redirects");
          url = checkPublicUrl(new URL(result.location, url).href);
          continue;
        }
        if (result.status !== 200) throw new SafeFetchError("http_error", result.status);
        if (!contentTypes.test(result.contentType)) throw new SafeFetchError("unsupported_type");
        return {
          url: url.href, status: result.status, contentType: result.contentType,
          text: result.bytes.toString("utf8"), sha256: createHash("sha256").update(result.bytes).digest("hex"),
          fetchedAt: new Date().toISOString(),
        };
      }
    } catch (error) {
      if (error instanceof SafeFetchError) throw error;
      throw new SafeFetchError(signal.aborted ? "timeout" : "network_error");
    }
  };
}

export const safeFetch = createSafeFetch();
export type SafeFetch = ReturnType<typeof createSafeFetch>;
