-- Upgrade existing installations. The initial schema already allows four.
begin;
set local lock_timeout = '4s';
alter table kafe_private.desks
  drop constraint desks_seats_check,
  add constraint desks_seats_check check (seats between 0 and 4);
commit;
