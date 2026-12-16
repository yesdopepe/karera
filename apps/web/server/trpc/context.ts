import { randomUUID } from "node:crypto";

import { auth } from "@/server/auth";
import { db } from "@/server/db/client";

export async function createTRPCContext(options: { headers: Headers }) {
  // No ingress is configured to attest client-provided correlation headers.
  const requestId: string = randomUUID();
  const session = await auth.api.getSession({ headers: options.headers });

  return {
    db,
    requestId,
    session,
  };
}

export type TRPCContext = Awaited<ReturnType<typeof createTRPCContext>>;
