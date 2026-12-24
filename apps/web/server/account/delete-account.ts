import { and, eq, isNotNull } from "drizzle-orm";

import type { Database } from "../db/client";
import { account } from "../db/schema";
import { claimUsage } from "../llm/usage";
import type { GmailProvider } from "../mail/connection";
import { eraseUser } from "./erase";

/** Someone without a password proves who they are by signing in with Google again. */
export const recentSignInMs = 10 * 60_000;

export type DeleteAccountResult =
  | { status: "deleted"; googleAccess: "none" | "revoked" | "unconfirmed" }
  | { status: "wrong_password" | "password_required" | "sign_in_again" | "too_many_attempts" };

type Dependencies = {
  db: Database;
  mail: Pick<GmailProvider, "revokeAll">;
  verifyPassword: (input: { hash: string; password: string }) => Promise<boolean>;
  now?: () => Date;
};

/** A cookie alone is not enough to delete an account: a borrowed or stolen session stops here. */
async function confirmIdentity(deps: Dependencies, input: { userId: string; signedInAt: Date; password?: string }) {
  const [credential] = await deps.db.select({ hash: account.password }).from(account)
    .where(and(eq(account.userId, input.userId), eq(account.providerId, "credential"), isNotNull(account.password)));
  if (!credential?.hash) {
    const age = (deps.now?.() ?? new Date()).getTime() - input.signedInAt.getTime();
    return age <= recentSignInMs ? null : "sign_in_again" as const;
  }
  if (!input.password) return "password_required" as const;
  if (!await claimUsage(deps.db, input.userId, { purpose: "delete-account", limit: 5, windowSeconds: 900 })) return "too_many_attempts" as const;
  return await deps.verifyPassword({ hash: credential.hash, password: input.password }) ? null : "wrong_password" as const;
}

export async function deleteAccount(deps: Dependencies, input: { userId: string; signedInAt: Date; password?: string }): Promise<DeleteAccountResult> {
  const refused = await confirmIdentity(deps, input);
  if (refused) return { status: refused };
  // First, while the keys still exist. If deletion then fails, the person can
  // connect Google again; the other order could leave Karera with live access.
  const googleAccess = await deps.mail.revokeAll(input.userId);
  await eraseUser(deps.db, input.userId);
  return { status: "deleted", googleAccess };
}
