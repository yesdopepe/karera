import { sql } from "drizzle-orm";

import { publicProcedure, router } from "../init";

export const systemRouter = router({
  ping: publicProcedure.query(({ ctx }) => ({
    ok: true,
    service: "karera-web",
    requestId: ctx.requestId,
    timestamp: new Date().toISOString(),
  })),

  readiness: publicProcedure.query(async ({ ctx }) => {
    await ctx.db.execute(sql`select 1 as ok`);

    return {
      ok: true,
      database: "ready",
      requestId: ctx.requestId,
    };
  }),
});
