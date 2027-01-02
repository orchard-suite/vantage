-- The people of a service desk as its manager sees them today (VAN-5108):
-- who is away from which desk, until when, and who covers; whom a manager
-- gave a missed call to, by the catalog's key of it; and when a person of a
-- desk last had the hub open.
-- locks: orgs, workspaces, users
create table desk_away (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  org_id text not null references orgs(id),
  starts date not null,
  back date not null,
  cover_id text references users(id) on delete set null,
  by text not null,
  at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  check (back > starts)
);
comment on column desk_away.back is 'the first day they work again';

create table desk_calls_given (
  workspace_id text not null references workspaces(id) on delete cascade,
  call text not null,
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  by text not null,
  at timestamptz not null default now(),
  primary key (workspace_id, call)
);

create table desk_seen (
  user_id text primary key references users(id) on delete cascade,
  org_id text not null references orgs(id),
  at timestamptz not null default now()
);
comment on table desk_seen is 'when each person of a service desk last had the hub open';
