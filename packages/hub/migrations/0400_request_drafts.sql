-- A request a person keeps as a draft (VAN-3155 point 14): private to them,
-- as they wrote it on a space's request form. Sending files the request, and
-- from then the row holds only which request it became: the words are the
-- request's, so nothing here outlives an erase of them.
-- locks: orgs, users, item_kinds, item_rows
create table request_drafts (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  kind_id text not null references item_kinds(id) on delete cascade,
  title text not null,
  body text not null default '',
  labels jsonb not null default '{}',
  private boolean,
  for_email text,
  item_id text references item_rows(id) on delete cascade,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index request_drafts_person on request_drafts (user_id, updated_at desc);
create index request_drafts_item on request_drafts (item_id) where item_id is not null;
