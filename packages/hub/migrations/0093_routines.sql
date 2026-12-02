-- A routine (VAN-3054): a standing delegation with a trigger. When an item
-- event matches it, or its schedule comes due, the hub fires it: one event
-- on the broker naming the routine, its items, and the run the agent's
-- runtime works them under. Like a delegation, its events are the truth and
-- the row is what they fold to, written in the same transaction.
create table routines (
  id text primary key,
  org_id text not null references orgs(id),
  number int not null check (number > 0),
  delegation_id text not null references standing_delegations(id),
  name text not null,
  -- What fires it: moved (into a state of a kind), delegated (to its agent),
  -- event (item event types whose item matches a query), or schedule (cron).
  trigger jsonb not null,
  -- How it hands items to a run: one item a run, or a pack of several.
  handout text not null,
  pack int not null default 1 check (pack between 1 and 50),
  note text not null default '',
  made_by text not null,
  made_at timestamptz not null,
  paused boolean not null default false,
  ended_at timestamptz,
  ended_by text,
  position bigint not null,
  unique (org_id, number)
);
create index routines_live on routines (org_id) where ended_at is null and not paused;

create table routine_events (
  position bigserial primary key,
  id text not null unique,
  org_id text not null references orgs(id),
  routine_id text not null references routines(id) deferrable initially deferred,
  type text not null,
  actor_id text,
  data jsonb not null,
  at timestamptz not null default now()
);
create index routine_events_of on routine_events (routine_id, position);

-- Each time a routine fired: what fired it, the items it handed, and the
-- run that works them; or why it held back (its agent or it is at budget).
create table routine_fires (
  id text primary key,
  org_id text not null references orgs(id),
  routine_id text not null references routines(id),
  run text not null,
  at timestamptz not null default now(),
  cause jsonb not null,
  items text[] not null default '{}',
  held text
);
create index routine_fires_of on routine_fires (routine_id, at desc);
create index routine_fires_run on routine_fires (org_id, run);

-- How far each organization's routines have read the item events.
create table routine_cursors (
  org_id text primary key references orgs(id),
  position bigint not null
);

-- A budget (VAN-3054) on an agent or a routine: money, tokens, runs, or
-- items in a window of a day, a week, or a month.
create table budgets (
  org_id text not null references orgs(id),
  subject text not null,
  measure text not null check (measure in ('money', 'tokens', 'runs', 'items')),
  amount numeric not null check (amount >= 0),
  currency text,
  span text not null check (span in ('day', 'week', 'month')),
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (org_id, subject, measure)
);

-- An event an undo reversed (VAN-3054), and the event that reversed it,
-- so a second undo of the same run leaves it alone. Each item an undo
-- touches also takes a note naming the run, so its history says why.
create table undone_events (
  event_id text primary key,
  org_id text not null references orgs(id),
  run text not null,
  by_event text not null,
  by_user text not null,
  at timestamptz not null default now()
);
create index undone_events_run on undone_events (org_id, run);
