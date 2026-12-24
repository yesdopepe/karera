import { sql, type SQL } from "drizzle-orm";

import type { Database } from "../db/client";
import { checkpointSchema } from "./limits";

const checkpointTables = ["checkpoint_writes", "checkpoint_blobs", "checkpoints"];

/** A server that lost its turn can still write a checkpoint after the turn has ended or was deleted. Nothing opens those again. */
export async function removeLostCheckpoints(db: Pick<Database, "execute">): Promise<number> {
  const { rows } = await db.execute<{ ready: boolean }>(sql`select to_regclass(${checkpointSchema + ".checkpoints"}) is not null as ready`);
  if (!rows[0]?.ready) return 0;
  let removed = 0;
  for (const table of checkpointTables) {
    const { rowCount } = await db.execute(sql`delete from ${sql.identifier(checkpointSchema)}.${sql.identifier(table)} c
      where not exists (select 1 from conversation_turns t where t.id::text = c.thread_id and t.status in ('running', 'waiting'))`);
    removed += rowCount ?? 0;
  }
  return removed;
}

/**
 * Clears a removed contact out of the person's chats. A tool result, a reply or
 * the person's own message can hold the name and address, so the whole text
 * goes: cutting out only the name could still leave a first name or a job title.
 * Must run before the contact row itself is emptied.
 */
export async function forgetContactsInChats(tx: Pick<Database, "execute">, userId: string, due: SQL, words: { name: string; text: string }): Promise<void> {
  const { rows } = await tx.execute<{ id: string; name: string; email: string | null }>(sql`
    select id, name, email from contacts where id in (${due}) and (email is not null or name <> ${words.name})`);
  if (!rows.length) return;
  // A changed draft greets the person by first name, and names only the draft.
  const { rows: written } = await tx.execute<{ id: string }>(sql`
    select id from outreach_drafts where contact_id in (${due}) union all select id from messages where contact_id in (${due})`);
  // One or two letters would match almost every text.
  const marks = [...rows.flatMap(({ id, name, email }) => [id, name.trim(), email?.trim() ?? ""]), ...written.map(({ id }) => id)].filter((mark) => mark.length > 2 && mark !== words.name);
  if (!marks.length) return;
  // A short name is also a part of other words: "Ali" is in "quality".
  const names = (text: SQL) => sql`exists (select 1 from unnest(${sql.param(marks)}::text[]) mark where case when length(mark) < 6
    then strpos(' ' || regexp_replace(lower(${text}), '[^[:alnum:]]+', ' ', 'g') || ' ', ' ' || lower(mark) || ' ') > 0
    else strpos(lower(${text}), lower(mark)) > 0 end)`;
  const { rows: found } = await tx.execute<{ id: string; conversationId: string }>(sql`
    select t.id, t.conversation_id as "conversationId" from conversation_turns t join conversations c on c.id = t.conversation_id
    where c.user_id = ${userId} and (${names(sql`t.message || ' ' || t.reply`)} or exists (
      select 1 from conversation_steps s where s.turn_id = t.id and ${names(sql`s.label || ' ' || s.shown::text || ' ' || coalesce(s.output::text, '')`)}))`);
  await tx.execute(sql`update conversations set title = ${words.name} where user_id = ${userId} and ${names(sql`title`)}`);
  if (!found.length) return;
  const turns = sql`any(${sql.param(found.map(({ id }) => id))}::uuid[])`;
  await tx.execute(sql`update conversation_steps set label = ${words.text}, shown = '{}'::jsonb, output = '{"removed": true}'::jsonb where turn_id = ${turns}`);
  await tx.execute(sql`update conversation_turns set reply = case when reply = '' then '' else ${words.text} end,
    message = case when ${names(sql`message`)} then ${words.text} else message end where id = ${turns}`);
  // A turn that waits, or whose server went away, keeps the whole chat in its checkpoint. It
  // ends here; the application or campaign can still be approved from its page.
  const { rows: waiting } = await tx.execute<{ id: string }>(sql`
    update conversation_turns set status = 'stopped', finished_at = now()
    where (status = 'waiting' or (status = 'running' and lease_until <= now())) and conversation_id = any(${sql.param(found.map(({ conversationId }) => conversationId))}::uuid[]) returning id`);
  if (!waiting.length) return;
  const ended = sql.param(waiting.map(({ id }) => id));
  await tx.execute(sql`update conversation_waits set status = 'expired', decided_at = now() where status = 'waiting' and turn_id = any(${ended}::uuid[])`);
  for (const table of checkpointTables) {
    await tx.execute(sql`delete from ${sql.identifier(checkpointSchema)}.${sql.identifier(table)} where thread_id = any(${ended}::text[])`);
  }
}
