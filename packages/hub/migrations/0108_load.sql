-- The load ledger (VAN-3107): what the hub did, by the hour, kind, and name.
-- Every process adds what it noted once a minute, so a row is the whole
-- hub's count, whichever pod did the work. `buckets` counts single timings
-- by the fixed bounds in load/ledger.ts, and is added element by element.
create table load_hours (
  hour timestamptz not null,
  kind text not null,
  name text not null,
  calls bigint not null default 0,
  ms double precision not null default 0,
  rows bigint not null default 0,
  bytes bigint not null default 0,
  errors bigint not null default 0,
  extra bigint not null default 0,
  peak double precision not null default 0,
  buckets bigint[] not null default '{}',
  primary key (hour, kind, name)
);
create index load_hours_kind on load_hours (kind, hour);

-- The slowest single pieces of work, with where their time went.
create table load_slow (
  id bigserial primary key,
  at timestamptz not null,
  kind text not null,
  name text not null,
  caller text not null,
  ms double precision not null,
  status int,
  parts jsonb not null default '{}'::jsonb
);
create index load_slow_at on load_slow (at);

-- What the hub holds, counted once a day by the census job.
create table load_census (
  day date not null,
  kind text not null,
  name text not null,
  count bigint not null default 0,
  bytes bigint not null default 0,
  extra bigint not null default 0,
  primary key (day, kind, name)
);
