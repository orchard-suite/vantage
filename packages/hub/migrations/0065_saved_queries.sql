-- Saved item queries (VAN-3042). A query has a name, an owner, and a link
-- by its slug, one per organization. Its text is what is kept, never the
-- items: whoever opens it reads it as themselves. Only its owner changes
-- or removes it; anyone in the organization may open it.
create table saved_queries (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  slug text not null,
  name text not null,
  text text not null,
  owner_id text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, slug)
);
create index saved_queries_owner on saved_queries (org_id, owner_id);
