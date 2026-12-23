import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import { logger } from "@/server/observability/logger";
import { createTRPCContext } from "@/server/trpc/context";
import { trpcErrorReport } from "@/server/trpc/error-report";
import { appRouter } from "@/server/trpc/routers/_app";

export const runtime = "nodejs";

const procedures = new Set(Object.keys(appRouter._def.procedures));

function handler(req: Request) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: () => createTRPCContext({ headers: req.headers }),
    onError({ error, path, ctx }) {
      const { event, ...report } = trpcErrorReport(procedures, { requestId: ctx?.requestId, path, code: error.code });
      logger.error(event, report);
    },
  });
}

export { handler as GET, handler as POST };
