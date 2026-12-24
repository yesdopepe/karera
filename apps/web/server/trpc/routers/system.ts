import { sql } from "drizzle-orm";

import { healthOutput, restMeta } from "../../api/rest";
import { publicProcedure, router } from "../init";

export const systemRouter = router({
  ping: publicProcedure
    .meta(restMeta("GET", "/health", "Service", "Check the service", "Answers without a session and without the database."))
    .output(healthOutput).query(({ ctx }) => ({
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
