-- The whole hub's activity, minute by minute (VANW-7913): the events every
-- agent made in each minute, summed over people and runs, so the graph in
-- the top bar and its card never read a person's own rows.
-- locks: orgs
create table hub_pulse (
  org_id text not null references orgs(id),
  minute timestamptz not null,
  events integer not null check (events > 0),
  primary key (org_id, minute)
);

-- Who has the hub open, one row for each process that holds their streams.
-- It is counted and never shown; a row its process stopped renewing counts
-- for nobody and is taken out.
create table hub_here (
  process text not null,
  org_id text not null references orgs(id),
  users text[] not null,
  at timestamptz not null default now(),
  primary key (org_id, process)
);

-- What the top bar said last, and when. The process that moves the time on
-- does the next count for all of them.
create table hub_pulse_told (
  org_id text primary key references orgs(id),
  at timestamptz not null,
  said jsonb
);
