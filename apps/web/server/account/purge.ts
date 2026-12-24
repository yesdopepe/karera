import { sql } from "drizzle-orm";

import { lockUserCampaigns, type Transaction } from "../campaigns/state";
import { forgetContactsInChats, removeLostCheckpoints } from "../chat/forget";
import type { Database } from "../db/client";

/** Shown on the privacy page. Contacts carry their own date, set when they are found. */
export const retention = { contactDays: 90, activityDays: 365, closedApprovalDays: 30, usageDays: 2 } as const;
export const removedContactName = "Removed contact";
export const removedRecipient = "removed";
export const removedText = "Removed after the storage time ended.";

const changed = (result: { rowCount: number | null }) => result.rowCount ?? 0;

/** Deletes personal data that is past its date. Safe to run twice, and safe to stop halfway. */
export async function purgeExpiredData(db: Database, signal?: AbortSignal) {
  const { rows: people } = await db.execute<{ userId: string }>(sql`
    select distinct user_id as "userId" from contacts where expires_at <= now() and (email is not null or name <> ${removedContactName})
      -- An answer that is being written now could store the name again. The next run takes these.
      and not exists (select 1 from conversation_turns t join conversations c on c.id = t.conversation_id
        where c.user_id = contacts.user_id and t.status = 'running' and t.lease_until > now())`);
  const contacts = { deleted: 0, anonymised: 0 };
  for (const { userId } of people) {
    signal?.throwIfAborted();
    const result = await db.transaction((tx) => purgeContacts(tx, userId));
    contacts.deleted += result.deleted;
    contacts.anonymised += result.anonymised;
  }
  signal?.throwIfAborted();
  const activity = changed(await db.execute(sql`delete from audit_events where created_at < now() - make_interval(days => ${retention.activityDays})`));
  const expired = changed(await db.execute(sql`update approvals set status = 'expired', updated_at = now() where status = 'pending' and expires_at <= now()`));
  // A campaign or application may still point at the approval that covered it. That one stays as its record.
  const approvals = changed(await db.execute(sql`
    delete from approvals a where (
        (a.status in ('expired', 'rejected', 'edited') and a.updated_at < now() - make_interval(days => ${retention.closedApprovalDays}))
        or (a.status = 'approved' and a.expires_at < now() - make_interval(days => ${retention.closedApprovalDays}))
      )
      and not exists (select 1 from campaigns c where c.approval_id = a.id) and not exists (select 1 from applications p where p.approval_id = a.id)`));
  const usage = changed(await db.execute(sql`
    delete from "rateLimit" where "lastRequest" < (extract(epoch from now() - make_interval(days => ${retention.usageDays})) * 1000)::bigint`));
  const sessions = changed(await db.execute(sql`delete from "session" where "expiresAt" <= now()`));
  const signInCodes = changed(await db.execute(sql`delete from "verification" where "expiresAt" <= now()`));
  const checkpoints = await removeLostCheckpoints(db);
  return { checkpoints, contactsDeleted: contacts.deleted, contactsAnonymised: contacts.anonymised, activity, approvalsExpired: expired, approvals, usage, sessions, signInCodes };
}

async function purgeContacts(tx: Transaction, userId: string) {
  await lockUserCampaigns(tx, userId);
  // While a campaign runs, its emails must stay exactly as approved. The
  // approval itself runs out, so this cannot keep someone's address for good.
  const due = sql`select k.id from contacts k where k.user_id = ${userId} and k.expires_at <= now()
    and not exists (
      select 1 from messages m join campaigns c on c.id = m.campaign_id join approvals a on a.id = c.approval_id
      where m.contact_id = k.id and c.status in ('active', 'paused') and a.status = 'approved' and a.expires_at > now()
    )`;
  await forgetContactsInChats(tx, userId, due, { name: removedContactName, text: removedText });
  // An approval holds the address and the full text, whether or not the email was ever sent.
  await tx.execute(sql`update approvals set payload = '{"removed": true}'::jsonb, updated_at = now() where user_id = ${userId}
    and jsonb_typeof(payload->'emails') = 'array' and exists (
      select 1 from jsonb_array_elements(payload->'emails') email where email->>'contactId' in (select due.id::text from (${due}) due))`);
  // Emails that never left are only drafts about this person.
  await tx.execute(sql`delete from messages where contact_id in (${due}) and claimed_at is null and sent_at is null`);
  const deleted = changed(await tx.execute(sql`
    delete from contacts where id in (${due}) and not exists (select 1 from messages m where m.contact_id = contacts.id)`));
  // The rest were written to. Your history keeps that an email was sent, but not to whom.
  await tx.execute(sql`delete from contact_verifications where contact_id in (${due})`);
  await tx.execute(sql`delete from outreach_drafts where contact_id in (${due})`);
  await tx.execute(sql`delete from message_claims where message_id in (select m.id from messages m where m.contact_id in (${due}))`);
  // A subject often greets the person by name.
  await tx.execute(sql`update messages set recipient = ${removedRecipient}, subject = ${removedText}, body = ${removedText}, updated_at = now()
    where contact_id in (${due}) and recipient <> ${removedRecipient}`);
  const anonymised = changed(await tx.execute(sql`
    update contacts set name = ${removedContactName}, title = null, email = null, profile_url = null, source_url = null, discovery_source = null, updated_at = now()
    where id in (${due}) and (email is not null or name <> ${removedContactName})`));
  return { deleted, anonymised };
}
