-- Run using the migration/admin role, not as part of an application request.
-- LangGraph checkpoint bootstrap uses the same private schema.
create schema if not exists karera_agent;
revoke all on schema karera_agent from public;
create table if not exists karera_agent.application_run_owners (
  run_id uuid primary key,
  owner_id text not null references public."user"(id) on delete cascade,
  goal jsonb not null check (jsonb_typeof(goal) = 'object'),
  created_at timestamptz not null default now()
);
create unique index if not exists application_run_owners_single_owner_idx
  on karera_agent.application_run_owners (owner_id);

-- Keep the checkpoint retention tied to the owning account. This trigger also
-- handles removal of individual owner rows, before a deleted run can be reused.
create or replace function karera_agent.purge_application_checkpoints()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  delete from karera_agent.checkpoint_writes where thread_id = old.run_id::text;
  delete from karera_agent.checkpoint_blobs where thread_id = old.run_id::text;
  delete from karera_agent.checkpoints where thread_id = old.run_id::text;
  return old;
end;
$$;

drop trigger if exists purge_application_checkpoints on karera_agent.application_run_owners;
create trigger purge_application_checkpoints after delete on karera_agent.application_run_owners
for each row execute function karera_agent.purge_application_checkpoints();
