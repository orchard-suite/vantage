-- Access lists in the search index (VAN-3084). A person's object id in the
-- identity provider, kept from sign-in, is how the index names them.
alter table users add column object_id text;
create index users_object_id on users (org_id, object_id) where object_id is not null;

-- A feed row may name a workspace whose access list may have changed: its
-- members group is brought in step, and when the list itself changed,
-- everything in it is pushed again.
alter table index_feed drop constraint index_feed_thing_check;
alter table index_feed add constraint index_feed_thing_check check (thing in ('document', 'record', 'item', 'journal', 'workspace', 'access'));

-- The access list the index last took for each workspace's things, as JSON.
create table index_access (
  org_id text not null references orgs(id),
  workspace_id text primary key,
  acl text not null,
  updated_at timestamptz not null default now()
);

-- Who the index's members group of each workspace holds, by object id:
-- the index cannot list a group's members, so the hub keeps them.
create table index_members (
  org_id text not null references orgs(id),
  workspace_id text not null,
  object_id text not null,
  primary key (workspace_id, object_id)
);

-- The last nightly comparison of both sides, per collection.
create table index_parity (
  org_id text not null references orgs(id),
  collection text not null check (collection in ('documents', 'work')),
  vantage int not null,
  ledger int not null,
  held int not null,
  checked_at timestamptz not null default now(),
  primary key (org_id, collection)
);

-- Every change to who may open a workspace queues an access check for it,
-- here and nowhere else, so no write path can forget.
create function index_access_queue() returns trigger language plpgsql as $$
declare
  rec record;
  org text;
begin
  if not exists (select 1 from index_push) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;
  org := rec.org_id;
  if tg_table_name = 'grants' then
    insert into index_feed (org_id, thing, thing_id) values (org, 'access', rec.workspace_id);
  elsif tg_table_name = 'team_members' then
    insert into index_feed (org_id, thing, thing_id)
      select org, 'access', g.workspace_id from grants g where g.subject_kind = 'team' and g.subject_id = rec.team_id;
  else
    -- A person whose object id or standing changed: every workspace they reach.
    insert into index_feed (org_id, thing, thing_id)
      select org, 'access', w.id from workspaces w
       where w.org_id = org and (
         w.owner_user_id = rec.id
         or exists (select 1 from grants g where g.workspace_id = w.id and (
           (g.subject_kind = 'user' and g.subject_id = rec.id)
           or (g.subject_kind = 'org' and g.subject_id = org)
           or (g.subject_kind = 'team' and g.subject_id in (select m.team_id from team_members m where m.user_id = rec.id)))));
  end if;
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'index', '{}'::jsonb, now() + interval '2 seconds', 3, 'index:' || org)
    on conflict (dedupe_key) where state = 'queued' do nothing;
  return null;
end;
$$;

create trigger index_access_grants after insert or update or delete on grants for each row execute function index_access_queue();
create trigger index_access_team_members after insert or delete on team_members for each row execute function index_access_queue();
create trigger index_access_new_users after insert on users for each row when (new.object_id is not null) execute function index_access_queue();
create trigger index_access_users after update of object_id, disabled_at on users for each row when (old.object_id is distinct from new.object_id or old.disabled_at is distinct from new.disabled_at) execute function index_access_queue();
