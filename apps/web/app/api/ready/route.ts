import { sql } from "drizzle-orm";

import { db } from "@/server/db/client";

export const runtime = "nodejs";

export async function GET() {
  try {
    await db.execute(sql`select 1 as ok`);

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
