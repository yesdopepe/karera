import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import { createTRPCContext } from "@/server/trpc/context";
import { appRouter } from "@/server/trpc/routers/_app";

export const runtime = "nodejs";

function handler(req: Request) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: () => createTRPCContext({ headers: req.headers }),
    onError({ error, path, ctx }) {
      console.error(JSON.stringify({
        event: "trpc_error",
        requestId: ctx?.requestId,
        path,
        code: error.code,
        errorName: error.name,
      }));
    },
  });
}

export { handler as GET, handler as POST };
