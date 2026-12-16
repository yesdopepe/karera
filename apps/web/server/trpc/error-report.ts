import type { TRPC_ERROR_CODE_KEY } from "@trpc/server/rpc";

// Report only closed diagnostic labels. The adapter path is a request value
// until it matches a procedure registered by this server.
export function trpcErrorReport(
  procedures: ReadonlySet<string>,
  input: { code: TRPC_ERROR_CODE_KEY; path?: string; requestId?: string },
) {
  return {
    event: "trpc_error",
    requestId: input.requestId ?? null,
    path: input.path && procedures.has(input.path) ? input.path : null,
    code: input.code,
  };
}
