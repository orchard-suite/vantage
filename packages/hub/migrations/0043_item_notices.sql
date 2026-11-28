-- Item events reach the people an item names (VAN-6001). A watch is an
-- event like a hold, and the people watching fold into the item's state.
alter table items add column watchers jsonb not null default '[]'::jsonb;

-- The kinds a notification may be: the workspace's own, and an item's.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed'
));

-- A notice sent once per thing it is about (an item and its due date, a
-- run's lapsed claim) carries a key; the second store of the same key is a no-op.
alter table notifications add column once_key text;
create unique index notifications_once on notifications (user_id, once_key) where once_key is not null;

-- The kinds of notification a person picked on the Account page; null hears every kind.
alter table users add column notify_kinds jsonb;

-- The claims that may have lapsed, for the sweep that tells their people.
create index items_claim_until on items (claim_until) where claim_user is not null;
