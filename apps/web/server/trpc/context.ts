import { randomUUID } from "node:crypto";

import { auth } from "@/server/auth";
import { db } from "@/server/db/client";

function getRequestId(headers: Headers): string {
  const supplied = headers.get("x-request-id")?.trim();

  if (supplied && /^[A-Za-z0-9._:-]{1,128}$/.test(supplied)) {
    return supplied;
  }

  return randomUUID();
}

export async function createTRPCContext(options: { headers: Headers }) {
  const requestId = getRequestId(options.headers);
  const session = await auth.api.getSession({ headers: options.headers });

  return {
    db,
    requestId,
    session,
  };
}

export type TRPCContext = Awaited<ReturnType<typeof createTRPCContext>>;
