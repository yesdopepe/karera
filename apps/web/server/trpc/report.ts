import type { TRPCError } from "@trpc/server";

import { logger } from "../observability/logger";
import type { TRPCContext } from "./context";
import { trpcErrorReport } from "./error-report";
import { appRouter } from "./routers/_app";

const procedures = new Set(Object.keys(appRouter._def.procedures));

/** One log line per failed call: closed labels only, never what was sent. */
export function reportTrpcError({ error, path, ctx }: { error: TRPCError; path?: string; ctx?: TRPCContext }) {
  const { event, ...report } = trpcErrorReport(procedures, { requestId: ctx?.requestId, path, code: error.code });
  logger.error(event, report);
}
