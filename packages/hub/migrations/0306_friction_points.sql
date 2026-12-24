-- Friction points (VAN-3196): each named kind of friction with a row of
-- its own in the score. The ones Vantage ships are kept here too, so a
-- target, a scope, or the item that fixes one is set the same way for
-- all; their wording and how they are counted stay in code. A point is
-- counted from the score's own rows, from item history, or by the hub's
-- judge, and its start is its number on the day it was named.
-- locks: orgs, users
create table friction_points (
  org_id text not null references orgs (id),
  slug text not null,
  builtin boolean not null default false,
  costs text not null,
  counted jsonb not null,
  better text not null check (better in ('lower', 'higher')),
  target double precision,
  named_by text not null,
  fixed_by text,
  scope text,
  start_day date not null,
  start_n double precision,
  start_of double precision,
  start_note text,
  created_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, slug)
);

-- The hub's judge on one card for one judged point: whether the card is
-- the friction the point names. A card is judged once for each point.
create table point_reads (
  org_id text not null references orgs (id),
  slug text not null,
  event_id text not null,
  item_id text not null,
  user_id text not null references users (id) on delete cascade,
  asked_at timestamptz not null,
  yes boolean not null,
  why text not null,
  at timestamptz not null default now(),
  primary key (org_id, slug, event_id, user_id)
);
create index point_reads_user on point_reads (user_id, asked_at);

-- The events about each person, by position (VAN-3123): each a person or
-- their agents wrote, each that asks them by name, and each a run made for
-- them. A worker keeps it from the item feed, so a person's friction
-- score reads their events by position, never the log across items
-- (VAN-3122).
create table person_events (
  position bigint not null,
  org_id text not null,
  user_id text not null,
  role text not null check (role in ('by', 'to', 'for')),
  at timestamptz not null,
  type text not null,
  primary key (position, user_id, role)
);
create index person_events_user on person_events (org_id, user_id, at);
create index person_events_asked on person_events (org_id, at) where role = 'to' and type = 'asked';
