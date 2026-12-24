import { sql } from "drizzle-orm";

import { db } from "@/server/db/client";

export const runtime = "nodejs";

export async function GET() {
  try {
    const result = await db.execute<{ ready: boolean }>(sql`select
      to_regclass('public."user"') is not null and
      to_regclass('public."rateLimit"') is not null and
      to_regclass('public.conversation_waits') is not null and
      to_regclass('karera_agent.checkpoint_writes') is not null as ready`);
    if (result.rows[0]?.ready !== true) throw new Error("Database has pending migrations");

    return Response.json({
      status: "ready",
      database: "ready",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return Response.json(
      {
        status: "not_ready",
        database: "unavailable",
        timestamp: new Date().toISOString(),
      },
      { status: 503 },
    );
  }
}
