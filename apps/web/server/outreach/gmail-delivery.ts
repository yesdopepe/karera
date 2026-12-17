import { z } from "zod";

import { createGmailTestClient, type GmailTestTransport } from "./gmail-test-client";

const grantSchema = z.object({
  ownerId: z.string().min(1).max(128),
  senderMailbox: z.string(),
  grantedScopes: z.array(z.string()),
  accessToken: z.string().regex(/^[A-Za-z0-9._~+/-]+=*$/),
}).strict();

type DeliveryPolicy = {
  mode: "controlled-test";
  senderMailbox: string;
  allowedRecipient: string;
  timeoutMs?: number;
};

type HttpPost = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "json">>;

/**
 * Construct only after a durable claim, with server-verified grant metadata
 * and an HTTP implementation that honors abort and never retries. No ambient
 * credentials, token refresh, or default network implementation.
 */
export function createGmailDeliveryClient(
  policy: DeliveryPolicy,
  grant: z.input<typeof grantSchema>,
  post: HttpPost,
  clock?: () => Date,
) {
  const verified = grantSchema.safeParse(grant);
  if (!verified.success || verified.data.senderMailbox !== policy.senderMailbox) {
    throw new Error("Invalid controlled-test Gmail grant.");
  }
  const { accessToken, ownerId, grantedScopes } = verified.data;

  // Only the guarded client can supply the endpoint and approved MIME body.
  const transport: GmailTestTransport = async ({ url, headers, ...request }) => {
    const response = await post(url, {
      ...request,
      credentials: "omit",
      headers: { ...headers, Authorization: `Bearer ${accessToken}` },
    });
    // Only these statuses need JSON for the client's outcome classifier.
    let body: unknown;
    if (response.status === 200 || response.status === 403) {
      try {
        body = await response.json();
      } catch {
        // Missing or malformed provider evidence stays unconfirmed.
        body = undefined;
      }
    }
    return { status: response.status, body };
  };

  return createGmailTestClient({ ...policy, senderMailbox: verified.data.senderMailbox, ownerId, grantedScopes }, transport, clock);
}
