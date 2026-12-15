-- What became of each wake (ORC-1021, ORC-1027). A wake the hub makes is
-- kept here by the id its listener keeps (item:run:until), with where it
-- goes: the machine, the app, and the thread or session it resumes. A
-- listener's beat marks it picked; the listener says how it landed, or
-- why not; a turn of that thread or session marks that a turn ran. A wake
-- no listener picked up before its hold ended is missed, and one for a
-- machine with no listener says so when it is made.
create table wake_outcomes (
  org_id text not null,
  id text not null,
  item_id text not null,
  item_key text not null,
  run text not null,
  user_id text not null references users(id) on delete cascade,
  machine text,
  app text,
  target text,
  woke_at timestamptz not null default now(),
  until timestamptz not null,
  picked_at timestamptz,
  outcome text,
  reason text,
  outcome_at timestamptz,
  turn_at timestamptz,
  primary key (org_id, id)
);
create index wake_outcomes_woke on wake_outcomes (org_id, woke_at);
create index wake_outcomes_waiting on wake_outcomes (org_id, item_id, run) where picked_at is null;
create index wake_outcomes_turn on wake_outcomes (org_id, user_id, target) where turn_at is null;
