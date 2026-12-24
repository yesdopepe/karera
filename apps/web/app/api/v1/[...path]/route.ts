import { createOpenApiFetchHandler } from "trpc-to-openapi";

import { createTRPCContext } from "@/server/trpc/context";
import { reportTrpcError } from "@/server/trpc/report";
import { appRouter } from "@/server/trpc/routers/_app";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function handler(request: Request) {
  return createOpenApiFetchHandler({
    endpoint: "/api/v1", req: request, router: appRouter, maxBodySize: 16_384,
    createContext: () => createTRPCContext({ headers: request.headers }),
    onError: reportTrpcError,
    responseMeta: () => ({ headers: { "Cache-Control": "private, no-store" } }),
  });
}

export { handler as GET, handler as DELETE };
