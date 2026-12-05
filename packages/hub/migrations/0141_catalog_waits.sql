-- What the catalog last said waits on each person in other systems
-- (VAN-5013): read again when the catalog's event says it changed, and by a
-- timed net, so no page asks the catalog. The catalog stays the source; a
-- row can be thrown away and read again.

create table catalog_waits (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  -- The address the catalog was asked for.
  person text not null,
  blueprint text,
  rows jsonb not null default '[]'::jsonb,
  total int not null default 0,
  -- Why the last read failed; the rows are those of the read before it.
  error text,
  read_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
