import { z } from "zod";

import { readScreenshot } from "@/server/applications/store";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "no-referrer" };

/** The picture shows personal answers, so it is served only to its owner and never cached. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) return new Response(null, { status: 401, headers });
  const { id } = await params;
  const image = z.uuid().safeParse(id).success ? await readScreenshot(db, session.user.id, id) : null;
  if (!image) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(image), { headers: { ...headers, "Content-Type": "image/jpeg" } });
}
