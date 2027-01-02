-- The numbers of a service desk (VAN-5108, VAN-3094): which ticket each
-- person took from the queue and what stood above it then, since the queue
-- moves on and nothing else remembers it; what someone writes down for
-- their talk with a person of the desk; who has the numbers sent each month,
-- and the notice that brings them; and which solved tickets whoever runs the
-- desk read. A time away is kept once it is over, since it may explain what
-- came late then.
-- locks: orgs, workspaces, users, item_rows, desk_away, notifications
create table desk_takes (
  item_id text not null references item_rows(id) on delete cascade,
  at timestamptz not null default now(),
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  place integer not null check (place > 0),
  free integer not null check (free >= place),
  first_id text references item_rows(id) on delete set null,
  high_id text references item_rows(id) on delete set null,
  primary key (item_id, at)
);
create index desk_takes_desk on desk_takes (workspace_id, at);
create index desk_takes_first on desk_takes (first_id);
create index desk_takes_high on desk_takes (high_id);
comment on table desk_takes is 'each ticket a person took that nobody had, and where it stood';
comment on column desk_takes.place is 'its place among the tickets nobody had, the one owed most first';
comment on column desk_takes.free is 'how many tickets nobody had';
comment on column desk_takes.first_id is 'the one owed most, when it was another one';
comment on column desk_takes.high_id is 'a High ticket nobody had, when the one taken was not High';

create table desk_talk_notes (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  by text not null references users(id) on delete cascade,
  org_id text not null references orgs(id),
  text text not null,
  at timestamptz not null default now(),
  primary key (workspace_id, user_id, by)
);
comment on table desk_talk_notes is 'what someone wrote down for their talk about how a person of the desk is doing';

create table desk_monthly (
  user_id text primary key references users(id) on delete cascade,
  org_id text not null references orgs(id),
  since timestamptz not null default now()
);
comment on table desk_monthly is 'who has the numbers of their desks sent on the first of each month';

create table desk_reads (
  item_id text not null references item_rows(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index desk_reads_desk on desk_reads (workspace_id, user_id, at);
comment on table desk_reads is 'each solved ticket of somebody else that whoever runs its desk opened, and when they first did';

alter table desk_away drop constraint desk_away_pkey;
alter table desk_away add primary key (workspace_id, user_id, starts);

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention', 'note',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'rule', 'request', 'token', 'tools', 'voice', 'security', 'target', 'numbers'
));
