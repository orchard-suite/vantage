-- A secret a person typed on a step card (VAN-2044): where it went and who may
-- read it, never its value. The hub keeps the row so it can take the secret
-- and its reader's access away when it ends.
create table secret_drops (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  item_id text not null,
  question text not null,
  typed_by text not null references users(id),
  reader text not null references users(id),
  name text not null,
  access text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index secret_drops_due on secret_drops (expires_at) where removed_at is null;
