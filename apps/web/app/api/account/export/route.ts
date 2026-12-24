import { exportStream } from "@/server/account/export";
import { auth } from "@/server/auth";
import { db } from "@/server/db/client";
import { auditEvents } from "@/server/db/schema";
import { claimUsage } from "@/server/llm/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const refuse = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  // Another site may link here, but must not start a download of private data.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse("Start the download from Karera's settings.", 403);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return refuse("Sign in to download your data.", 401);
  if (!await claimUsage(db, session.user.id, { purpose: "account-export", limit: 5, windowSeconds: 3_600 })) {
    return refuse("You downloaded your data several times in the last hour. Try again later.", 429);
  }
  await db.insert(auditEvents).values({ userId: session.user.id, eventType: "account.exported", outcome: "success" });
  return new Response(exportStream(session.user.id), { headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename="karera-data-${new Date().toISOString().slice(0, 10)}.json"`,
  } });
}
