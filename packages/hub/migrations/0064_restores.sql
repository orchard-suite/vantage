-- Every restore a hub has been through (VAN-0001): the backup it came
-- from, how many tables and rows the dump held, and whether the database
-- held the same once it was loaded. Written by `vantage-hub restore` into
-- the hub it restored, so the record travels with the hub's next backup.
create table restores (
  id text primary key,
  at timestamptz not null default now(),
  source text not null,
  sha256 text not null,
  tables integer not null,
  rows bigint not null,
  matched boolean not null,
  mismatches jsonb not null default '[]',
  migrations text[] not null default '{}',
  seconds double precision not null
);
create index restores_at on restores (at desc);
