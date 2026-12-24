/**
 * Rules every request and response follows, in one place: which site may ask
 * for a change, how large a request may be, and what a page may load.
 */
const megabyte = 1_048_576;
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/** Longest matching path wins. A handler may be stricter; none can be looser. */
const bodyLimits: readonly { path: string; bytes: number }[] = [
  { path: "/", bytes: megabyte },
  { path: "/api", bytes: megabyte },
  { path: "/api/auth", bytes: 16_384 },
  { path: "/account/application-preview/profile/resume/file", bytes: 3 * megabyte },
];

export function bodyLimit(pathname: string): number {
  return bodyLimits.filter(({ path }) => path === "/" || pathname === path || pathname.startsWith(path + "/"))
    .reduce((best, item) => item.path.length > best.path.length ? item : best).bytes;
}

export type Refusal = { status: 403 | 411 | 413; error: string };

/**
 * A browser names the page that sent a change in the Origin header, and a page
 * cannot forge it. Requests without one do not come from Karera's own pages.
 */
export function refuseRequest(request: { method: string; headers: Headers; pathname: string }, trustedOrigins: readonly string[]): Refusal | null {
  if (safeMethods.has(request.method.toUpperCase())) return null;
  const origin = request.headers.get("origin");
  if (!origin || !trustedOrigins.includes(origin)) return { status: 403, error: "This request did not come from Karera." };
  const length = request.headers.get("content-length");
  // Without a length the limit could only be found out by reading everything.
  if (length === null && request.headers.has("transfer-encoding")) return { status: 411, error: "The size of this request is missing." };
  if (length !== null && !(Number(length) <= bodyLimit(request.pathname))) return { status: 413, error: "This request is too large." };
  return null;
}

/**
 * Only scripts that carry this response's random number run, and scripts they
 * load themselves. Styles may be inline: React writes style attributes, dialogs
 * add a style element, and with no outside images, fonts or connections a style
 * cannot send anything away.
 */
export function contentSecurityPolicy({ nonce, development, https }: { nonce: string; development: boolean; https: boolean }): string {
  return [
    "default-src 'self'",
    // React's development build uses eval for its error overlay.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${development ? " ws:" : ""}`,
    // The CV reader runs in a worker that the bundler starts from a blob.
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** Sent with everything, API answers and files included. */
export function securityHeaders(https: boolean): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    ...(https ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}),
  };
}
