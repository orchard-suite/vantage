-- A reorganization of many things in one act (VAN-3045): the plan as it
-- was given, the plan that undoes it, and what it did. An undo is an act
-- of its own, named on the one it undid.
create table reorganizations (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  by_user_id text references users(id) on delete set null,
  message text not null,
  plan jsonb not null,
  inverse jsonb not null,
  report jsonb not null,
  undone_by text references reorganizations(id),
  created_at timestamptz not null default now()
);
create index reorganizations_org on reorganizations (org_id, created_at desc);
