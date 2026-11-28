-- The catalog push (VAN-3021). A row here says the hub pushes its inventory
-- to the estate's catalog; the hub writes it from its settings when it
-- starts. With none, no change queues a push.
create table catalog_push (
  singleton boolean primary key default true check (singleton),
  updated_at timestamptz not null default now()
);

-- What each organization last pushed, so a change that moves nothing the
-- catalog holds sends nothing.
create table catalog_pushed (
  org_id text primary key references orgs(id),
  hash text not null,
  entities int not null,
  approvals int not null,
  pushed_at timestamptz not null default now()
);

-- Every change to what the catalog holds queues one push per organization,
-- a few seconds out, so a burst of writes pushes once. One function and
-- these triggers are the only place a push is asked for: no write path
-- calls it, so a new one cannot forget.
create function catalog_push_queue() returns trigger language plpgsql as $$
declare
  org text;
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  if tg_table_name = 'item_links' then
    select i.org_id into org from items i where i.id = (case when tg_op = 'DELETE' then old.item_id else new.item_id end);
  elsif tg_op = 'DELETE' then
    org := old.org_id;
  else
    org := new.org_id;
  end if;
  if org is null then
    return null;
  end if;
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'catalog', '{}'::jsonb, now() + interval '5 seconds', 3, 'catalog:' || org)
    on conflict (dedupe_key) where state = 'queued' do nothing;
  return null;
end;
$$;

create trigger catalog_push_workspaces after insert or update or delete on workspaces for each row execute function catalog_push_queue();
create trigger catalog_push_documents after insert or delete or update of name, slug, workspace_id on documents for each row execute function catalog_push_queue();
create trigger catalog_push_registries after insert or update or delete on decision_registries for each row execute function catalog_push_queue();
create trigger catalog_push_decisions after insert or update or delete on decisions for each row execute function catalog_push_queue();
create trigger catalog_push_editions after insert or update or delete on standard_editions for each row execute function catalog_push_queue();
create trigger catalog_push_exceptions after insert or update or delete on standard_exceptions for each row execute function catalog_push_queue();
create trigger catalog_push_conflicts after insert or update or delete on standard_conflicts for each row execute function catalog_push_queue();
create trigger catalog_push_kinds after insert or update or delete on item_kinds for each row execute function catalog_push_queue();
create trigger catalog_push_items after insert or delete or update of title, state, class, labels, holders, parent_id, owner_kind, owner_id, scope, delegated_agent, kind_id on items for each row execute function catalog_push_queue();
create trigger catalog_push_item_links after insert or delete on item_links for each row execute function catalog_push_queue();
create trigger catalog_push_delegations after insert or update or delete on standing_delegations for each row execute function catalog_push_queue();
