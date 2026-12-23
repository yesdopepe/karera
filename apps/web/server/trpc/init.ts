import { initTRPC, TRPCError } from "@trpc/server";
import type { OpenApiMeta } from "trpc-to-openapi";

import { claimUsage } from "../llm/usage";
import type { TRPCContext } from "./context";
import { limitFor } from "./limits";

const t = initTRPC.context<TRPCContext>().meta<OpenApiMeta>().create({
  errorFormatter({ shape, ctx }) {
    const { stack: _stack, ...publicData } = shape.data;

    return {
      ...shape,
      message: publicData.code === "INTERNAL_SERVER_ERROR"
        ? "Internal server error"
        : shape.message,
      data: {
        ...publicData,
        requestId: ctx?.requestId,
      },
    };
  },
});

const requireAuthentication = t.middleware(async ({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Authentication required",
    });
  }

  return next({
    ctx: {
      ...ctx,
      session: ctx.session,
    },
  });
});

/** Counted per person and procedure, across every server process. */
const limitUsage = t.middleware(async ({ ctx, path, type, next }) => {
  const limit = limitFor(path, type);
  if (limit && ctx.session && !await claimUsage(ctx.db, ctx.session.user.id, { purpose: "trpc." + path, ...limit })) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "You are doing this very quickly. Wait a minute and try again." });
  }
  return next();
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(requireAuthentication).use(limitUsage);
export const createCallerFactory = t.createCallerFactory;
