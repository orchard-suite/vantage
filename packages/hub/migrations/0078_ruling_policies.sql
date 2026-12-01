-- Ruling policies (VAN-2016): who rules a record, set per layer (the estate,
-- a kind of scope, a scope, a workspace) and inherited down the tree; each
-- ruler's approval of a proposal's revision, so a policy can need more than
-- one; and deputies who rule for a ruler until a date.
create table ruling_policies (
  org_id text not null references orgs(id),
  -- estate, kind:<scope kind>, scope:<scope id>, or workspace:<workspace id>
  layer text not null,
  policy jsonb not null,
  updated_by text references users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (org_id, layer)
);

create table decision_approvals (
  decision_id text not null references decisions(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  -- The revision approved: an edit to the proposal makes a new one, and older approvals stop counting.
  revision_id text not null,
  -- The ruler a deputy approved for, and the agent that acted, when either did.
  for_user text references users(id) on delete set null,
  agent text,
  at timestamptz not null default now(),
  primary key (decision_id, user_id)
);

create table deputies (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  deputy_id text not null references users(id) on delete cascade,
  until date not null,
  set_by text references users(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (org_id, user_id, deputy_id)
);

-- The estate's old `rulings` setting, per kind of scope, becomes a layer per kind;
-- its `estate` and `default` entries become the estate's own layer.
insert into ruling_policies (org_id, layer, policy)
select o.id,
       case when r.key in ('estate', 'default') then 'estate' else 'kind:' || r.key end,
       jsonb_build_object('separate', true)
  from orgs o, jsonb_each(coalesce(o.settings #> '{standard,rulings}', '{}'::jsonb)) r
 where (r.value ->> 'separate')::boolean is true
on conflict do nothing;

update orgs set settings = settings #- '{standard,rulings}' where settings #> '{standard,rulings}' is not null;
