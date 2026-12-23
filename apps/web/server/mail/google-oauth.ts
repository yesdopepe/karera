import { z } from "zod";

import type { HttpFetch } from "./gmail";
import { MailUnavailableError } from "./provider";

const tokenUrl = "https://oauth2.googleapis.com/token";
const revokeUrl = "https://oauth2.googleapis.com/revoke";
const timeoutMs = 10_000;

const tokenSchema = z.object({
  access_token: z.string().min(1).max(8_192).regex(/^[A-Za-z0-9._~+/-]+=*$/),
  expires_in: z.number().int().positive().max(86_400),
  scope: z.string().max(4_000).optional(),
  refresh_token: z.string().min(1).max(4_096).optional(),
});

function form(values: Record<string, string>): RequestInit {
  return {
    method: "POST", redirect: "error", body: new URLSearchParams(values).toString(),
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(timeoutMs),
  };
}

export async function refreshGoogleToken(client: { clientId: string; clientSecret: string }, refreshToken: string, http: HttpFetch = fetch) {
  let response: Response;
  try {
    response = await http(tokenUrl, form({
      grant_type: "refresh_token", refresh_token: refreshToken, client_id: client.clientId, client_secret: client.clientSecret,
    }));
  } catch {
    throw new MailUnavailableError("temporary");
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (response.status === 200) {
    const token = tokenSchema.safeParse(body);
    if (!token.success) throw new MailUnavailableError("temporary");
    return {
      accessToken: token.data.access_token, refreshToken: token.data.refresh_token,
      expiresAt: new Date(Date.now() + token.data.expires_in * 1000),
      scopes: token.data.scope?.split(" ").filter(Boolean),
    };
  }
  // The person removed access, or Google expired the permission.
  const error = z.object({ error: z.string() }).safeParse(body);
  if (response.status === 400 && error.success && error.data.error === "invalid_grant") throw new MailUnavailableError("reconnect");
  throw new MailUnavailableError("temporary");
}

/** True when Google confirms that the permission no longer exists. */
export async function revokeGoogleToken(token: string, http: HttpFetch = fetch): Promise<boolean> {
  try {
    const response = await http(revokeUrl, form({ token }));
    if (response.status === 200) return true;
    const body = z.object({ error: z.string() }).safeParse(await response.json().catch(() => undefined));
    return response.status === 400 && body.success && body.data.error === "invalid_token";
  } catch {
    return false;
  }
}
