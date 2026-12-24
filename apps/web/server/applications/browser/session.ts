import { lookup } from "node:dns/promises";
import { chromium, type Browser, type BrowserContext, type Page, type Request, type Route } from "playwright";

import { isPublicAddress } from "../../security/safe-fetch";
import { openTunnel, type Tunnel } from "./tunnel";

/** What the browser may reach on behalf of one provider. Everything else fails to resolve. */
export type NetworkPolicy = {
  /** Pages and scripts. */
  hosts: readonly string[];
  /** Used only while sending an approved application, for example file storage. */
  uploadHosts: readonly string[];
  isSubmission: (url: URL, method: string) => boolean;
  /** Searches such as "city" that the form makes while an answer is typed. */
  isLookup: (url: URL) => boolean;
};

export type BrowserSettings = {
  /** Returns the checked address for a host, or null to refuse it. */
  resolve?: (host: string) => Promise<string | null>;
  /** Public key fingerprint of the local test server, whose certificate nobody else trusts. */
  trustedTestKey?: string;
  timeoutMs?: number;
};

const captchaHost = /(?:^|\.)(?:recaptcha\.net|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs\.com|funcaptcha\.com)$/;
export const isCaptchaUrl = (url: URL) => captchaHost.test(url.hostname)
  || (/(?:^|\.)(?:google|gstatic)\.com$/.test(url.hostname) && url.pathname.includes("/recaptcha/"));

/** Resolves once and connects only to that address, so the name cannot later point inside the network. */
export async function resolvePublic(host: string): Promise<string | null> {
  const addresses = await lookup(host, { all: true, verbatim: true }).catch(() => []);
  if (!addresses.length || !addresses.every(({ address }) => isPublicAddress(address))) return null;
  const chosen = addresses.find(({ family }) => family === 4) ?? addresses[0]!;
  return chosen.address;
}

/** "closed" lets nothing more leave, for when a visit is about to report that nothing was sent. */
export type Mode = "open" | "filling" | "submitting" | "closed";
export type SubmissionTrace = { sent: boolean; status: number | null; lost: boolean };

export class FormSession {
  mode: Mode = "open";
  captchaRequested = false;
  /** Requests that would have changed something and were stopped. */
  blockedWrites = 0;
  heldUploads = 0;
  /** The form's address sent the browser on to another site, usually the employer's own. */
  redirectedAway = false;
  readonly submission: SubmissionTrace = { sent: false, status: null, lost: false };

  constructor(readonly page: Page, private readonly policy: NetworkPolicy, private readonly tunnel: Tunnel) {}

  async route(route: Route, request: Request): Promise<void> {
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    if (this.mode === "filling" && method === "POST" && this.policy.uploadHosts.includes(url.hostname)) {
      // Before approval the CV stays here. The page gets a local "stored" reply, so the
      // picture shows the finished form, and nothing reaches the provider.
      this.heldUploads += 1;
      await route.fulfill({
        status: 201, contentType: "application/xml", body: "<PostResponse/>",
        headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": heldHeader, [heldHeader]: "1" },
      }).catch(() => undefined);
      return;
    }
    const allow = this.decide(url, method);
    await (allow ? route.continue() : route.abort("blockedbyclient")).catch(() => undefined);
  }

  private decide(url: URL, method: string): boolean {
    if (isCaptchaUrl(url)) { this.captchaRequested = true; return false; }
    if (url.protocol !== "https:" || url.port) return false;
    const { hosts, uploadHosts, isSubmission, isLookup } = this.policy;
    if (this.mode === "closed") return false;
    if (method === "GET" || method === "HEAD") {
      if (!hosts.includes(url.hostname)) return false;
      // Once answers are on the page, a GET could carry them away too.
      return this.mode !== "filling" || isLookup(url) || isStaticAsset(url);
    }
    if (this.mode === "submitting") {
      if (method === "POST" && uploadHosts.includes(url.hostname) && !this.submission.sent) return true;
      if (isSubmission(url, method) && !this.submission.sent) {
        // Counted before it leaves. A second try by the page never gets through.
        this.submission.sent = true;
        this.tunnel.holdRepeats(url.hostname);
        return true;
      }
    }
    this.blockedWrites += 1;
    return false;
  }

  observe(status: number, url: URL, method: string) {
    if (!this.submission.sent || !this.policy.isSubmission(url, method)) return;
    this.submission.status ??= status;
    // Answered, so the page may go on to the confirmation over a new connection.
    this.tunnel.release();
  }
}

const heldHeader = "x-karera-held";
/**
 * Runs inside the page. A reply made here reports no upload progress, and Greenhouse shows
 * the CV as attached only at 100%. Real uploads do not carry the header and are left alone.
 */
function finishHeldUploads(header: string) {
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    this.addEventListener("load", () => {
      if (this.getAllResponseHeaders().toLowerCase().includes(header)) this.upload.dispatchEvent(new ProgressEvent("progress", { lengthComputable: true, loaded: 1, total: 1 }));
    });
    send.call(this, body);
  };
}

const isStaticAsset = (url: URL) => /\.(?:js|css|woff2?|ttf|png|jpe?g|gif|svg|webp|ico|json)$/i.test(url.pathname) && !url.search;

export class BrowserError extends Error {
  constructor(readonly code: "unreachable" | "browser_unavailable" | "timeout") {
    super("Application browser failed: " + code);
    this.name = "BrowserError";
  }
}

// One browser at a time in this process, however many jobs are waiting.
let tail: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => undefined);
  return next;
}

async function launch(proxy: string, settings: BrowserSettings): Promise<{ browser: Browser; context: BrowserContext }> {
  // Local machines use the installed Chrome. The container image ships its own Chromium.
  const channel = process.env.KARERA_BROWSER_CHANNEL?.trim() || undefined;
  const browser = await chromium.launch({
    channel, headless: true, timeout: 30_000,
    // Everything goes through the tunnel, addresses on this machine included. The browser resolves no names itself.
    proxy: { server: proxy, bypass: "<-loopback>" },
    args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      ...(settings.trustedTestKey ? ["--ignore-certificate-errors-spki-list=" + settings.trustedTestKey] : [])],
  }).catch(() => { throw new BrowserError("browser_unavailable"); });
  try {
    const context = await browser.newContext({
      serviceWorkers: "block", acceptDownloads: false, permissions: [], locale: "en-US",
      viewport: { width: 1100, height: 900 },
    });
    return { browser, context };
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw error;
  }
}

/**
 * Runs one visit to a provider's site. The browser is closed on every path,
 * including a cancelled job and the overall time limit.
 */
export function withFormSession<T>(policy: NetworkPolicy, signal: AbortSignal, settings: BrowserSettings, work: (session: FormSession) => Promise<T>): Promise<T> {
  return exclusive(async () => {
    signal.throwIfAborted();
    const resolve = settings.resolve ?? resolvePublic;
    const addresses = new Map<string, string>();
    await Promise.all([...policy.hosts, ...policy.uploadHosts].map(async (host) => {
      const address = await resolve(host);
      if (address) addresses.set(host, address);
    }));
    const tunnel = await openTunnel(addresses);
    const { browser, context } = await launch(tunnel.url, settings).catch((error: unknown) => { tunnel.close(); throw error; });
    const limit = AbortSignal.any([signal, AbortSignal.timeout(settings.timeoutMs ?? 150_000)]);
    const stop = () => void browser.close().catch(() => undefined);
    limit.addEventListener("abort", stop, { once: true });
    try {
      // Compiled code can refer to this helper, which does not exist inside the page.
      await context.addInitScript({ content: "globalThis.__name ??= (value) => value;" });
      await context.addInitScript(finishHeldUploads, heldHeader);
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
      context.on("page", (other) => { if (other !== page) void other.close().catch(() => undefined); });
      const session = new FormSession(page, policy, tunnel);
      await context.route("**/*", (route, request) => session.route(route, request));
      await context.routeWebSocket(/.*/, (socket) => void socket.close());
      page.on("response", (response) => session.observe(response.status(), new URL(response.url()), response.request().method()));
      page.on("requestfailed", (request) => {
        if (session.submission.sent && policy.isSubmission(new URL(request.url()), request.method())) session.submission.lost = true;
        if (request.isNavigationRequest() && request.frame() === page.mainFrame() && request.redirectedFrom()) session.redirectedAway = true;
      });
      return await work(session);
    } catch (error) {
      if (limit.aborted) throw new BrowserError("timeout");
      throw error;
    } finally {
      limit.removeEventListener("abort", stop);
      await browser.close().catch(() => undefined);
      tunnel.close();
    }
  });
}
