-- Run with the migration role after the app migrations, not from a request.
-- The LangGraph saver creates its own tables in this private schema.
create schema if not exists karera_agent;
revoke all on schema karera_agent from public;

-- Application tasks of earlier versions kept their owner here. Nothing can open
-- them any more; removing the rows also removes their checkpoints.
do $$
begin
  if to_regclass('karera_agent.application_run_owners') is not null then
    delete from karera_agent.application_run_owners;
    drop table karera_agent.application_run_owners;
  end if;
end $$;
drop function if exists karera_agent.purge_application_checkpoints();

-- A checkpoint thread is one conversation turn, and never outlives it.
create or replace function karera_agent.purge_turn_checkpoints()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  delete from karera_agent.checkpoint_writes where thread_id = old.id::text;
  delete from karera_agent.checkpoint_blobs where thread_id = old.id::text;
  delete from karera_agent.checkpoints where thread_id = old.id::text;
  return old;
end;
$$;
drop trigger if exists purge_turn_checkpoints on public.conversation_turns;
create trigger purge_turn_checkpoints after delete on public.conversation_turns
for each row execute function karera_agent.purge_turn_checkpoints();
