import { sql, type SQL } from "drizzle-orm";

import type { Database } from "../db/client";
import { checkpointSchema } from "./limits";

/**
 * Clears a removed contact out of the person's chats. A tool result, a reply or
 * the person's own message can hold the name and address, so the whole text
 * goes: cutting out only the name could still leave a first name or a job title.
 * Must run before the contact row itself is emptied.
 */
export async function forgetContactsInChats(tx: Pick<Database, "execute">, userId: string, due: SQL, words: { name: string; text: string }): Promise<void> {
  const { rows } = await tx.execute<{ id: string; name: string; email: string | null }>(sql`
    select id, name, email from contacts where id in (${due}) and (email is not null or name <> ${words.name})`);
  // One or two letters would match almost every text.
  const marks = rows.flatMap(({ id, name, email }) => [id, name.trim(), email?.trim() ?? ""]).filter((mark) => mark.length > 2 && mark !== words.name);
  if (!marks.length) return;
  const names = (text: SQL) => sql`exists (select 1 from unnest(${sql.param(marks)}::text[]) mark where strpos(lower(${text}), lower(mark)) > 0)`;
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
  // A turn that waits for the person keeps the whole chat in its checkpoint. It
  // ends here; the application or campaign can still be approved from its page.
  const { rows: waiting } = await tx.execute<{ id: string }>(sql`
    update conversation_turns set status = 'stopped', finished_at = now()
    where status = 'waiting' and conversation_id = any(${sql.param(found.map(({ conversationId }) => conversationId))}::uuid[]) returning id`);
  if (!waiting.length) return;
  const ended = sql.param(waiting.map(({ id }) => id));
  await tx.execute(sql`update conversation_waits set status = 'expired', decided_at = now() where status = 'waiting' and turn_id = any(${ended}::uuid[])`);
  for (const table of ["checkpoint_writes", "checkpoint_blobs", "checkpoints"]) {
    await tx.execute(sql`delete from ${sql.identifier(checkpointSchema)}.${sql.identifier(table)} where thread_id = any(${ended}::text[])`);
  }
}
