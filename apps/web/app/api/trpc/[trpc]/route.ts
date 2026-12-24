import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import { createTRPCContext } from "@/server/trpc/context";
import { reportTrpcError } from "@/server/trpc/report";
import { appRouter } from "@/server/trpc/routers/_app";

export const runtime = "nodejs";

// proxy.ts has already checked the origin and the size of every change.
function handler(req: Request) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    // One call per request, so one request cannot use up many limits at once.
    allowBatching: false,
    createContext: () => createTRPCContext({ headers: req.headers }),
    onError: reportTrpcError,
    responseMeta: () => ({ headers: { "Cache-Control": "private, no-store" } }),
  });
}

export { handler as GET, handler as POST };
