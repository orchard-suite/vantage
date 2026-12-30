-- Who has an item's card on their screen now, so a person who watches a run
-- gets no notice of what they just saw (ORC-0069 point 9). A row is a beat:
-- it counts for a minute or so and is dropped when its person looks away.
-- locks: orgs, users, item_rows, notifications
create table item_viewers (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
create index item_viewers_item on item_viewers (item_id);
create index item_viewers_org on item_viewers (org_id);

-- Whoever started the work hears that it ended.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'request', 'token', 'tools', 'voice'
));
