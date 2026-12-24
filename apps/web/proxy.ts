import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { getAuthRuntimeConfig } from "@/server/auth/config";
import { contentSecurityPolicy, refuseRequest, securityHeaders } from "@/server/security/http-policy";

/** Runs before every page, server action and API route. */
export function proxy(request: NextRequest) {
  const { baseURL, trustedOrigins } = getAuthRuntimeConfig();
  const https = baseURL.startsWith("https:");
  const { pathname } = request.nextUrl;
  const headers = securityHeaders(https);

  const refused = refuseRequest({ method: request.method, headers: request.headers, pathname }, trustedOrigins);
  if (refused) return NextResponse.json({ error: refused.error }, { status: refused.status, headers: { ...headers, "Cache-Control": "no-store" } });

  if (pathname.startsWith("/api/")) return NextResponse.next({ headers });

  const nonce = randomBytes(16).toString("base64");
  const policy = contentSecurityPolicy({ nonce, development: process.env.NODE_ENV === "development", https });
  // Next.js reads the nonce from the request and adds it to its own scripts.
  const forwarded = new Headers(request.headers);
  forwarded.set("x-nonce", nonce);
  forwarded.set("Content-Security-Policy", policy);
  return NextResponse.next({ request: { headers: forwarded }, headers: { ...headers, "Content-Security-Policy": policy } });
}

// Built files have fixed headers in next.config.ts.
export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
