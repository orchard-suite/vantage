-- The search index feed (VAN-3084). A row in index_push says the hub keeps
-- an enterprise search index; the hub writes it from its settings when it
-- starts. With none, no change is queued.
create table index_push (
  singleton boolean primary key default true check (singleton),
  target text not null,
  updated_at timestamptz not null default now()
);

-- Each change to a thing the index holds, in the order it committed its
-- position, kept until the index has taken it. A failed push stays with
-- its next try; nothing is dropped.
create table index_feed (
  position bigserial primary key,
  org_id text not null references orgs(id),
  thing text not null check (thing in ('document', 'record', 'item', 'journal', 'workspace')),
  thing_id text not null,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now()
);
create index index_feed_due on index_feed (org_id, next_at, position);

-- What the index holds now, so a page a save took away, a deleted thing,
-- and an archived workspace's things each become a removal.
create table index_entries (
  org_id text not null references orgs(id),
  id text not null,
  collection text not null check (collection in ('documents', 'work')),
  thing text not null,
  thing_id text not null,
  workspace_id text not null,
  pushed_at timestamptz not null default now(),
  primary key (org_id, id)
);
create index index_entries_thing on index_entries (org_id, thing, thing_id);
create index index_entries_workspace on index_entries (org_id, workspace_id);

-- The schema version each target registered, so a schema change is
-- registered again before the next push.
create table index_schemas (
  target text primary key,
  version text not null,
  registered_at timestamptz not null default now()
);

-- One function and these triggers are the only place a change is queued:
-- no write path calls it, so a new one cannot forget.
create function index_feed_queue() returns trigger language plpgsql as $$
declare
  org text;
  kind text;
  id text;
  rec record;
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
  if tg_table_name = 'documents' then
    kind := 'document';
    id := rec.id;
  elsif tg_table_name = 'decisions' then
    kind := 'record';
    id := rec.id;
  elsif tg_table_name = 'items' then
    kind := 'item';
    id := rec.id;
  elsif tg_table_name = 'workspace_mirrors' then
    kind := 'workspace';
    id := rec.workspace_id;
  else
    kind := 'workspace';
    id := rec.id;
  end if;
  insert into index_feed (org_id, thing, thing_id) values (org, kind, id);
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'index', '{}'::jsonb, now() + interval '2 seconds', 3, 'index:' || org)
    on conflict (dedupe_key) where state = 'queued' do nothing;
  return null;
end;
$$;

create trigger index_feed_documents after insert or delete or update of head_version_id, name, slug, workspace_id on documents for each row execute function index_feed_queue();
create trigger index_feed_decisions after insert or update or delete on decisions for each row execute function index_feed_queue();
create trigger index_feed_items after insert or update or delete on items for each row execute function index_feed_queue();
create trigger index_feed_workspaces after update of disabled_at, slug, kind, owner_user_id on workspaces for each row execute function index_feed_queue();
create trigger index_feed_mirrors after insert or update of live or delete on workspace_mirrors for each row execute function index_feed_queue();
