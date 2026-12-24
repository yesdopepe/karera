import { and, eq, sql } from "drizzle-orm";

import { applicationSubmitAction, approvalLifetimeMs } from "../applications/approval";
import { campaignApprovalAction } from "../campaigns/contract";
import type { Database } from "../db/client";
import { conversations, conversationTurns, conversationWaits } from "../db/schema";
import type { WaitStatus } from "../db/schema";

export type WaitRow = typeof conversationWaits.$inferSelect;
export type WaitKind = WaitRow["kind"];

/** What the model is told about a question to the person. */
export const waitMeaning: Record<WaitStatus, string> = {
  waiting: "The person was asked to check and approve this. They have not decided yet. Nothing was sent.",
  approved: "The person approved it with the button. Karera's worker does it once. `now` says how it stands: it is only sent when that says so.",
  declined: "The person chose not now. Nothing was sent. Do not ask again unless they bring it up.",
  expired: "The person did not decide within a day. Nothing was sent.",
  gone: "There is nothing left to approve. It was removed, cancelled or finished somewhere else. Check its status before saying more.",
};
type Writer = Pick<Database, "execute" | "select" | "update" | "insert">;

const turnsOf = (userId: string, conversationId: string) => sql`${conversationWaits.turnId} in (
  select t.id from ${conversationTurns} t join ${conversations} c on c.id = t.conversation_id where c.id = ${conversationId} and c.user_id = ${userId})`;

type Standing = { id: string; status: string | null; approval_id: string | null; payload_hash: string | null };

/**
 * Ends waits whose record was decided. The only proof of an approval is the row
 * the feature wrote when the signed-in person approved exact content: nothing
 * from the browser or the model reaches this decision.
 */
export async function settleWaits(db: Writer, userId: string, conversationId: string): Promise<void> {
  const open = await db.select().from(conversationWaits).where(and(turnsOf(userId, conversationId), eq(conversationWaits.status, "waiting")));
  if (!open.length) return;
  const { rows } = await db.execute<Standing>(sql`
    select w.id, coalesce(a.status::text, c.status::text) as status, p.id as approval_id, p.payload_hash
    from conversation_waits w
    left join applications a on w.kind = 'application' and a.id = w.record_id and a.user_id = ${userId}
    left join campaigns c on w.kind = 'campaign' and c.id = w.record_id and c.user_id = ${userId}
    left join lateral (
      select p.id, p.payload_hash from approvals p where p.user_id = ${userId} and p.decided_at >= w.created_at and (
        (p.id = c.approval_id and p.action_type = ${campaignApprovalAction} and p.status in ('approved', 'expired'))
        or (p.action_type = ${applicationSubmitAction} and p.payload ->> 'applicationId' = a.id::text and (p.status = 'approved'
          -- Used up by a try that did not work. An approval that was only taken back has no such event.
          or (p.status = 'expired' and exists (select 1 from audit_events e where e.user_id = ${userId} and e.created_at >= p.decided_at
            and e.event_type in ('application.submit_finished', 'application.submit_stopped') and e.metadata ->> 'applicationId' = a.id::text)))))
      order by p.decided_at desc limit 1) p on true
    where w.id = any(${sql.param(open.map(({ id }) => id))}::uuid[])`);
  for (const wait of open) {
    const record = rows.find(({ id }) => id === wait.id);
    const settled = decide(wait, record);
    if (!settled) continue;
    await db.update(conversationWaits).set({ ...settled, decidedAt: new Date() })
      .where(and(eq(conversationWaits.id, wait.id), eq(conversationWaits.status, "waiting")));
  }
}

type Settled = { status: WaitStatus; approvalId?: string; approvedHash?: string };
/** Statuses in which there is still something to decide. */
const undecided = new Set(["preparing", "ready_for_preview", "needs_user", "failed", "draft", "waiting_approval"]);

export function decide(wait: Pick<WaitRow, "createdAt">, record: Standing | undefined, now = Date.now()): Settled | null {
  if (record?.approval_id && record.payload_hash) return { status: "approved", approvalId: record.approval_id, approvedHash: record.payload_hash };
  // Removed, cancelled, or finished by the person outside Karera.
  if (!record?.status || !undecided.has(record.status)) return { status: "gone" };
  return now - wait.createdAt.getTime() > approvalLifetimeMs ? { status: "expired" } : null;
}

/** Stores the question once, however often the graph is run again. */
export async function openWait(db: Writer, wait: { id: string; turnId: string; callId: string; kind: WaitKind; recordId: string; askedHash: string | null }): Promise<WaitRow> {
  await db.insert(conversationWaits).values(wait).onConflictDoNothing();
  const [row] = await db.select().from(conversationWaits).where(and(eq(conversationWaits.turnId, wait.turnId), eq(conversationWaits.callId, wait.callId)));
  if (!row) throw new Error("Wait was not stored");
  return row;
}

/** "Not now". The record itself stays as it is and can still be approved later from its own page. */
export async function declineWait(db: Writer, userId: string, input: { conversationId: string; turnId: string }): Promise<boolean> {
  await settleWaits(db, userId, input.conversationId);
  const rows = await db.update(conversationWaits).set({ status: "declined", decidedAt: new Date() })
    .where(and(turnsOf(userId, input.conversationId), eq(conversationWaits.turnId, input.turnId), eq(conversationWaits.status, "waiting"))).returning({ id: conversationWaits.id });
  return rows.length > 0;
}

