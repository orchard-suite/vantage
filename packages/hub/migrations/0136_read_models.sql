-- Read models (VAN-3123): tables a worker keeps from the item feed, so a
-- page reads its rows and never counts. Each follower of the feed keeps one
-- bookmark here; the feed's teller is one of them.
alter table feed_tellers rename to feed_bookmarks;
alter table feed_bookmarks rename constraint feed_tellers_pkey to feed_bookmarks_pkey;
-- The shape a model's rows were built in; a model whose shape moved is built again.
alter table feed_bookmarks add column version integer not null default 0;

-- Items by space and kind, for the rail. kind_counted says where each item
-- is counted, so a change moves its count by one and never counts a space.
create table kind_counts (
  workspace_id text not null,
  kind_id text not null,
  n integer not null,
  primary key (workspace_id, kind_id)
);
create table kind_counted (
  item_id text primary key,
  workspace_id text not null,
  kind_id text not null
);
create index kind_counted_kind on kind_counted (kind_id);

-- A person's Desk and open work as the worker last built them: what the
-- Desk's queue is folded from, their own work, the counts the rail shows,
-- the items it read, and the feed position it reaches. `until` is when a
-- row on it ages off with no change to tell of it; `marks` is the other
-- sources' marks it was built at.
create table desk_rows (
  user_id text primary key,
  org_id text not null references orgs (id),
  desk jsonb not null,
  open_work jsonb not null,
  count integer not null,
  floor integer not null,
  reads text[] not null,
  position bigint not null,
  until timestamptz,
  marks text not null,
  built_at timestamptz not null default now()
);
create index desk_rows_org on desk_rows (org_id);
create index desk_rows_reads on desk_rows using gin (reads);
create index desk_rows_until on desk_rows (until) where until is not null;
-- People whose Desk a worker builds next. `own` is a change the person made
-- themselves, which their next read waits for; `taken` is when a worker
-- began to build it.
create table desk_wanted (
  user_id text primary key,
  org_id text not null,
  since timestamptz not null default clock_timestamp(),
  own boolean not null default false,
  taken timestamptz
);
create index desk_wanted_since on desk_wanted (since);

-- The newest feed position a run wrote, so its next read waits for the models to reach it.
alter table runs add column position bigint;
