import { and, desc, eq, ne } from "drizzle-orm";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";

import { auth } from "../auth";
import { getAuthRuntimeConfig } from "../auth/config";
import { audit, lockUserCampaigns, pauseActiveCampaigns } from "../campaigns/state";
import type { Database } from "../db/client";
import { account, gmailConnections } from "../db/schema";
import { createGmailMailbox, readGmailProfile, type HttpFetch } from "./gmail";
import { refreshGoogleToken, revokeGoogleToken } from "./google-oauth";
import { MailUnavailableError, type Mailbox, type MailProvider } from "./provider";
import { gmailScopes } from "./rules";

const refreshEarlyMs = 2 * 60_000;
type Account = typeof account.$inferSelect;

export type GmailStatus =
  | { state: "not_configured" | "not_connected" | "missing_permission" | "unavailable" }
  | { state: "connected" | "reconnect"; email: string };

const encryptionKey = async () => (await auth.$context).secretConfig;
const encrypt = async (data: string) => symmetricEncrypt({ key: await encryptionKey(), data });
async function decrypt(data: string) {
  try {
    return await symmetricDecrypt({ key: await encryptionKey(), data });
  } catch {
    // The server secret changed, so the stored permission is unreadable.
    throw new MailUnavailableError("reconnect");
  }
}

function hasGmailScopes(row: Account) {
  const scopes = new Set(row.scope?.split(/[\s,]+/));
  return scopes.has(gmailScopes.send) && scopes.has(gmailScopes.metadata);
}

/** Gmail for one user: the encrypted Better Auth account row plus what Karera reads with it. */
export function createGmailProvider(db: Database, http: HttpFetch = fetch) {
  const client = () => getAuthRuntimeConfig().google;

  async function accessToken(row: Account): Promise<string> {
    const google = client();
    if (!google) throw new MailUnavailableError("not_configured");
    if (row.accessToken && row.accessTokenExpiresAt && row.accessTokenExpiresAt.getTime() - Date.now() > refreshEarlyMs) {
      return decrypt(row.accessToken);
    }
    if (!row.refreshToken) throw new MailUnavailableError("reconnect");
    const fresh = await refreshGoogleToken(google, await decrypt(row.refreshToken), http);
    await db.update(account).set({
      accessToken: await encrypt(fresh.accessToken), accessTokenExpiresAt: fresh.expiresAt, updatedAt: new Date(),
      ...(fresh.refreshToken ? { refreshToken: await encrypt(fresh.refreshToken) } : {}),
      ...(fresh.scopes ? { scope: fresh.scopes.join(",") } : {}),
    }).where(and(eq(account.id, row.id), eq(account.refreshToken, row.refreshToken)));
    return fresh.accessToken;
  }

  async function connected(userId: string) {
    const [row] = await db.select({ connection: gmailConnections, account }).from(gmailConnections)
      .innerJoin(account, eq(account.id, gmailConnections.accountRowId)).where(eq(gmailConnections.userId, userId));
    return row;
  }

  async function markReconnect(userId: string) {
    await db.update(gmailConnections).set({ reconnectRequired: true, updatedAt: new Date() }).where(eq(gmailConnections.userId, userId));
    const row = await connected(userId);
    // Forget the old scopes, so linking again records exactly what Google grants.
    if (row) await db.update(account).set({ accessToken: null, accessTokenExpiresAt: null, scope: null }).where(eq(account.id, row.account.id));
  }

  /** Runs one call that needs a token, and remembers when Google says the permission is gone. */
  async function withToken<T>(userId: string, row: Account, use: (token: string) => Promise<T>): Promise<T> {
    try {
      return await use(await accessToken(row));
    } catch (error) {
      if (error instanceof MailUnavailableError && error.reason === "reconnect") await markReconnect(userId);
      throw error;
    }
  }

  async function open(userId: string): Promise<Mailbox> {
    if (!client()) throw new MailUnavailableError("not_configured");
    const row = await connected(userId);
    if (!row) throw new MailUnavailableError("not_connected");
    if (!hasGmailScopes(row.account)) throw new MailUnavailableError("reconnect");
    return withToken(userId, row.account, async (token) => createGmailMailbox({ address: row.connection.email, accessToken: token, http }));
  }

  /** Records the Gmail address after the person returns from Google. */
  async function status(userId: string): Promise<GmailStatus> {
    if (!client()) return { state: "not_configured" };
    const current = await connected(userId);
    if (current && !current.connection.reconnectRequired && hasGmailScopes(current.account)) {
      return { state: "connected", email: current.connection.email };
    }
    const linked = await db.select().from(account).where(and(eq(account.userId, userId), eq(account.providerId, "google"))).orderBy(desc(account.updatedAt));
    const usable = linked.find((row) => hasGmailScopes(row) && row.refreshToken);
    if (!usable) {
      if (current) return { state: "reconnect", email: current.connection.email };
      // A scope the person unticked at Google shows up here as a partial grant.
      return { state: linked.some((row) => row.scope?.includes("auth/gmail.")) ? "missing_permission" : "not_connected" };
    }
    try {
      const profile = await readGmailProfile(await accessToken(usable), http);
      const values = {
        accountRowId: usable.id, email: profile.address, reconnectRequired: false, updatedAt: new Date(),
        // Keep the position on a reconnect, so replies that arrived meanwhile are still found.
        historyId: current?.account.id === usable.id && current.connection.historyId ? current.connection.historyId : profile.cursor,
      };
      await db.insert(gmailConnections).values({ userId, ...values }).onConflictDoUpdate({ target: gmailConnections.userId, set: values });
      return { state: "connected", email: profile.address };
    } catch (error) {
      if (!(error instanceof MailUnavailableError)) throw error;
      if (error.reason === "reconnect") return { state: "missing_permission" };
      return { state: "unavailable" };
    }
  }

  /** Stops campaigns, revokes the permission at Google and deletes the tokens. */
  async function disconnect(userId: string, requestId?: string): Promise<{ revoked: boolean }> {
    const linked = (await db.select().from(account).where(and(eq(account.userId, userId), eq(account.providerId, "google"))))
      .filter((row) => row.scope?.includes("auth/gmail.") || row.refreshToken);
    const pinned = await connected(userId);
    const rows = pinned && !linked.some((row) => row.id === pinned.account.id) ? [...linked, pinned.account] : linked;
    await db.transaction(async (tx) => {
      await lockUserCampaigns(tx, userId);
      await pauseActiveCampaigns(tx, userId, "gmail_disconnected", new Date());
    });
    let revoked = true;
    for (const row of rows) {
      const stored = row.refreshToken ?? row.accessToken;
      if (!stored) continue;
      const token = await decrypt(stored).catch(() => null);
      if (!token || !await revokeGoogleToken(token, http)) revoked = false;
    }
    await db.transaction(async (tx) => {
      await tx.delete(gmailConnections).where(eq(gmailConnections.userId, userId));
      for (const row of rows) {
        const [other] = await tx.select({ id: account.id }).from(account).where(and(eq(account.userId, userId), ne(account.id, row.id))).limit(1);
        // Someone who signs in with Google keeps that, without any tokens.
        if (other) await tx.delete(account).where(eq(account.id, row.id));
        else {
          await tx.update(account).set({
            accessToken: null, refreshToken: null, idToken: null, scope: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null, updatedAt: new Date(),
          }).where(eq(account.id, row.id));
        }
      }
      await audit(tx, { userId, workflowId: null, requestId, type: "gmail.disconnected", metadata: { revokedAtGoogle: revoked } });
    });
    return { revoked };
  }

  /** Before an account is deleted: ends every permission Google gave Karera, including plain sign-in. */
  async function revokeAll(userId: string): Promise<"none" | "revoked" | "unconfirmed"> {
    const rows = await db.select().from(account).where(and(eq(account.userId, userId), eq(account.providerId, "google")));
    const stored = rows.flatMap((row) => row.refreshToken ?? row.accessToken ?? []);
    if (!stored.length) return "none";
    const results = await Promise.all(stored.map(async (value) => {
      const token = await decrypt(value).catch(() => null);
      return token !== null && await revokeGoogleToken(token, http);
    }));
    return results.every(Boolean) ? "revoked" : "unconfirmed";
  }

  return {
    open, status, disconnect, revokeAll, markReconnect,
    async expireToken(userId: string) {
      const row = await connected(userId);
      if (row) await db.update(account).set({ accessTokenExpiresAt: new Date(0) }).where(eq(account.id, row.account.id));
    },
  } satisfies MailProvider & Record<string, unknown>;
}

export type GmailProvider = ReturnType<typeof createGmailProvider>;
