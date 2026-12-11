-- Dedicated service-only schema. No access from the public Data API.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema kafe_private;
revoke all on schema kafe_private from public, anon, authenticated;
create table kafe_private.teachers (
  key_hash text primary key check(key_hash ~ '^[a-f0-9]{64}$'),
  active boolean not null default true
);
create table kafe_private.classes (
  id uuid primary key default gen_random_uuid(),
  owner_key text not null references kafe_private.teachers,
  code text not null unique check(length(code)=4),
  resolution int not null check(resolution in (360,480,720)),
  created timestamptz not null default now(),
  expires timestamptz not null default now() + interval '7 days',
  deleting boolean not null default false
);
create index on kafe_private.classes (owner_key,created);
create index on kafe_private.classes (expires);
create table kafe_private.desks (
  class_id uuid not null references kafe_private.classes on delete cascade,
  code text not null unique,
  num smallint not null check(num between 1 and 10),
  seats smallint not null check(seats between 0 and 4),
  task_revision uuid,
  assignment jsonb,
  secret text not null default encode(extensions.gen_random_bytes(32),'hex'),
  host uuid, lease_until timestamptz,
  primary key (class_id,num)
);
create table kafe_private.uploads (
  id uuid primary key,
  class_id uuid not null,
  num smallint not null,
  bytes integer not null check (bytes between 12 and 1073741824),
  created timestamptz not null default now(),
  touched timestamptz not null default now(),
  complete boolean not null default false,
  offered boolean not null default false,
  foreign key(class_id,num) references kafe_private.desks(class_id,num) on delete cascade
);
create index on kafe_private.uploads(class_id,num);
create table kafe_private.parts (
  upload_id uuid not null references kafe_private.uploads on delete cascade,
  seq int not null,
  sha text not null,
  bytes int not null,
  stored boolean not null default false,
  primary key(upload_id,seq)
);
-- Counters contain no class identifiers, filenames, teacher or pupil data.
create table kafe_private.traffic(day date primary key, bytes bigint not null);
create table kafe_private.attempts(
  ip_hash text primary key, since timestamptz not null default now(), hits int not null default 1
);
create table kafe_private.scheduler (
  id boolean primary key default true check(id),
  token text not null default encode(extensions.gen_random_bytes(32),'hex')
);
insert into kafe_private.scheduler default values;
alter table kafe_private.teachers enable row level security;
alter table kafe_private.classes enable row level security;
alter table kafe_private.desks enable row level security;
alter table kafe_private.uploads enable row level security;
alter table kafe_private.parts enable row level security;
alter table kafe_private.traffic enable row level security;
alter table kafe_private.attempts enable row level security;
alter table kafe_private.scheduler enable row level security;
revoke all on all tables in schema kafe_private from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('kafedialog-elevfiler','kafedialog-elevfiler',false,5242880,array['application/octet-stream']);
commit;
