-- A scope's status update, one row per edition (VAN-3031). The hub fills
-- the facts since the last published edition; the words cite them by id.
-- A published edition never changes. At most one draft per scope waits,
-- numbered one past the last published.
create table status_editions (
  org_id text not null references orgs(id),
  scope text not null,
  number int not null check (number > 0),
  state text not null check (state in ('draft', 'published')),
  since timestamptz,
  until timestamptz not null,
  -- [{ id, kind, line, address }]
  facts jsonb not null default '[]'::jsonb,
  words text not null default '',
  owner_id text,
  written_by text,
  written_agent text,
  published_by text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, scope, number)
);
create unique index status_editions_draft on status_editions (org_id, scope) where state = 'draft';

-- The people who hear when a scope's status is published.
create table status_watchers (
  org_id text not null references orgs(id),
  scope text not null,
  user_id text not null references users(id) on delete cascade,
  primary key (org_id, scope, user_id)
);

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status'
));
