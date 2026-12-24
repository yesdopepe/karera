import { and, desc, eq, gt } from "drizzle-orm";

import type { Database } from "../db/client";
import { auditEvents, session } from "../db/schema";

/** "Chrome on Windows", or as much of it as the browser said. */
export function deviceName(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const browser = /\bEdgA?\//.test(userAgent) ? "Edge" : /\bOPR\//.test(userAgent) ? "Opera" : /\b(?:Firefox|FxiOS)\//.test(userAgent) ? "Firefox"
    : /\b(?:Chrome|CriOS)\//.test(userAgent) ? "Chrome" : /\bSafari\//.test(userAgent) ? "Safari" : null;
  const system = /iPhone/.test(userAgent) ? "iPhone" : /iPad/.test(userAgent) ? "iPad" : /Android/.test(userAgent) ? "Android"
    : /Windows/.test(userAgent) ? "Windows" : /Mac OS X/.test(userAgent) ? "Mac" : /Linux/.test(userAgent) ? "Linux" : null;
  return browser && system ? `${browser} on ${system}` : browser ?? system ?? "Unknown device";
}

/** Never includes the session key itself, only an id that is useless without a session. */
export async function listSessions(db: Pick<Database, "select">, userId: string, currentId: string) {
  const rows = await db.select({
    id: session.id, userAgent: session.userAgent, createdAt: session.createdAt, updatedAt: session.updatedAt, expiresAt: session.expiresAt,
  }).from(session).where(and(eq(session.userId, userId), gt(session.expiresAt, new Date()))).orderBy(desc(session.updatedAt), desc(session.id)).limit(50);
  return rows.map((row) => ({
    id: row.id, current: row.id === currentId, device: deviceName(row.userAgent),
    signedInAt: row.createdAt.toISOString(), lastUsedAt: row.updatedAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
  })).sort((a, b) => Number(b.current) - Number(a.current));
}

export function endSession(db: Pick<Database, "transaction">, userId: string, sessionId: string, requestId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const ended = await tx.delete(session).where(and(eq(session.id, sessionId), eq(session.userId, userId))).returning({ id: session.id });
    if (!ended.length) return false;
    await tx.insert(auditEvents).values({ userId, requestId, eventType: "account.session_ended", outcome: "success" });
    return true;
  });
}
