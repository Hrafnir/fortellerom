-- Upgrade an existing installation. Existing codes and submissions are untouched.
begin;
set local lock_timeout = '3s';
alter table kafe_private.desks
  add column if not exists task_revision uuid,
  add column if not exists assignment jsonb;
commit;
