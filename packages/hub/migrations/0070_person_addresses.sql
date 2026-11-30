-- Every address a person is known by (VAN-3024): an owner, a steward, a
-- mention, or a delegation names a person by any of them. A pending person
-- is one the scope tree names who has not signed in yet; their first
-- sign-in by any of their addresses makes the row theirs.
alter table users add column pending_since timestamptz;

create table person_addresses (
  org_id text not null references orgs(id),
  address text not null check (address = lower(address)),
  user_id text not null references users(id) on delete cascade,
  source text not null check (source in ('sign-in', 'scope-tree', 'admin')),
  learned_at timestamptz not null default now(),
  primary key (org_id, address)
);
create index person_addresses_user on person_addresses (user_id);

insert into person_addresses (org_id, address, user_id, source)
select distinct on (org_id, lower(address)) org_id, lower(address), id, 'sign-in'
  from (select org_id, email as address, id, created_at from users where email like '%@%'
        union all select org_id, subject, id, created_at from users where subject like '%@%') a
 order by org_id, lower(address), created_at
on conflict do nothing;

-- The addresses a steward's catalog entry lists, when the tree names the
-- steward by the catalog's own key rather than an address.
alter table scopes add column steward_addresses text[] not null default '{}';
